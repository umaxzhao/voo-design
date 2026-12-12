import { EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';
import { CLI_BRIDGE_CHANNEL as channel } from '../src/shared/cli_bridge_protocol.js';

// The Tauri host passes only its own child's anonymous pipes. No listener,
// URL, bearer token, or CLI credentials cross into the WebView.
export function attachTauriCliPipe({ adapter, input, output, checkStatus }) {
  const lines = createInterface({ input, crlfDelay: Infinity });
  let current;
  lines.on('close', () => current?.close());
  lines.on('line', line => {
    const split = line.indexOf(' ');
    const generation = line.slice(0, split);
    const data = line.slice(split + 1);
    if (!/^\d+$/.test(generation)) return;
    if (data === 'open') {
      current?.close();
      current = session(generation);
    } else if (generation === current?.generation) {
      void current.receive(data);
    }
  });
  output.write('voo-cli-pipe-v1\n');

  function session(generation) {
    const socket = new EventEmitter();
    let closed = false;
    const starting = new Set();
    socket.send = frame => {
      if (!closed) output.write(`${generation} ${frame}\n`);
    };
    socket.close = () => {
      closed = true;
      starting.clear();
      socket.emit('close');
    };
    adapter.attach(socket);
    async function receive(data) {
      let frame;
      try { frame = JSON.parse(data); } catch { return socket.close(); }
      const fail = error => socket.send(JSON.stringify({ type: 'result', id: frame.id, ok: false, error }));
      if (frame?.type !== 'invoke' || typeof frame.id !== 'string' || !Array.isArray(frame.args)) return socket.close();
      const [options] = frame.args;
      switch (frame.channel) {
        case channel.CHECK_ALL:
          frame.args = [];
          break;
        case 'voo:cli-status':
          if (typeof options !== 'string') return fail('cli.invalidRequest');
          frame.args = [options]; // never accept renderer-supplied paths or environment
          break;
        case channel.CANCEL:
          if (typeof options?.requestId !== 'string') return fail('cli.invalidRequest');
          starting.delete(options.requestId);
          break;
        case channel.ADVANCE: {
          if (!['codex', 'claude', 'antigravity'].includes(options?.cliId) ||
              typeof options.requestId !== 'string' || options.externalMcp ||
              !Array.isArray(options.mcpServers) || options.mcpServers.length) return fail('cli.invalidRequest');
          // Preserve the backend's installation/login gate, including for a
          // stored model chosen before the CLI's authorization changed.
          const { requestId } = options;
          if (starting.has(requestId)) return fail('cli.sessionBusy');
          starting.add(requestId);
          let status;
          try { status = await checkStatus(options.cliId); } catch { /* fail closed */ }
          if (!starting.delete(requestId)) return fail('cli.cancelled');
          if (!status) return fail('agent.connection.statusUnavailable');
          if (!status.installed) return fail('cli.notInstalled');
          if (status.authenticated !== true || status.ready !== true) return fail('agent.connection.loginRequired');
          break;
        }
        default: return fail('cli.unauthorizedSender');
      }
      if (!closed) socket.emit('message', JSON.stringify(frame));
    }
    return { generation, receive, close: socket.close };
  }
}
