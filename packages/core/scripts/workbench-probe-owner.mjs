import { Buffer } from 'node:buffer';

/** Runs a bounded probe over an already-owned child. File leases are released
 * only by onConfirmedExit, after both job drain and helper exit are observed. */
export async function collectProbe({
  native,
  child,
  executable,
  operationId,
  onConfirmedExit,
  startupMs = 300_000,
  gracefulMs = 5_000,
  forcedMs = 2_000,
  pollMs = 10,
}) {
  let partial = '',
    captured = false,
    confirmed = false,
    prepared,
    failure;
  const pause = () => new Promise((resolve) => setTimeout(resolve, pollMs));
  const observe = () => {
    const state = native.observe(child);
    confirmed = state.activeProcesses === 0 && state.exitCode !== -1;
    if (Buffer.byteLength(partial) + Buffer.byteLength(state.output) > 1024 * 1024)
      throw Error('PROBE_OUTPUT_LIMIT');
    partial += state.output;
    let end;
    while ((end = partial.indexOf('\n')) !== -1) {
      const line = partial.slice(0, end).replace(/\r$/u, '');
      partial = partial.slice(end + 1);
      if (!captured) {
        const pid = /^ENGINE ([1-9][0-9]{0,9})$/u.exec(line);
        if (!pid || Number(pid[1]) > 0xffff_ffff) throw Error('INVALID_STARTUP');
        native.captureServer(child, Number(pid[1]), executable);
        captured = true;
      } else if (line.startsWith('WORKBENCH ')) {
        const value = JSON.parse(line.slice(10));
        if (value.schemaVersion !== 1 || value.operationId !== operationId)
          throw Error('INVALID_PROBE_EVENT');
        if (value.event === 'prepared') {
          if (prepared) throw Error('DUPLICATE_PREPARED');
          prepared = value;
        } else if (value.event === 'failed') throw Error('LENS_WORKER_FAILED');
      } else if (!line.startsWith('NATIVE ')) throw Error('INVALID_PROBE_EVENT');
    }
    return state;
  };
  try {
    const deadline = Date.now() + startupMs;
    while (!prepared) {
      observe();
      if (prepared) break;
      if (confirmed) throw Error('LENS_WORKER_EXITED');
      if (Date.now() >= deadline) throw Error('LENS_TIMEOUT');
      await pause();
    }
  } catch (error) {
    failure = error;
  }

  // No interval survives this function. Cleanup observes exit independently of
  // parsing: malformed output must not stop us from confirming our child's exit.
  const waitExit = async (milliseconds) => {
    const deadline = Date.now() + milliseconds;
    do {
      const state = native.observe(child);
      confirmed = state.activeProcesses === 0 && state.exitCode !== -1;
      if (confirmed) return;
      await pause();
    } while (Date.now() < deadline);
    throw Error('CLEANUP_FAILED');
  };
  try {
    if (!confirmed) {
      try {
        native.requestStop(child);
        await waitExit(gracefulMs);
      } catch {
        native.forceStop(child);
        await waitExit(forcedMs);
      }
    }
    native.release(child);
    await onConfirmedExit();
  } catch (cleanup) {
    throw new AggregateError(failure ? [failure, cleanup] : [cleanup], 'PROBE_CLEANUP_FAILED', {
      cause: cleanup,
    });
  }
  if (failure) throw failure;
  return prepared;
}
