import { expect, it, vi } from 'vitest';
import { RuntimeSupervisor } from '../runtime/supervisor.js';
import { LIFECYCLE_POLICY } from '../runtime/contracts.js';
import { createWorkbenchAdapter } from './backend.js';
import { decodeWorkbenchRequest } from './contracts.js';

const selection = {
  deploymentId: 'deployment-1',
  sessionId: 'session-1',
  operationId: 'operation-1',
  packageId: 'development-workbench',
  modelId: 'fixture',
};
const request = decodeWorkbenchRequest({
  schemaVersion: 1,
  operationId: selection.operationId,
  mode: 'ORIGINAL',
  modelPath: 'E:/fixture/tiny.gguf',
  sourceSha256: 'a'.repeat(64),
  recipe: null,
});
const result = {
  schemaVersion: 1,
  event: 'prepared',
  operationId: selection.operationId,
  mode: 'ORIGINAL',
  sourceSha256: 'a'.repeat(64),
  recipeSha256: null,
  backend: {
    abi: 1,
    profile: 'cpu-foundation-v1',
    upstreamCommit: '4f31296a907d73f3409f720429bcf31111615d77',
  },
  tensors: [
    {
      name: 'weight',
      sourceType: 'F32',
      requestedType: 'F32',
      effectiveType: 'F32',
      verified: true,
    },
  ],
  convertedTensors: 0,
  decodedTokens: 2,
  finiteLogits: true,
  sourceUnchanged: true,
  temporaryGgufWritten: false,
  lensSupported: false,
  lens: [],
};
function fixture(
  output = `ENGINE 123\nWORKBENCH ${JSON.stringify(result)}\n`,
  policy: ConstructorParameters<typeof RuntimeSupervisor>[2] = LIFECYCLE_POLICY,
  options: { throwOnLog?: boolean } = {},
) {
  let active = true,
    exitCode = -1,
    pending = output;
  const calls: string[] = [],
    logs: string[] = [];
  const native = {
    createDeployment: () => ({}),
    launchConsole: vi.fn(() => {
      calls.push('launch');
      return {};
    }),
    captureServer: vi.fn(() => {
      calls.push('capture');
    }),
    observe: () => {
      const text = pending;
      pending = '';
      return {
        pid: 122,
        exitCode,
        activeProcesses: active ? 2 : 0,
        output: text,
        peakWorkingSet: 0,
        peakJobCommit: 0,
      };
    },
    requestStop: () => {
      calls.push('stop');
      active = false;
      exitCode = 0;
    },
    forceStop: () => {
      calls.push('force');
      active = false;
      exitCode = 1;
    },
    release: () => {
      if (active) throw Error('LIVE_RELEASE');
      calls.push('release');
    },
    closeDeployment: () => {
      if (active) throw Error('LIVE_ROOT');
      calls.push('close');
    },
  };
  const release = vi.fn(() => {
    calls.push('lease-release');
  });
  const lease = {
    request,
    expectedTensorCount: 1,
    executable: 'E:/package/workbench_host.exe',
    helper: 'E:/package/workbench_control.exe',
    descriptor: 'E:/private/request.json',
    temporaryDirectory: 'E:/private',
    release,
  };
  const host = createWorkbenchAdapter({
    native,
    acquire: () => Promise.resolve(lease),
    log: (_source, message) => {
      if (options.throwOnLog) throw Error('LOG_CALLBACK_FAILED');
      logs.push(message);
    },
  });
  const supervisor = new RuntimeSupervisor(selection.deploymentId, host.adapter, policy);
  return {
    native,
    calls,
    logs,
    lease,
    release,
    host,
    supervisor,
    crash: () => {
      active = false;
      exitCode = -1073741819;
    },
  };
}

it('uses the existing supervisor and releases leases only after confirmed owned exit', async () => {
  const f = fixture();
  expect((await f.supervisor.load(selection)).phase).toBe('ready');
  expect(f.host.prepared(selection)?.tensors).toHaveLength(1);
  expect(f.release).not.toHaveBeenCalled();
  expect((await f.supervisor.stop()).phase).toBe('stopped');
  expect(f.calls.indexOf('capture')).toBeLessThan(f.calls.indexOf('stop'));
  expect(f.calls.indexOf('release')).toBeLessThan(f.calls.indexOf('lease-release'));
  expect(f.release).toHaveBeenCalledTimes(1);
  await f.host.close();
});

it('fails stale output and confirms cleanup before releasing source/package locks', async () => {
  const f = fixture(
    `ENGINE 123\nWORKBENCH ${JSON.stringify({ ...result, operationId: 'stale' })}\n`,
  );
  expect((await f.supervisor.load(selection)).phase).toBe('failed');
  expect(f.calls).toContain('force');
  await vi.waitFor(() => expect(f.release).toHaveBeenCalledTimes(1));
  expect(f.host.prepared(selection)).toBeUndefined();
  await f.host.close();
});

it('retains ownership and blocks new loads when graceful and forced cleanup cannot confirm exit', async () => {
  const f = fixture(undefined, { ...LIFECYCLE_POLICY, gracefulStopMs: 10, forcedExitMs: 10 });
  expect((await f.supervisor.load(selection)).phase).toBe('ready');

  f.native.requestStop = () => {
    f.calls.push('stop-unconfirmed');
  };
  f.native.forceStop = () => {
    f.calls.push('force-unconfirmed');
  };

  const stopped = await f.supervisor.stop();
  expect(stopped.phase).toBe('failed');
  expect(stopped.fault?.code).toBe('CLEANUP_FAILED');
  expect(f.calls).toContain('stop-unconfirmed');
  expect(f.calls).toContain('force-unconfirmed');
  expect(f.calls).not.toContain('release');
  expect(f.calls).not.toContain('close');
  expect(f.release).not.toHaveBeenCalled();
  await expect(
    f.supervisor.load({ ...selection, sessionId: 'session-2', operationId: 'operation-2' }),
  ).rejects.toThrow('BUSY');

  f.crash();
  await vi.waitFor(() => expect(f.release).toHaveBeenCalledTimes(1));
  await f.host.close();
});

it('keeps readiness and stop working when the diagnostic callback throws', async () => {
  const f = fixture(undefined, LIFECYCLE_POLICY, { throwOnLog: true });
  expect((await f.supervisor.load(selection)).phase).toBe('ready');
  expect((await f.supervisor.stop()).phase).toBe('stopped');
  expect(f.release).toHaveBeenCalledTimes(1);
  await f.host.close();
});

it('waits for the helper exit code after the job drains', async () => {
  const f = fixture();
  expect((await f.supervisor.load(selection)).phase).toBe('ready');
  const observe = f.native.observe;
  const draining = vi.fn(() => ({ ...observe(), activeProcesses: 0, exitCode: -1 }));
  f.native.observe = draining;
  await vi.waitFor(() => expect(draining.mock.calls.length).toBeGreaterThan(1));
  expect(f.calls).not.toContain('release');
  expect(f.calls).not.toContain('force');
  expect(f.release).not.toHaveBeenCalled();
  f.native.observe = observe;
  f.crash();
  await vi.waitFor(() => expect(f.release).toHaveBeenCalledTimes(1));
  await f.host.close();
});

it('records a native crash without forwarding private paths and invalidates the session', async () => {
  const f = fixture();
  await f.supervisor.load(selection);
  f.crash();
  await vi.waitFor(() => expect(f.supervisor.snapshot().phase).toBe('failed'));
  expect(f.logs.join('\n')).toContain('hex=0xc0000005');
  expect(f.logs.join('\n')).toContain(selection.operationId);
  expect(f.logs.join('\n')).not.toContain('E:/fixture');
  await f.host.close();
});

it('rejects malformed startup receipts rather than trusting arbitrary child output', async () => {
  const f = fixture('not-an-owned-startup\n');
  expect((await f.supervisor.load(selection)).phase).toBe('failed');
  expect(f.native.captureServer).not.toHaveBeenCalled();
  expect(f.calls).toContain('force');
  await f.host.close();
});
