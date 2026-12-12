import { spawn, spawnSync } from 'node:child_process';

export async function ready(url, child) {
  const deadline = Date.now() + Number(process.env.VOO_DESIGN_BENCH_READY_MS || 240000);
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.startError) throw child.startError || new Error(`Server exited: ${child.exitCode}`);
    try { if ((await fetch(url, { signal: AbortSignal.timeout(2000) })).ok) return; } catch {}
    await new Promise(resolveWait => setTimeout(resolveWait, 250));
  }
  throw new Error(`Server did not become ready: ${url}`);
}

/** The editor mounts lazily behind the welcome screen. A fresh browser profile
 * has no document, so open one before waiting for the ?voo-test=1 test hook.
 * Vite's dependency discovery can reload the page mid-way and reset the store,
 * so retry until the editor mounts or the deadline passes. */
export async function openEditor(page, { timeout = 180000 } = {}) {
  const deadline = Date.now() + timeout;
  let lastError;
  while (Date.now() < deadline) {
    try {
      await page.evaluate(async () => {
        const { useDesignStore } = await import('/src/store/design_store.js');
        const store = useDesignStore.getState();
        if (store.welcomeOpen && !store.activeDocumentId) store.newVooProject({ label: 'Bench' });
        else if (store.welcomeOpen) store.setWelcomeOpen(false);
      });
    } catch (error) { lastError = error; }
    try {
      await page.waitForFunction(() => !!window.__vooEditor, null, { timeout: Math.min(10000, deadline - Date.now()) });
      return page;
    } catch (error) { lastError = error; }
    if (Date.now() >= deadline) break;
    // Vite discovers dependencies while the editor chunk loads and expects the
    // page to reload onto the re-optimized bundle. The bench serves without HMR,
    // so nothing reloads by itself and the lazy editor import can hang forever.
    try {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(500);
    } catch (error) { lastError = error; await page.waitForTimeout(1000); }
  }
  throw new Error(`Editor did not mount within ${timeout}ms${lastError ? `: ${lastError.message}` : ''}`);
}

export const browserOptions = { headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--max-old-space-size=3072', '--disable-dev-shm-usage'] };

/** npm is a shell script on POSIX and npm.cmd on Windows, where Node only
 * spawns it through a shell. Callers pass plain argument arrays either way. */
export function spawnNpm(args, options = {}) {
  const windows = process.platform === 'win32';
  return spawn(windows ? 'npm.cmd' : 'npm', args, windows ? { ...options, shell: true } : options);
}

const waitExit = (child, ms) => new Promise(resolve => {
  if (child.exitCode !== null || child.signalCode != null) return resolve(true);
  const onExit = () => { clearTimeout(timer); resolve(true); };
  const timer = setTimeout(() => { child.removeListener('exit', onExit); resolve(child.exitCode !== null || child.signalCode != null); }, ms);
  child.once('exit', onExit);
});

// Children are detached so terminate the whole server process group.
// Windows has no process-group signals; taskkill walks the child tree instead.
export async function awaitKill(child, { termMs = 1500, killMs = 1500, platform = process.platform, taskkill } = {}) {
  if (!child.pid) return;
  if (platform === 'win32') {
    const killTree = taskkill ?? (force => spawnSync('taskkill', ['/pid', String(child.pid), '/T', ...(force ? ['/F'] : [])], { stdio: 'ignore' }));
    killTree(false);
    await waitExit(child, termMs);
    // The tree may still contain descendants after its leader exits.
    killTree(true);
    if (!await waitExit(child, killMs)) throw new Error(`Process ${child.pid} did not exit after taskkill /F`);
    return;
  }
  const exited = () => child.exitCode !== null || child.signalCode != null;
  const signal = name => {
    try { process.kill(-child.pid, name); }
    catch (error) { if (error.code !== 'ESRCH') throw error; }
  };
  const wait = ms => new Promise(resolve => {
    if (exited()) return resolve(true);
    const onExit = () => { clearTimeout(timer); resolve(true); };
    const timer = setTimeout(() => { child.removeListener('exit', onExit); resolve(exited()); }, ms);
    child.once('exit', onExit);
  });
  signal('SIGTERM');
  await wait(termMs);
  // The group may still contain descendants after its leader exits.
  signal('SIGKILL');
  if (!await wait(killMs)) throw new Error(`Process ${child.pid} did not exit after SIGKILL`);
}
