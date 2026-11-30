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

interface Active {
  readonly selection: Selection;
  readonly session: WorkbenchSession;
  readonly receipt: PreparedReceipt;
  readonly controller: AbortController;
  exit: EngineExit | null;
  released: boolean;
}

/** Bound on a single owned-instance teardown; the policy values are milliseconds. */
function remaining(deadline: number): number {
  return Math.max(1, deadline - Date.now());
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

/**
 * One core-owned admission/job/cancel/exit path for the external workbench
 * worker. Chat and API admission are untouched: this service holds its own
 * single slot and never unloads an unrelated engine.
 *
 * @remarks Cleanup is only complete when owned exit is confirmed. An
 * unconfirmed exit retains ownership and blocks any later prepare.
 */
export function createWorkbenchService(deps: WorkbenchServiceDeps) {
  const policy = deps.policy ?? LIFECYCLE_POLICY;
  let active: Active | undefined;
  let closing = false;
  /** Retained when exit could not be confirmed; blocks reuse until resolved. */
  let unconfirmed: Active | undefined;

  const observe = (entry: Active): Promise<EngineExit> => {
    if (entry.exit) return Promise.resolve(entry.exit);
    return entry.session.engine.exited.then((exit) => {
      entry.exit = exit;
      return exit;
    });
  };

  const release = (entry: Active) => {
    if (entry.released) return;
    entry.released = true;
    try {
      entry.session.release();
    } catch {
      // Releasing handles is best-effort; exit confirmation already succeeded.
    }
  };

  /** Confirms owned exit, releasing the session only once the exit is real. */
  const teardown = async (entry: Active, force: boolean): Promise<EngineExit> => {
    if (entry.exit) {
      release(entry);
      return entry.exit;
    }
    const began = Date.now();
    const gracefulEnd = began + policy.gracefulStopMs;
    try {
      await within(
        Promise.resolve().then(() =>
          force ? entry.session.engine.forceStop() : entry.session.engine.requestStop(),
        ),
        remaining(gracefulEnd),
        'CLEANUP_FAILED',
      );
      const exit = await within(observe(entry), policy.forcedExitMs, 'CLEANUP_FAILED');
      release(entry);
      return exit;
    } catch {
      // Stop may reject or hang; retain ownership and try the forced path once.
      if (!force) {
        try {
          await within(
            Promise.resolve().then(() => entry.session.engine.forceStop()),
            policy.forcedExitMs,
            'CLEANUP_FAILED',
          );
          const exit = await within(observe(entry), policy.forcedExitMs, 'CLEANUP_FAILED');
          release(entry);
          return exit;
        } catch {
          /* fall through to unconfirmed */
        }
      }
      unconfirmed = entry;
      throw Error('CLEANUP_FAILED');
    }
  };

  const retire = (entry: Active) => {
    if (active === entry) active = undefined;
  };

  return {
    /** True while this service holds an admitted or unconfirmed worker. */
    busy(): boolean {
      return active !== undefined || unconfirmed !== undefined;
    },
    /** Unrelated admission is never closed by this owner. */
    admissionOpen(): boolean {
      return !closing && unconfirmed === undefined;
    },

    /**
     * Admits one worker, waits for its authenticated receipt, and returns it.
     * @throws INVALID_WORKBENCH_CONTROL for a selection that does not match the
     * acquired request; INVALID_WORKBENCH_RECEIPT for a receipt describing
     * different work; BUSY while another session is held or unconfirmed.
     */
    async prepare(selection: Selection): Promise<PreparedReceipt> {
      if (closing) throw Error('CLEANUP_FAILED');
      if (active !== undefined || unconfirmed !== undefined) throw Error('BUSY');
      const controller = new AbortController();
      const session = await deps.acquire(selection, controller.signal);
      if (session.request.operationId !== selection.operationId) {
        await session.close().catch(() => undefined);
        throw Error('INVALID_WORKBENCH_CONTROL');
      }
      let receipt: PreparedReceipt;
      try {
        receipt = await within(
          deps.prepare(session, controller.signal),
          policy.startupMs,
          'CORE_START_TIMEOUT',
        );
        // Decode once more so a forged or stale receipt cannot pass the boundary.
        receipt = decodePreparedReceipt(receipt, session.request, session.expectedTensorCount);
      } catch (error) {
        // A failed preparation must still confirm exit before the slot frees.
        const orphan: Active = {
          selection,
          session,
          receipt: undefined as unknown as PreparedReceipt,
          controller,
          exit: null,
          released: false,
        };
        await teardown(orphan, true).catch(() => undefined);
        deps.log(
          'runtime',
          `workbench.failed code=${error instanceof Error ? (error.name === 'Error' ? 'INVALID_WORKBENCH_RECEIPT' : 'WORKBENCH_FAILED') : 'WORKBENCH_FAILED'}`,
        );
        throw error;
      }
      const entry: Active = {
        selection,
        session,
        receipt,
        controller,
        exit: null,
        released: false,
      };
      active = entry;
      return receipt;
    },

    /** The receipt for a live session, or undefined once retired. */
    receipt(sessionId: string): PreparedReceipt | undefined {
      if (active === undefined) return undefined;
      return active.selection.sessionId === sessionId ? active.receipt : undefined;
    },

    /** Stops the session and returns the confirmed owned exit. */
    async stop(sessionId: string): Promise<EngineExit> {
      const entry = active;
      if (entry === undefined || entry.selection.sessionId !== sessionId)
        throw Error('UNKNOWN_SESSION');
      const exit = await teardown(entry, false);
      retire(entry);
      await entry.session.close().catch(() => undefined);
      return exit;
    },

    /**
     * Cancels one in-flight operation. Cancellation is a graceful stop: the
     * same confirmed-exit rule applies, so a cancelled session never outlives
     * its worker.
     */
    async cancel(operationId: string): Promise<CancellationReceipt> {
      const entry = active;
      if (entry === undefined || entry.selection.operationId !== operationId)
        throw Error('UNKNOWN_SESSION');
      entry.controller.abort();
      const exit = await teardown(entry, false);
      retire(entry);
      await entry.session.close().catch(() => undefined);
      deps.log('runtime', `workbench.cancelled code=${exit.code ?? 'null'}`);
      return { operationId, cancelled: true };
    },

    /** Waits for an unrequested exit (crash) and releases the slot. */
    async awaitExit(sessionId: string): Promise<EngineExit> {
      const entry = active;
      if (entry === undefined || entry.selection.sessionId !== sessionId)
        throw Error('UNKNOWN_SESSION');
      const exit = await observe(entry);
      release(entry);
      retire(entry);
      await entry.session.close().catch(() => undefined);
      return exit;
    },

    /** Closes admission and confirms exit for any retained session. */
    async close(): Promise<void> {
      closing = true;
      for (const entry of [active, unconfirmed]) {
        if (!entry) continue;
        try {
          await teardown(entry, false);
          retire(entry);
          await entry.session.close().catch(() => undefined);
        } catch {
          // Keep ownership retained; the caller still sees a failed close.
        }
      }
      if (unconfirmed) throw Error('CLEANUP_FAILED');
    },
  };
}

export type WorkbenchService = ReturnType<typeof createWorkbenchService>;
