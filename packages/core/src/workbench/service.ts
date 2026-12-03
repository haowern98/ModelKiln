import { LIFECYCLE_POLICY } from '../runtime/contracts.js';
import type { Selection } from '../runtime/contracts.js';
import type { OwnedEngine, EngineExit } from '../runtime/engine-adapter.js';
import type { RuntimeDiagnostic } from '../hosts/runtime-diagnostics.js';
import { decodePreparedReceipt } from './contracts.js';
import type { PreparedReceipt, WorkbenchRequest } from './contracts.js';

/**
 * One acquired, still-owned worker instance. Supplied only by a trusted core
 * owner after package/source sealing and verification; there is no
 * renderer-reachable entry point here.
 */
export interface WorkbenchSession {
  readonly request: WorkbenchRequest;
  readonly expectedTensorCount: number;
  readonly engine: OwnedEngine;
  /** Releases sealed package/source/descriptor handles. Idempotent. */
  release(): void;
  /** Tears down the deployment root after confirmed exit. Idempotent. */
  close(): Promise<void>;
}

export interface CancellationReceipt {
  readonly operationId: string;
  readonly cancelled: true;
}

export interface WorkbenchServiceDeps {
  readonly acquire: (selection: Selection, signal: AbortSignal) => Promise<WorkbenchSession>;
  /** Decodes the worker's prepared event into a receipt for this request. */
  readonly prepare: (session: WorkbenchSession, signal: AbortSignal) => Promise<PreparedReceipt>;
  readonly log: RuntimeDiagnostic;
  readonly policy?: Readonly<{ startupMs: number; gracefulStopMs: number; forcedExitMs: number }>;
}

interface Attempt {
  readonly selection: Selection;
  readonly controller: AbortController;
  readonly acquisition: Promise<WorkbenchSession>;
  session: WorkbenchSession | undefined;
  receipt: PreparedReceipt | undefined;
  exit: EngineExit | undefined;
  released: boolean;
  cleanup: Promise<EngineExit | undefined> | undefined;
}

function within<T>(work: Promise<T>, milliseconds: number, code: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    work,
    new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(Error(code)), milliseconds);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let abort!: () => void;
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => reject(Error('CANCELLED'));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([work, cancelled]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

/** One slot owns acquisition, readiness and confirmed teardown, including late children. */
export function createWorkbenchService(deps: WorkbenchServiceDeps) {
  const policy = deps.policy ?? LIFECYCLE_POLICY;
  let active: Attempt | undefined;
  let closing = false;
  const log: RuntimeDiagnostic = (source, message) => {
    try {
      deps.log(source, message);
    } catch {
      /* Logging cannot interrupt cleanup. */
    }
  };
  const observe = (entry: Attempt, session: WorkbenchSession): Promise<EngineExit> => {
    if (entry.exit) return Promise.resolve(entry.exit);
    return session.engine.exited.then((exit) => {
      entry.exit = exit;
      return exit;
    });
  };
  const finish = async (entry: Attempt, session: WorkbenchSession) => {
    if (!entry.released) {
      session.release();
      entry.released = true;
    }
    await session.close();
    if (active === entry) active = undefined;
  };
  const teardown = (entry: Attempt, force = false): Promise<EngineExit | undefined> => {
    if (entry.cleanup) return entry.cleanup;
    const work = (async () => {
      let session: WorkbenchSession;
      try {
        session = await within(
          entry.acquisition,
          policy.gracefulStopMs + policy.forcedExitMs,
          'CLEANUP_FAILED',
        );
      } catch (error) {
        // A rejected acquisition proves there is no late owned instance.
        if (active !== entry) return undefined;
        throw error;
      }
      const exit = observe(entry, session);
      if (!entry.exit) {
        const stop = (forced: boolean) =>
          Promise.race([
            exit,
            Promise.resolve()
              .then(() => (forced ? session.engine.forceStop() : session.engine.requestStop()))
              .then(() => exit),
          ]);
        if (force) await within(stop(true), policy.forcedExitMs, 'CLEANUP_FAILED');
        else {
          try {
            await within(stop(false), policy.gracefulStopMs, 'CLEANUP_FAILED');
          } catch {
            await within(stop(true), policy.forcedExitMs, 'CLEANUP_FAILED');
          }
        }
      }
      const confirmed = await exit;
      await finish(entry, session);
      return confirmed;
    })();
    const cleanup = work.finally(() => {
      if (entry.cleanup === cleanup) entry.cleanup = undefined;
    });
    entry.cleanup = cleanup;
    return cleanup;
  };
  const requireEntry = (id: string, operation = false) => {
    const entry = active;
    if (!entry || (operation ? entry.selection.operationId : entry.selection.sessionId) !== id)
      throw Error('UNKNOWN_SESSION');
    return entry;
  };
  return {
    busy: () => active !== undefined,
    admissionOpen: () => !closing && !active?.controller.signal.aborted,
    async prepare(selection: Selection): Promise<PreparedReceipt> {
      if (closing) throw Error('CLEANUP_FAILED');
      if (active) throw Error('BUSY');
      const controller = new AbortController();
      const acquisition = Promise.resolve().then(() => deps.acquire(selection, controller.signal));
      const entry: Attempt = {
        selection,
        controller,
        acquisition,
        session: undefined,
        receipt: undefined,
        exit: undefined,
        released: false,
        cleanup: undefined,
      };
      active = entry;
      // Observe late acquisition even after a startup/cleanup deadline has expired.
      void acquisition.then(
        (session) => {
          entry.session = session;
          if (controller.signal.aborted && !entry.cleanup) void teardown(entry).catch(() => {});
        },
        () => {
          if (active === entry) active = undefined;
        },
      );
      try {
        const receipt = await within(
          abortable(
            (async () => {
              const session = await acquisition;
              if (controller.signal.aborted) throw Error('CANCELLED');
              if (session.request.operationId !== selection.operationId)
                throw Error('INVALID_WORKBENCH_CONTROL');
              const result = await deps.prepare(session, controller.signal);
              return decodePreparedReceipt(result, session.request, session.expectedTensorCount);
            })(),
            controller.signal,
          ),
          policy.startupMs,
          'CORE_START_TIMEOUT',
        );
        if (controller.signal.aborted || closing || active !== entry) throw Error('CANCELLED');
        entry.receipt = receipt;
        return receipt;
      } catch (error) {
        controller.abort();
        entry.receipt = undefined;
        await teardown(entry, true).catch(() => {});
        log('runtime', 'workbench.failed code=PREPARE_FAILED');
        throw error;
      }
    },
    receipt(sessionId: string): PreparedReceipt | undefined {
      return active?.selection.sessionId === sessionId ? active.receipt : undefined;
    },
    async stop(sessionId: string): Promise<EngineExit> {
      const entry = requireEntry(sessionId);
      entry.controller.abort();
      entry.receipt = undefined;
      const exit = await teardown(entry);
      if (!exit) throw Error('CANCELLED');
      return exit;
    },
    async cancel(operationId: string): Promise<CancellationReceipt> {
      const entry = requireEntry(operationId, true);
      entry.controller.abort();
      entry.receipt = undefined;
      await teardown(entry);
      log('runtime', 'workbench.cancelled');
      return { operationId, cancelled: true };
    },
    async awaitExit(sessionId: string): Promise<EngineExit> {
      const entry = requireEntry(sessionId);
      const session = await entry.acquisition;
      const exit = await observe(entry, session);
      entry.controller.abort();
      entry.receipt = undefined;
      await finish(entry, session);
      return exit;
    },
    async close(): Promise<void> {
      closing = true;
      const entry = active;
      if (!entry) return;
      entry.controller.abort();
      entry.receipt = undefined;
      await teardown(entry);
    },
  };
}
export type WorkbenchService = ReturnType<typeof createWorkbenchService>;
