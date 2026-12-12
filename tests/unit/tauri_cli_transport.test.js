import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWsIpcAdapter } from '../../electron/ws_ipc_adapter.js';
import { attachTauriCliPipe } from '../../electron/tauri_cli_pipe.js';
import { CLI_BRIDGE_ADVANCE_TIMEOUT_MS, CLI_BRIDGE_CHANNEL as channel } from '../../src/shared/cli_bridge_protocol.js';
import { afterEach, expect, it, vi } from 'vitest';
import { installTauriDesktopBridge } from '../../src/shared/tauri_desktop_bridge.js';
import { streamCliStep } from '../../src/canvas/agent/cli_agent_step.js';
import { cliTransport } from '../../src/canvas/components/agent-panel/local_cli_bridge.js';

const step = (signal = new AbortController().signal, onText) => streamCliStep({
  config: { model: 'codex:synthetic' }, messages: [{ role: 'user', content: '合成 text' }], tools: [], signal, onText,
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

it('does not advertise a probe-only WebView as runnable or silently dial a browser socket', async () => {
  const socket = vi.fn();
  vi.stubGlobal('WebSocket', socket);
  const invoke = vi.fn(async cmd => {
    if (cmd === 'cli_check_status') return { installed: true, authenticated: true };
    throw new Error('missing bridge');
  });
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
  installTauriDesktopBridge();
  const status = await window.vooDesktop.localCli.checkStatus('codex');
  expect.soft(status.ready).toBe(false);
  expect.soft(cliTransport()).not.toBe('runnable');
  await expect(step()).rejects.toThrow('cli.bridgeDisconnected');
  expect(socket).not.toHaveBeenCalled();
});

// Real renderer, stream, wire codec, private-pipe adapter and IPC dispatch.
// Replace Tauri's native callback boundary and the installed CLI, never listen.
const ready = { installed: true, authenticated: true, ready: true, status: 'ready' };
function fixture({ auth = ready, answer, generation = 1 } = {}) {
  const input = new PassThrough();
  const output = new PassThrough();
  const adapter = createWsIpcAdapter();
  const advance = vi.fn(answer ?? ((event, options) => {
    event.sender.send('voo:codex-text', { requestId: 'other', text: 'skip' });
    event.sender.send('voo:codex-text', { requestId: options.requestId, text: '你好', offset: 0 });
    return { ok: true, done: true, text: '你好 hello' };
  }));
  const cancel = vi.fn(() => ({ ok: true }));
  const checkStatus = vi.fn(async () => auth);
  adapter.ipcMain.handle(channel.ADVANCE, advance);
  adapter.ipcMain.handle(channel.CANCEL, cancel);
  adapter.ipcMain.handle(channel.CHECK_ALL, () => ({ codex: auth }));
  adapter.ipcMain.handle('voo:cli-status', checkStatus);
  let callback, index = 0;
  const deliver = packet => callback({ index: index++, ...packet });
  output.on('data', chunk => {
    const line = chunk.toString().trimEnd();
    if (line === 'voo-cli-pipe-v1') return;
    if (line.startsWith(`${generation} `)) deliver({ message: line.slice(line.indexOf(' ') + 1) });
  });
  attachTauriCliPipe({ input, output, adapter, checkStatus });
  const invoke = vi.fn(async (cmd, args) => {
    if (cmd === 'cli_pipe_open' && args.channel === '__CHANNEL__:22') {
      input.write(`${generation} open\n`);
      return generation;
    }
    if (cmd === 'cli_pipe_send' && args.generation === generation) {
      input.write(`${generation} ${args.frame}\n`);
      return;
    }
    throw new Error('cli.unauthorizedSender');
  });
  const unregisterCallback = vi.fn();
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {
    invoke, transformCallback(fn) { callback = fn; return 22; }, unregisterCallback,
  } });
  installTauriDesktopBridge();
  return { advance, cancel, checkStatus, deliver, unregisterCallback, cli: window.vooDesktop.localCli };
}

it('sends only the requested model and reconciles authenticated text with the final snapshot', async () => {
  const { cli, advance, cancel } = fixture();
  expect(await cli.checkAll()).toEqual({ codex: ready });
  expect(cliTransport()).toBe('runnable');
  const chunks = [];
  await expect(step(undefined, value => chunks.push(value))).resolves.toEqual({ text: '你好 hello', toolCalls: [] });
  expect(chunks).toEqual(['你好', ' hello']);
  expect(advance.mock.calls[0][1]).toMatchObject({ cliId: 'codex', model: 'synthetic', messages: [{ role: 'user', content: '合成 text' }] });
  expect(cancel).not.toHaveBeenCalled();
});

it.each([
  [{ installed: false }, 'cli.notInstalled'],
  [{ installed: true, ready: true }, 'agent.connection.loginRequired'],
  [{ ...ready, authenticated: false }, 'agent.connection.loginRequired'],
])('refuses missing CLI or missing login before dispatch', async (auth, code) => {
  const { advance } = fixture({ auth });
  await expect(step()).rejects.toThrow(code);
  expect(advance).not.toHaveBeenCalled();
});

it('refuses invalid host handshakes, even with an installed CLI', async () => {
  const { advance } = fixture({ generation: '1' });
  await expect(step()).rejects.toThrow('cli.bridgeDisconnected');
  expect(advance).not.toHaveBeenCalled();
});

it('rejects arbitrary external commands at the private channel boundary', async () => {
  const { cli, advance } = fixture();
  await cli.checkAll();
  await expect(cli.advance({ externalMcp: 'call', servers: [{ command: 'synthetic' }] })).rejects.toThrow('cli.invalidRequest');
  expect(advance).not.toHaveBeenCalled();
});

it('reports a failed CLI result and cancels the same request', async () => {
  const { advance, cancel } = fixture({ answer: () => ({ ok: false, code: 'cli.sessionBusy' }) });
  await expect(step()).rejects.toThrow('cli.sessionBusy');
  expect(cancel.mock.calls[0][1].requestId).toBe(advance.mock.calls[0][1].requestId);
});

it.each(['abort', 'timeout', 'disconnect', 'malformed'])('settles a pending step on %s', async mode => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { advance, cancel, deliver, unregisterCallback } = fixture({ answer: () => new Promise(() => {}) });
  const controller = new AbortController();
  const result = step(controller.signal).catch(e => e);
  await vi.advanceTimersByTimeAsync(0);
  expect(advance).toHaveBeenCalledTimes(1);
  if (mode === 'abort') controller.abort();
  else if (mode === 'timeout') await vi.advanceTimersByTimeAsync(CLI_BRIDGE_ADVANCE_TIMEOUT_MS);
  else deliver(mode === 'disconnect' ? { end: true } : { message: 'not JSON' });
  const error = await result;
  if (mode === 'abort') expect(error.name).toBe('AbortError');
  else if (mode === 'timeout') expect(error.message).toMatch(/agentStreamStalled|cli.bridgeTimeout/);
  else {
    expect(error.message).toBe('cli.bridgeDisconnected');
    expect(unregisterCallback).toHaveBeenCalledWith(22);
    expect(cliTransport()).not.toBe('runnable');
  }
  if (mode === 'abort' || mode === 'timeout') expect(cancel.mock.calls[0][1].requestId).toBe(advance.mock.calls[0][1].requestId);
});

it('drives the real bridge script over anonymous pipes without the loopback server', async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const child = spawn(process.execPath, ['scripts/cli-bridge.mjs', '--tauri-pipe'], {
    cwd: root,
    env: {
      ...process.env, PATH: '',
      VOO_CLI_BRIDGE_PARENT_PID: String(process.pid),
      // Pipe mode must never initialize the listener, so an unusable port is inert.
      VOO_CLI_BRIDGE_PORT: 'not-a-port',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  const lines = createInterface({ input: child.stdout });
  const queued = [], waiting = [];
  lines.on('line', line => { const wake = waiting.shift(); if (wake) wake(line); else queued.push(line); });
  const nextLine = () => queued.length ? Promise.resolve(queued.shift()) : new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no pipe line; stderr: ${stderr}`)), 5000);
    waiting.push(line => { clearTimeout(timer); resolve(line); });
  });
  const sent = (generation, frame) => child.stdin.write(`${generation} ${JSON.stringify(frame)}\n`);
  try {
    expect(await nextLine()).toBe('voo-cli-pipe-v1');
    child.stdin.write('1 open\n');
    sent(1, { type: 'invoke', id: 'boundary', channel: 'voo:codex-advance', args: [{ cliId: 'codex', requestId: 'r', mcpServers: [{ id: 'synthetic' }] }] });
    expect(JSON.parse((await nextLine()).slice(2))).toMatchObject({ type: 'result', id: 'boundary', ok: false, error: 'cli.invalidRequest' });
    sent(1, { type: 'invoke', id: 'unknown', channel: 'voo:not-a-channel', args: [] });
    expect(JSON.parse((await nextLine()).slice(2))).toMatchObject({ type: 'result', id: 'unknown', ok: false, error: 'cli.unauthorizedSender' });
    // A frame from a closed generation is dropped, not answered.
    sent(2, { type: 'invoke', id: 'stale', channel: 'voo:not-a-channel', args: [] });
    child.stdin.end();
    const exit = await new Promise(resolve => child.once('exit', resolve));
    expect(exit).toBe(0);
    expect(queued).toEqual([]);
  } finally {
    child.kill();
  }
});
