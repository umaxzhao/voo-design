import { expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { awaitKill, spawnNpm } from '../../scripts/design-bench/runtime.mjs';

it.each([false, true])('awaits server exit (ignores SIGTERM: %s)', async ignoreTerm => {
  vi.useFakeTimers();
  const child = Object.assign(new EventEmitter(), { pid: 12345, exitCode: null, signalCode: null });
  const kill = vi.spyOn(process, 'kill').mockImplementation((pid, signal) => {
    expect(pid).toBe(-child.pid);
    if (child.signalCode === null && (signal === 'SIGKILL' || !ignoreTerm)) setTimeout(() => {
      child.signalCode = signal;
      child.emit('exit', null, signal);
    }, 5);
    return true;
  });
  try {
    let finished = false;
    const stopping = awaitKill(child, { termMs: 30, killMs: 1000, platform: 'linux' }).then(() => { finished = true; });
    await vi.advanceTimersByTimeAsync(ignoreTerm ? 30 : 4);
    expect(finished).toBe(false);
    await vi.runAllTimersAsync();
    await stopping;
    expect(child.signalCode).toBe(ignoreTerm ? 'SIGKILL' : 'SIGTERM');
    expect(child.listenerCount('exit')).toBe(0);
    expect(kill).toHaveBeenCalledWith(-child.pid, 'SIGKILL');
  } finally { vi.restoreAllMocks(); vi.useRealTimers(); }
});

it('walks the child tree with taskkill on Windows', async () => {
  vi.useFakeTimers();
  const child = Object.assign(new EventEmitter(), { pid: 12345, exitCode: null, signalCode: null });
  const taskkill = vi.fn(force => { if (force) setTimeout(() => { child.signalCode = 'SIGKILL'; child.emit('exit', null, 'SIGKILL'); }, 5); return { status: 0 }; });
  try {
    const stopping = awaitKill(child, { termMs: 30, killMs: 1000, platform: 'win32', taskkill });
    await vi.advanceTimersByTimeAsync(30);
    await vi.runAllTimersAsync();
    await stopping;
    expect(taskkill.mock.calls).toEqual([[false], [true]]);
    expect(child.listenerCount('exit')).toBe(0);
  } finally { vi.useRealTimers(); }
});

it('spawns npm through a shell on Windows only', async () => {
  const child = spawnNpm(['--version'], { stdio: ['ignore', 'pipe', 'ignore'] });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  const code = await new Promise((resolve, reject) => { child.on('error', reject); child.on('exit', resolve); });
  expect(code).toBe(0);
  expect(output.trim()).toMatch(/^\d+\.\d+\.\d+/);
});
