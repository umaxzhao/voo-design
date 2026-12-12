import { createWebCliBridge } from '../canvas/components/agent-panel/web-cli-bridge.js';

// Feed the existing request IDs, timeouts, cancellation and stream handling
// from a Tauri IPC channel. Never fall back to a public loopback socket.
export function createTauriLocalCli(invoke, probes) {
  const ipc = window.__TAURI_INTERNALS__;
  class Pipe extends EventTarget {
    readyState = 0;
    constructor() {
      super();
      // Tauri 2 Channel messages can arrive out of order when a large payload
      // uses the data queue. Drain by index, including the final end marker.
      let index = 0;
      const pending = new Map();
      this.callback = ipc.transformCallback(packet => {
        if (this.readyState === 3) return;
        if (!Number.isSafeInteger(packet?.index) || packet.index < index) return this.close();
        pending.set(packet.index, packet);
        while (pending.has(index)) {
          const { message, end } = pending.get(index);
          pending.delete(index++);
          if (end || typeof message !== 'string') return this.close();
          try {
            const frame = JSON.parse(message);
            if (frame?.type === 'result') {
              if (typeof frame.id !== 'string' || typeof frame.ok !== 'boolean') return this.close();
            } else if (frame?.type !== 'event' || frame.channel !== 'voo:codex-text') return this.close();
          } catch { return this.close(); }
          this.dispatchEvent(new MessageEvent('message', { data: message }));
        }
      });
      invoke('cli_pipe_open', { channel: `__CHANNEL__:${this.callback}` }).then(generation => {
        if (this.readyState === 3) return;
        if (!Number.isSafeInteger(generation) || generation < 1) return this.close();
        this.generation = generation;
        this.readyState = 1;
        this.dispatchEvent(new Event('open'));
      }).catch(() => this.close());
    }
    send(frame) {
      invoke('cli_pipe_send', { generation: this.generation, frame }).catch(() => this.close());
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      ipc.unregisterCallback?.(this.callback);
      this.dispatchEvent(new Event('close'));
    }
  }
  const bridge = createWebCliBridge({ WebSocketImpl: Pipe });
  const unavailable = status => ({
    ...status, ready: false, authenticated: false, status: 'unavailable', reasonKey: 'cli.bridgeDisconnected',
  });
  return {
    get canInvokeCli() { return bridge.isOpen(); },
    isOpen: bridge.isOpen,
    openPipe: bridge.open,
    onText: bridge.onText,
    advance: bridge.advance,
    cancel: options => bridge.isOpen() ? bridge.cancel(options) : Promise.resolve({ ok: false }),
    async checkStatus(id) {
      if (await bridge.open()) return bridge.checkStatus(id);
      return unavailable(await probes.checkStatus(id));
    },
    async checkAll() {
      if (await bridge.open()) return bridge.checkAll();
      const statuses = (await probes.checkAll()) || {};
      return Object.fromEntries(Object.entries(statuses).map(([id, status]) => [id, unavailable(status)]));
    },
  };
}
