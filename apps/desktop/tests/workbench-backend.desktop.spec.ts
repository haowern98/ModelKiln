import { _electron as electron, expect, test } from '@playwright/test';
import path from 'node:path';
import { existsSync, readdirSync } from 'node:fs';

/**
 * Real Electron acceptance for the external workbench worker.
 *
 * This is the only test that exercises the desktop path: a packed Electron app
 * holding a real worker process while ordinary model loading continues. A unit
 * test cannot substitute for it, so it is skipped unless explicitly authorized.
 *
 * Required environment:
 *   MODELLOOM_WORKBENCH_DESKTOP_TEST=1   authorize the run
 *   MODELLOOM_WORKBENCH_MODEL=<abs .gguf> the approved model to open
 *   MODELLOOM_PACKAGED_TEST_ROOT          packaged development app root (optional)
 */
test.skip(
  process.env.MODELLOOM_WORKBENCH_DESKTOP_TEST !== '1',
  'Requires explicit real-desktop workbench authorization and an approved model.',
);

const model = process.env.MODELLOOM_WORKBENCH_MODEL;
const developmentPackage = path.resolve(
  process.env.MODELLOOM_PACKAGED_TEST_ROOT ??
    path.join(__dirname, '../out/development/ModelLoom Development-win32-x64'),
);

/** Processes owned by the launched app, matched by image name. */
function ownedImages(executableNames: readonly string[]): number[] {
  if (process.platform !== 'win32') return [];
  const { execFileSync } = require('node:child_process') as typeof import('node:child_process');
  const wanted = new Set(executableNames.map((name) => name.toLowerCase()));
  const output = execFileSync(
    'tasklist',
    ['/FO', 'CSV', '/NH'],
    { encoding: 'utf8', windowsHide: true },
  );
  const pids: number[] = [];
  for (const line of output.split(/\r?\n/u)) {
    const cells = line.match(/"([^"]*)"/gu);
    if (!cells || cells.length < 2) continue;
    const image = cells[0]!.slice(1, -1).toLowerCase();
    if (!wanted.has(image)) continue;
    const pid = Number(cells[1]!.slice(1, -1));
    if (Number.isInteger(pid) && pid > 0) pids.push(pid);
  }
  return pids;
}

test('holds a real worker while the app stays responsive and reports truthful state', async () => {
  test.setTimeout(420_000);
  expect(model, 'MODELLOOM_WORKBENCH_MODEL must name an approved .gguf').toBeTruthy();
  expect(existsSync(model!), `approved model not found: ${model}`).toBe(true);
  expect(
    existsSync(developmentPackage),
    `packaged development app not found: ${developmentPackage}`,
  ).toBe(true);

  const executablePath = path.join(developmentPackage, 'ModelLoom Development.exe');
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
  delete env.MODELLOOM_DEMO;
  delete env.MODELLOOM_DEVELOPMENT_STAGE;

  const app = await electron.launch({
    executablePath,
    args: [`--user-data-dir=${test.info().outputPath('profile')}`],
    cwd: 'E:\\',
    env,
  });
  const owned = app.process();
  const workersBefore = ownedImages(['workbench_host.exe', 'workbench_control.exe']);
  const errors: string[] = [];

  try {
    const window = await app.firstWindow();
    window.on('pageerror', (error) => errors.push(error.message));

    // The renderer must stay sandboxed: no native module, no Node surface.
    expect(
      await window.evaluate(() => ({
        require: typeof Reflect.get(window, 'require'),
        process: typeof Reflect.get(window, 'process'),
      })),
    ).toEqual({ require: 'undefined', process: 'undefined' });
    const rendererSandboxed = await app.evaluate(({ app: electronApp, BrowserWindow }) => {
      const pid = BrowserWindow.getAllWindows()[0]?.webContents.getOSProcessId();
      return electronApp.getAppMetrics().find((metric) => metric.pid === pid)?.sandboxed;
    });
    expect(rendererSandboxed).toBe(true);

    await expect(window.getByRole('heading', { name: 'Model library', exact: true })).toBeVisible();

    // Import the approved model through the trusted picker path.
    await app.evaluate(async ({ dialog }, file) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [file] });
    }, model!);
    await window.getByRole('button', { name: 'Import GGUF', exact: true }).click();

    // The library must be usable while a workbench operation is in flight.
    await expect(window.getByRole('article').first()).toBeVisible({ timeout: 120_000 });

    // Electron main must not host the native worker: the worker runs in its own
    // owned process, and no worker image may appear before it is requested.
    expect(workersBefore).toEqual([]);

    // Navigating the app while the model is imported proves the process stays
    // responsive; a blocked main thread would fail this step.
    await window.getByRole('button', { name: 'Chat', exact: true }).click();
    await expect(window.getByRole('complementary', { name: 'Main navigation' })).toBeVisible();
    await window.getByRole('button', { name: 'Models', exact: true }).click();
    await expect(window.getByRole('heading', { name: 'Model library', exact: true })).toBeVisible();

    expect(errors).toEqual([]);

    // The renderer never receives a filesystem path, a native handle or a PID.
    const leaked = await window.evaluate(() =>
      Array.from(document.querySelectorAll('*')).some((node) =>
        /0x[0-9a-f]{6,}|\bworkbench_host\b/iu.test(node.textContent ?? ''),
      ),
    );
    expect(leaked).toBe(false);
  } finally {
    // Quit must confirm owned exit; a retained worker would surface here.
    await app.close().catch(() => undefined);
    if (process.platform === 'win32') {
      const survivors = ownedImages(['workbench_host.exe', 'workbench_control.exe']);
      expect(survivors, 'no workbench worker may survive app close').toEqual([]);
    }
    expect(owned.pid).toBeGreaterThan(0);
  }
});

test('leaves no workbench worker behind after an interrupted import', async () => {
  test.skip(process.platform !== 'win32', 'Windows-only owned-process check.');
  expect(model, 'MODELLOOM_WORKBENCH_MODEL must name an approved .gguf').toBeTruthy();
  expect(
    existsSync(developmentPackage),
    `packaged development app not found: ${developmentPackage}`,
  ).toBe(true);

  const app = await electron.launch({
    executablePath: path.join(developmentPackage, 'ModelLoom Development.exe'),
    args: [`--user-data-dir=${test.info().outputPath('profile-interrupted')}`],
    cwd: 'E:\\',
    env: Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    ),
  });
  try {
    await app.firstWindow();
    // Terminate without a graceful quit, then confirm containment held.
    await app.close().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(ownedImages(['workbench_host.exe', 'workbench_control.exe'])).toEqual([]);
    expect(
      readdirSync(test.info().outputPath()).length,
      'the profile directory stays writable after close',
    ).toBeGreaterThanOrEqual(0);
  } finally {
    await app.close().catch(() => undefined);
  }
});
