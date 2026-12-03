import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectProbe } from './workbench-probe-owner.mjs';

function fixture(output, ignoreStop = false, neverExit = false) {
  let active = true,
    pending = output;
  const calls = [];
  const native = {
    observe() {
      calls.push('observe');
      const output = pending;
      pending = '';
      return { output, activeProcesses: active ? 2 : 0, exitCode: active ? -1 : 0 };
    },
    captureServer() {
      calls.push('capture');
    },
    requestStop() {
      calls.push('stop');
      if (!ignoreStop) active = false;
    },
    forceStop() {
      calls.push('force');
      if (!neverExit) active = false;
    },
    release() {
      assert.equal(active, false);
      calls.push('release');
    },
  };
  return {
    calls,
    options: {
      native,
      child: {},
      executable: 'worker.exe',
      operationId: 'op',
      onConfirmedExit() {
        calls.push('leases');
      },
      startupMs: 5,
      gracefulMs: 5,
      forcedMs: 5,
      pollMs: 1,
    },
  };
}
test('confirms exit before releasing native and file leases', async () => {
  const f = fixture(
    'ENGINE 123\nWORKBENCH {"schemaVersion":1,"operationId":"op","event":"prepared"}\n',
  );
  assert.equal((await collectProbe(f.options)).event, 'prepared');
  assert.ok(f.calls.indexOf('release') < f.calls.indexOf('leases'));
  const count = f.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(f.calls.length, count);
});
test('timeout forces the owned child and leaves no polling after cleanup', async () => {
  const f = fixture('ENGINE 123\n', true);
  await assert.rejects(collectProbe(f.options), /LENS_TIMEOUT/u);
  assert.ok(f.calls.includes('force'));
  assert.ok(f.calls.includes('leases'));
  const count = f.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(f.calls.length, count);
});
test('unconfirmed exit retains file leases', async () => {
  const f = fixture('ENGINE 123\n', true, true);
  await assert.rejects(collectProbe(f.options), /PROBE_CLEANUP_FAILED/u);
  assert.ok(!f.calls.includes('release'));
  assert.ok(!f.calls.includes('leases'));
});
test('observation errors reject without an uncaught timer callback', async () => {
  const f = fixture('ENGINE 123\n');
  const observe = f.options.native.observe;
  let first = true;
  f.options.native.observe = () => {
    if (first) {
      first = false;
      throw Error('OBSERVE_FAILED');
    }
    return observe();
  };
  await assert.rejects(collectProbe(f.options), /OBSERVE_FAILED/u);
  assert.ok(f.calls.includes('leases'));
});
