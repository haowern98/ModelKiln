import { describe, expect, it, vi } from 'vitest';
import { createWorkbenchService } from './service.js';
import type { WorkbenchServiceDeps } from './service.js';
import type { PreparedReceipt, TensorReceipt } from './contracts.js';

const sha = 'a'.repeat(64);
const selection = {
  deploymentId: 'deployment-1',
  sessionId: 'session-1',
  operationId: 'operation-1',
  packageId: 'development-workbench',
  modelId: 'synthetic-tiny',
};

const row = (name: string, type: 'F32' | 'Q8_0' = 'F32'): TensorReceipt => ({
  name,
  sourceType: 'F32',
  requestedType: type,
  effectiveType: type,
  verified: true,
});

const receipt = (tensors: TensorReceipt[]): PreparedReceipt => ({
  schemaVersion: 1,
  event: 'prepared',
  operationId: selection.operationId,
  mode: 'ORIGINAL',
  sourceSha256: sha,
  recipeSha256: null,
  backend: {
    abi: 1,
    profile: 'cpu-foundation-v1',
    upstreamCommit: '4f31296a907d73f3409f720429bcf31111615d77',
  },
  tensors,
  convertedTensors: tensors.filter((t) => t.sourceType !== t.effectiveType).length,
  decodedTokens: 2,
  finiteLogits: true,
  sourceUnchanged: true,
  temporaryGgufWritten: false,
  lensSupported: false,
  lens: [],
});

/** A controllable fake for the owned instance the adapter would hand back. */
function fakeEngine() {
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
    /** Simulates the owned process dying on its own, outside any stop request. */
    crash: () => settle({ code: 1, signal: null }),
  };
}

function setup(overrides: Partial<WorkbenchServiceDeps> = {}) {
  const engine = fakeEngine();
  const release = vi.fn();
  const close = vi.fn(() => Promise.resolve());
  const deps: WorkbenchServiceDeps = {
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
        expectedTensorCount: 2,
        engine: engine.instance,
        release,
        close,
      }),
    ),
    prepare: vi.fn(() => Promise.resolve(receipt([row('a'), row('b')]))),
    log: vi.fn(),
    ...overrides,
  };
  return { service: createWorkbenchService(deps), deps, engine, release, close };
}

describe('workbench service', () => {
  it('reserves admission before acquisition finishes and cleans a late acquisition after close', async () => {
    const f = setup({ policy: { startupMs: 100, gracefulStopMs: 20, forcedExitMs: 20 } });
    const session = await f.deps.acquire(selection, new AbortController().signal);
    let resolve!: (value: typeof session) => void;
    const service = createWorkbenchService({
      ...f.deps,
      acquire: vi.fn(
        () =>
          new Promise<typeof session>((done) => {
            resolve = done;
          }),
      ),
    });
    const preparation = service.prepare(selection);
    const rejected = expect(preparation).rejects.toThrow('CANCELLED');
    expect(service.busy()).toBe(true);
    await expect(service.prepare(selection)).rejects.toThrow('BUSY');
    const closing = service.close();
    resolve(session);
    await closing;
    await rejected;
    expect(f.engine.instance.requestStop).toHaveBeenCalled();
    expect(f.close).toHaveBeenCalledOnce();
    expect(f.release).toHaveBeenCalledOnce();
    expect(service.receipt(selection.sessionId)).toBeUndefined();
    expect(service.busy()).toBe(false);
  });

  it('retains a timed-out acquisition and cleans its worker when it arrives later', async () => {
    const f = setup({ policy: { startupMs: 10, gracefulStopMs: 10, forcedExitMs: 10 } });
    const session = await f.deps.acquire(selection, new AbortController().signal);
    let resolve!: (value: typeof session) => void;
    const service = createWorkbenchService({
      ...f.deps,
      acquire: () =>
        new Promise<typeof session>((done) => {
          resolve = done;
        }),
    });
    await expect(service.prepare(selection)).rejects.toThrow('CORE_START_TIMEOUT');
    expect(service.busy()).toBe(true);
    expect(f.release).not.toHaveBeenCalled();
    resolve(session);
    await vi.waitFor(() => expect(service.busy()).toBe(false));
    expect(f.engine.instance.requestStop).toHaveBeenCalled();
    expect(f.release).toHaveBeenCalledOnce();
    expect(f.close).toHaveBeenCalledOnce();
  });

  it('cancels preparation while readiness is pending', async () => {
    const f = setup({ prepare: () => new Promise(() => {}) });
    const preparing = f.service.prepare(selection);
    const rejected = expect(preparing).rejects.toThrow('CANCELLED');
    await f.service.cancel(selection.operationId);
    await rejected;
    expect(f.release).toHaveBeenCalledOnce();
    expect(f.service.busy()).toBe(false);
  });

  it('recovers retained ownership after the worker eventually exits', async () => {
    const f = setup({ policy: { startupMs: 100, gracefulStopMs: 10, forcedExitMs: 10 } });
    f.engine.instance.requestStop.mockImplementation(() => Promise.resolve());
    f.engine.instance.forceStop.mockImplementation(() => Promise.resolve());
    await f.service.prepare(selection);
    await expect(f.service.stop(selection.sessionId)).rejects.toThrow('CLEANUP_FAILED');
    expect(f.service.busy()).toBe(true);
    f.engine.crash();
    await f.service.awaitExit(selection.sessionId);
    expect(f.service.busy()).toBe(false);
    await f.service.close();
    expect(f.close).toHaveBeenCalledOnce();
  });
  it('prepares one model and returns the verified receipt', async () => {
    const { service, deps } = setup();
    const result = await service.prepare(selection);
    expect(result.tensors).toHaveLength(2);
    expect(deps.acquire).toHaveBeenCalledOnce();
  });

  it('refuses a second load while one is admitted', async () => {
    const { service } = setup();
    await service.prepare(selection);
    await expect(service.prepare({ ...selection, operationId: 'operation-2' })).rejects.toThrow(
      'BUSY',
    );
  });

  it('keeps chat and api admission open while a workbench model is busy', async () => {
    const { service } = setup();
    await service.prepare(selection);
    // The workbench holds only its own admission slot; unrelated callers are unaffected.
    expect(service.busy()).toBe(true);
    expect(service.admissionOpen()).toBe(true);
  });

  it('confirms owned exit before releasing a stopped model', async () => {
    const { service, release } = setup();
    await service.prepare(selection);
    const exit = await service.stop(selection.sessionId);
    expect(exit.code).toBe(0);
    expect(release).toHaveBeenCalledOnce();
    expect(service.busy()).toBe(false);
  });

  it('reports a crash as a failed session without a stop request', async () => {
    const { service, engine, release } = setup();
    await service.prepare(selection);
    engine.crash();
    const exit = await service.awaitExit(selection.sessionId);
    expect(exit.code).toBe(1);
    expect(engine.instance.requestStop).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
  });

  it('blocks reuse when owned exit cannot be confirmed', async () => {
    const policy = { startupMs: 50, gracefulStopMs: 20, forcedExitMs: 20 };
    const { service } = setup({ policy });
    // An instance whose owned exit never settles: cleanup can never be confirmed.
    const neverExits = {
      selection,
      exited: new Promise<{ code: number | null; signal: string | null }>(() => {
        /* never settles */
      }),
      waitReady: vi.fn(() => Promise.resolve()),
      requestStop: vi.fn(() => Promise.resolve()),
      forceStop: vi.fn(() => Promise.resolve()),
    };
    const release = vi.fn();
    const blocked = createWorkbenchService({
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
          expectedTensorCount: 2,
          engine: neverExits,
          release,
          close: vi.fn(() => Promise.resolve()),
        }),
      ),
      prepare: vi.fn(() => Promise.resolve(receipt([row('a'), row('b')]))),
      log: vi.fn(),
      policy,
    });
    await blocked.prepare(selection);
    await expect(blocked.stop(selection.sessionId)).rejects.toThrow('CLEANUP_FAILED');
    // Unconfirmed exit must retain ownership: releasing sealed handles here
    // would free the package while the worker may still be running.
    expect(release).not.toHaveBeenCalled();
    await expect(blocked.prepare({ ...selection, operationId: 'operation-2' })).rejects.toThrow(
      'BUSY',
    );
    // The original service still works; the failed one retains ownership.
    expect(service.busy()).toBe(false);
  });

  it('rejects a receipt that does not match the acquired request', async () => {
    const { service } = setup({
      prepare: vi.fn(() => Promise.resolve(receipt([row('a')]))),
    });
    await expect(service.prepare(selection)).rejects.toThrow('INVALID_WORKBENCH_RECEIPT');
  });

  it('rejects an unexpected late event after stop', async () => {
    const { service } = setup();
    await service.prepare(selection);
    await service.stop(selection.sessionId);
    // A late prepared event for a retired operation must not resurrect the session.
    await expect(service.awaitExit(selection.sessionId)).rejects.toThrow('UNKNOWN_SESSION');
  });

  it('never exposes a path, handle or raw error text in diagnostics', async () => {
    const log = vi.fn();
    const { service } = setup({ log });
    await service.prepare(selection);
    await service.stop(selection.sessionId);
    for (const call of log.mock.calls) {
      const line = String(call[1] ?? '');
      expect(line).not.toContain('E:/fixtures');
      expect(line).not.toContain('E:\\fixtures');
      expect(line).not.toMatch(/handle|0x[0-9a-f]{4,}/iu);
    }
  });

  it('treats cancel as a stop that returns a cancellation receipt', async () => {
    const { service } = setup();
    await service.prepare(selection);
    const result = await service.cancel(selection.operationId);
    expect(result.operationId).toBe(selection.operationId);
    expect(result.cancelled).toBe(true);
    expect(service.busy()).toBe(false);
  });
});
