import { ownershipBinding } from '../hosts/windows-ownership.js';
import { nativeRuntimeDiagnostics } from '../hosts/runtime-diagnostics.js';
import type { RuntimeDiagnostic } from '../hosts/runtime-diagnostics.js';
import type { Selection } from '../runtime/contracts.js';
import { LIFECYCLE_POLICY } from '../runtime/contracts.js';
import type { EngineAdapter, EngineExit, OwnedEngine } from '../runtime/engine-adapter.js';
import { decodePreparedReceipt, decodeWorkbenchRequest, WORKBENCH_LIMITS } from './contracts.js';
import type { PreparedReceipt, WorkbenchRequest } from './contracts.js';

type Native = Pick<
  ReturnType<typeof ownershipBinding>,
  | 'createDeployment'
  | 'launchConsole'
  | 'captureServer'
  | 'observe'
  | 'requestStop'
  | 'forceStop'
  | 'release'
  | 'closeDeployment'
>;
/** Supplied only by a trusted core owner after package/source sealing and verification.
 * This internal adapter is not a package verifier or a renderer IPC entrypoint. */
export interface WorkbenchLease {
  readonly request: WorkbenchRequest;
  readonly expectedTensorCount: number;
  readonly executable: string;
  readonly helper: string;
  readonly descriptor: string;
  readonly temporaryDirectory: string;
  release(): void | Promise<void>;
}
interface Options {
  readonly native?: Native;
  readonly acquire: (selection: Selection, signal: AbortSignal) => Promise<WorkbenchLease>;
  readonly log: RuntimeDiagnostic;
}
interface Active {
  readonly engine: OwnedEngine;
  readonly selection: Selection;
  receipt: PreparedReceipt | undefined;
}
const identity = (s: Selection) =>
  JSON.stringify([s.deploymentId, s.sessionId, s.operationId, s.packageId, s.modelId]);

export function createWorkbenchAdapter(options: Options) {
  const native = options.native ?? ownershipBinding();
  const root = native.createDeployment();
  let active: Active | undefined,
    admission = false,
    closed = false;
  const adapter: EngineAdapter = {
    async launch(selection, signal) {
      if (closed || admission || active) throw Error('BUSY');
      admission = true;
      let lease: WorkbenchLease;
      try {
        lease = await options.acquire(selection, signal);
      } catch (error) {
        admission = false;
        throw error;
      }
      let request: WorkbenchRequest;
      let child: object;
      try {
        request = decodeWorkbenchRequest(lease.request);
        if (
          request.operationId !== selection.operationId ||
          !Number.isSafeInteger(lease.expectedTensorCount) ||
          lease.expectedTensorCount < 1 ||
          lease.expectedTensorCount > WORKBENCH_LIMITS.tensors
        )
          throw Error('INVALID_WORKBENCH_CONTROL');
        if (signal.aborted || closed) throw Error('CANCELLED');
        child = native.launchConsole(
          root,
          lease.helper,
          [lease.executable, '--request', lease.descriptor],
          lease.temporaryDirectory,
        );
      } catch (error) {
        try {
          await lease.release();
        } finally {
          admission = false;
        }
        throw error;
      }
      const log: RuntimeDiagnostic = (source, message) => {
        try {
          options.log(
            source,
            `operation=${selection.operationId} session=${selection.sessionId} ${message}`,
          );
        } catch {
          /* Diagnostics do not control ownership. */
        }
      };
      const diagnostics = nativeRuntimeDiagnostics(log, [
        request.modelPath,
        lease.descriptor,
        lease.temporaryDirectory,
      ]);
      let resolveReady!: () => void, rejectReady!: (error: Error) => void;
      const ready = new Promise<void>((resolve, reject) => {
        resolveReady = resolve;
        rejectReady = reject;
      });
      void ready.catch(() => {});
      let resolveExit!: (receipt: EngineExit) => void;
      const exited = new Promise<EngineExit>((resolve) => {
        resolveExit = resolve;
      });
      let captured = false,
        stopping = false,
        failed = false,
        partial = '',
        finishing = false;
      let exitCode: number | undefined,
        released = false;
      const engine: OwnedEngine = {
        selection,
        exited,
        async waitReady(abortSignal) {
          let abort!: () => void;
          const aborted = new Promise<never>((_resolve, reject) => {
            abort = () => reject(Error('CANCELLED'));
            if (abortSignal.aborted) abort();
            else abortSignal.addEventListener('abort', abort, { once: true });
          });
          try {
            await Promise.race([ready, aborted]);
          } finally {
            abortSignal.removeEventListener('abort', abort);
          }
        },
        async requestStop() {
          stopping = true;
          owned.receipt = undefined;
          if (exitCode === undefined) await Promise.resolve(native.requestStop(child));
        },
        async forceStop() {
          stopping = true;
          owned.receipt = undefined;
          if (exitCode === undefined) await Promise.resolve(native.forceStop(child));
        },
      };
      const owned: Active = { engine, selection, receipt: undefined };
      active = owned;
      admission = false;
      const fail = () => {
        if (failed) return;
        failed = true;
        owned.receipt = undefined;
        rejectReady(Error('INVALID_WORKBENCH_RECEIPT'));
        log('runtime', 'workbench.failed code=INVALID_WORKBENCH_RECEIPT');
        try {
          native.forceStop(child);
        } catch {
          /* Retain ownership until observation confirms exit. */
        }
      };
      function consume(line: string) {
        if (!captured) {
          const match = /^ENGINE ([1-9][0-9]{0,9})$/u.exec(line);
          if (!match || Number(match[1]) > 0xffff_ffff) throw Error('INVALID_STARTUP');
          native.captureServer(child, Number(match[1]), lease.executable);
          captured = true;
          return;
        }
        if (line.startsWith('NATIVE ')) {
          diagnostics.push(line.slice(7) + '\n', owned.receipt !== undefined);
          return;
        }
        if (!line.startsWith('WORKBENCH ')) throw Error('INVALID_PROTOCOL');
        const event: unknown = JSON.parse(line.slice(10));
        if (!event || typeof event !== 'object' || Array.isArray(event))
          throw Error('INVALID_PROTOCOL');
        const v = event as Record<string, unknown>;
        if (v.schemaVersion !== 1 || v.operationId !== selection.operationId)
          throw Error('INVALID_PROTOCOL');
        if (v.event === 'prepared') {
          if (owned.receipt) throw Error('DUPLICATE_PREPARED');
          const receipt = decodePreparedReceipt(v, request, lease.expectedTensorCount);
          if (!stopping && !failed) {
            owned.receipt = receipt;
            resolveReady();
          }
        } else if (
          v.event === 'progress' &&
          Object.keys(v).length === 6 &&
          ['hashing', 'loading', 'decoding'].includes(String(v.stage)) &&
          typeof v.done === 'number' &&
          typeof v.total === 'number'
        ) {
          const percent = Number(v.total) > 0 ? Math.floor((Number(v.done) * 100) / Number(v.total)) : -1;
          log('runtime', `workbench.progress stage=${String(v.stage)} done=${Number(v.done)} total=${Number(v.total)} percent=${percent}`);
        } else if (v.event === 'stopped' && Object.keys(v).length === 3 && stopping) {
          log('runtime', 'workbench.stopped');
        } else if (
          v.event === 'failed' &&
          Object.keys(v).length === 4 &&
          typeof v.code === 'string' &&
          [
            'CANCELLED',
            'INVALID_WORKBENCH_CONTROL',
            'UNSUPPORTED_FOUNDATION_INPUT',
            'SOURCE_CHANGED',
            'SOURCE_READ_FAILED',
            'HASH_FAILED',
            'LOAD_FAILED',
            'CONTEXT_FAILED',
            'DECODE_FAILED',
            'WORKBENCH_FAILED',
          ].includes(v.code)
        ) {
          log('runtime', `workbench.failed code=${v.code}`);
          if (!(stopping && v.code === 'CANCELLED')) fail();
        } else throw Error('INVALID_PROTOCOL');
      }
      const poll = async () => {
        if (finishing) return;
        try {
          if (exitCode === undefined) {
            const state = native.observe(child);
            if (
              Buffer.byteLength(partial) + Buffer.byteLength(state.output) >
              WORKBENCH_LIMITS.controlBytes
            )
              fail();
            else {
              partial += state.output;
              let end: number;
              while ((end = partial.indexOf('\n')) >= 0) {
                const line = partial.slice(0, end).replace(/\r$/u, '');
                partial = partial.slice(end + 1);
                if (!failed) {
                  try {
                    consume(line);
                  } catch {
                    fail();
                  }
                }
              }
            }
            // A drained job can be reported just before the helper handle is
            // signalled. Keep observing until both exit facts are available.
            if (state.activeProcesses !== 0 || state.exitCode === -1) return;
            exitCode = state.exitCode;
          }
          finishing = true;
          if (!released) {
            native.release(child);
            released = true;
          }
          // Sealed package/source/descriptor handles outlive the entire owned job.
          await lease.release();
          clearInterval(timer);
          diagnostics.flush();
          owned.receipt = undefined;
          if (active === owned) active = undefined;
          rejectReady(Error('ENGINE_EXITED'));
          log(
            'runtime',
            `native.exit code=${exitCode} hex=0x${(exitCode >>> 0).toString(16).padStart(8, '0')} stopping=${stopping}`,
          );
          resolveExit({ code: exitCode, signal: null });
        } catch {
          finishing = false;
          fail();
        }
      };
      const timer = setInterval(() => {
        void poll();
      }, 10);
      return engine;
    },
  };
  return {
    adapter,
    prepared(selection: Selection) {
      return active && identity(active.selection) === identity(selection)
        ? active.receipt
        : undefined;
    },
    async close() {
      closed = true;
      if (admission) throw Error('CLEANUP_FAILED');
      const owned = active;
      if (owned) {
        const confirm = async (milliseconds: number) => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([
              owned.engine.exited,
              new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => reject(Error('CLEANUP_FAILED')), milliseconds);
              }),
            ]);
          } finally {
            if (timer) clearTimeout(timer);
          }
        };
        try {
          await owned.engine.requestStop();
          await confirm(LIFECYCLE_POLICY.gracefulStopMs);
        } catch {
          await owned.engine.forceStop();
          await confirm(LIFECYCLE_POLICY.forcedExitMs);
        }
      }
      native.closeDeployment(root);
    },
  };
}
