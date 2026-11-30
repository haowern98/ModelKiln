import { expect, it, vi } from 'vitest';
import type * as NodePath from 'node:path';
import * as module from './runtime-controller';
import { createWorkbenchService } from '../../../../packages/core/src/workbench/service';

// The indexed runtime owner is Windows-only; retain its path contract on Linux CI too.
vi.mock('node:path', async (importOriginal) => {
  const original = await importOriginal<typeof NodePath>();
  return {
    ...original,
    default: { ...original, win32: { ...original.win32 } },
  };
});

const localDevice = {
  name: 'local-pc',
  os: 'Windows',
  cpuName: 'Local CPU',
  threads: 8,
  role: 'Worker' as const,
};

const sha = 'a'.repeat(64);
const selection = {
  deploymentId: 'deployment-1',
  sessionId: 'session-1',
  operationId: 'operation-1',
  packageId: 'development-workbench',
  modelId: 'synthetic-tiny',
};

function ownedEngine() {
  let settle!: (exit: { code: number | null; signal: string | null }) => void;
  const exited = new Promise<{ code: number | null; signal: string | null }>((resolve) => {
    settle = resolve;
  });
  return {
    instance: {
      selection,
      exited,
      waitReady: vi.fn(() => Promise.resolve()),
      requestStop: vi.fn(() => {
        settle({ code: 0, signal: null });
        return Promise.resolve();
      }),
      forceStop: vi.fn(() => {
        settle({ code: 1, signal: null });
        return Promise.resolve();
      }),
    },
  };
}

const receipt = {
  schemaVersion: 1 as const,
  event: 'prepared' as const,
  operationId: selection.operationId,
  mode: 'ORIGINAL' as const,
  sourceSha256: sha,
  recipeSha256: null,
  backend: {
    abi: 1 as const,
    profile: 'cpu-foundation-v1' as const,
    upstreamCommit: '4f31296a907d73f3409f720429bcf31111615d77' as const,
  },
  tensors: [
    {
      name: 'blk.0.attn_q.weight' as const,
      sourceType: 'F32' as const,
      requestedType: 'F32' as const,
      effectiveType: 'F32' as const,
      verified: true as const,
    },
  ],
  convertedTensors: 0,
  decodedTokens: 2 as const,
  finiteLogits: true as const,
  sourceUnchanged: true as const,
  temporaryGgufWritten: false as const,
  lensSupported: false as const,
  lens: [] as const,
};

it('keeps the Electron main process out of the native worker path', async () => {
  const engine = ownedEngine();
  const release = vi.fn();
  const close = vi.fn(() => Promise.resolve());
  const service = createWorkbenchService({
    acquire: vi.fn(() =>
      Promise.resolve({
        request: {
          schemaVersion: 1 as const,
          operationId: selection.operationId,
          mode: 'ORIGINAL' as const,
          modelPath: 'E:/fixtures/tiny.gguf',
          sourceSha256: sha,
          recipe: null,
        },
        expectedTensorCount: 1,
        engine: engine.instance,
        release,
        close,
      }),
    ),
    prepare: vi.fn(() => Promise.resolve(receipt)),
    log: vi.fn(),
  });

  // Build the controller with a minimal live host and confirm ordinary model
  // handling is untouched by a concurrently held workbench session.
  let phase = 'stopped';
  const host = {
    command: vi.fn((text: string) => {
      const value: unknown = JSON.parse(text);
      if (!value || typeof value !== 'object' || !('action' in value))
        throw new Error('INVALID_CONTROL');
      if (value.action === 'load') phase = 'ready';
      if (value.action === 'stop' || value.action === 'quit') phase = 'stopped';
      return Promise.resolve({ snapshot: { phase, fault: null } });
    }),
    close: vi.fn(() => Promise.resolve()),
  };
  const deps = {
    enabled: true,
    pick: vi.fn(() => Promise.resolve('private/path.gguf')),
    inspect: vi.fn(() => Promise.resolve({ sha256: sha, size: '3.80 GB' })),
    expectedHash: sha,
    packageId: 'package',
    preflight: vi.fn(() => Promise.resolve()),
    confirmSharedMemory: vi.fn(() => Promise.resolve(false)),
    createHost: vi.fn(() => Promise.resolve(host)),
    device: vi.fn(() => Promise.resolve(localDevice)),
  };
  const controller = Reflect.get(module, 'createRuntimeController')?.(deps);

  // Hold a workbench session, then confirm chat-class model loading still works.
  await service.prepare(selection);
  expect(service.busy()).toBe(true);

  await controller.command({ action: 'import' });
  const imported = await controller.command({ action: 'snapshot' });
  if (!imported.model) throw Error('fixture model unavailable');
  const loaded = await controller.command({ action: 'load', modelId: imported.model.id });
  expect(loaded.phase).toBe('ready');

  // The workbench slot is independent: ordinary loading did not disturb it.
  expect(service.busy()).toBe(true);
  expect(release).not.toHaveBeenCalled();

  const exit = await service.stop(selection.sessionId);
  expect(exit.code).toBe(0);
  expect(release).toHaveBeenCalledOnce();

  await controller.quit();
});
