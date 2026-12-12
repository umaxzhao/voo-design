import { afterEach, expect, it, vi } from 'vitest';
import { installTauriDesktopBridge } from '../../src/shared/tauri_desktop_bridge.js';
import { streamCliStep } from '../../src/canvas/agent/cli_agent_step.js';
import { cliTransport } from '../../src/canvas/components/agent-panel/local_cli_bridge.js';

const step = (signal = new AbortController().signal) => streamCliStep({
  config: { model: 'codex:synthetic' }, messages: [{ role: 'user', content: '合成 text' }], tools: [], signal,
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
