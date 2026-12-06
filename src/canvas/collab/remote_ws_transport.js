import { STATUS } from "./session.js";
import { VOO_REMOTE_COLLAB_WS_PATH } from "../../shared/remote_server_contract.js";

const RETRY_MS = 1500;
const BINARY_STEP = 8192;

function encodeFrame(frame) {
  if (typeof frame === "string") return { text: frame };
  const bytes = frame instanceof Uint8Array ? frame : new Uint8Array(frame);
  let data = "";
  for (let i = 0; i < bytes.length; i += BINARY_STEP) {
    data += String.fromCharCode(...bytes.subarray(i, i + BINARY_STEP));
  }
  return { binary: btoa(data) };
}

function decodeFrame(frame) {
  if (typeof frame?.text === "string") return frame.text;
  if (typeof frame?.binary !== "string") throw new Error("Invalid remote collab frame");
  return Uint8Array.from(atob(frame.binary), (char) => char.charCodeAt(0));
}

/**
 * Host-centered WebSocket collaboration transport over LAN, Tailscale, or
 * Cloudflare Tunnel (`ws://` or `wss://` on `/api/voo-remote/collab`).
 */
export function createRemoteWsTransport(
  room,
  handlers,
  { url, token, initialAccess, WebSocketImpl = WebSocket } = {},
) {
  const address = new URL(url);
  if (
    (address.protocol !== "ws:" && address.protocol !== "wss:") ||
    address.pathname !== VOO_REMOTE_COLLAB_WS_PATH ||
    address.username ||
    address.password
  ) {
    throw new Error("Invalid remote collab WebSocket URL");
  }
  if (typeof token !== "string" || token.trim().length < 16) {
    throw new Error("Invalid remote collab token");
  }
  if (initialAccess !== undefined && !["view", "edit"].includes(initialAccess)) {
    throw new Error("Invalid remote collab access");
  }

  const selfId = handlers.connectionId ?? crypto.randomUUID();
  let socket = null;
  let timer = null;
  let closed = false;
  let hostAccess = initialAccess;
  const peers = new Set();

  const send = (peerId, wire) => {
    if (socket?.readyState === 1 && peers.has(peerId)) {
      socket.send(
        JSON.stringify({ v: 1, t: "signal", to: peerId, data: encodeFrame(wire) }),
      );
    }
  };

  const connect = () => {
    socket = new WebSocketImpl(address.href);
    socket.onopen = () => {
      socket.send(
        JSON.stringify({ v: 1, t: "join", room, peerId: selfId, token }),
      );
      if (hostAccess) {
        socket.send(JSON.stringify({ v: 1, t: "access", access: hostAccess }));
      }
    };
    socket.onmessage = (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message?.v !== 1) return;
      if (message.t === "roster" && Array.isArray(message.peers)) {
        const next = new Set(message.peers.filter((id) => id !== selfId));
        for (const peer of peers) {
          if (!next.has(peer)) {
            peers.delete(peer);
            handlers.onPeerGone?.(peer);
          }
        }
        for (const peer of next) {
          if (!peers.has(peer)) {
            peers.add(peer);
            handlers.onPeer?.(peer);
          }
        }
        handlers.onStatus?.(STATUS.CONNECTED);
      } else if (
        message.t === "signal" &&
        message.to === selfId &&
        typeof message.from === "string"
      ) {
        if (!peers.has(message.from)) {
          peers.add(message.from);
          handlers.onPeer?.(message.from);
        }
        handlers.onMessage?.(message.from, decodeFrame(message.data));
      }
    };
    socket.onerror = () => {
      try {
        socket.close();
      } catch {
        // ignore
      }
    };
    socket.onclose = () => {
      for (const peer of peers) handlers.onPeerGone?.(peer);
      peers.clear();
      if (!closed) {
        handlers.onStatus?.(STATUS.CONNECTING);
        timer = setTimeout(connect, RETRY_MS);
      }
    };
  };

  connect();

  return {
    send,
    broadcast: (wire) => {
      for (const peer of peers) send(peer, wire);
    },
    bufferedAmount: () => socket?.bufferedAmount ?? 0,
    setAccess(access) {
      if (!["view", "edit"].includes(access)) throw new Error("Invalid remote collab access");
      hostAccess = access;
      if (socket?.readyState === 1) {
        socket.send(JSON.stringify({ v: 1, t: "access", access }));
      }
    },
    close() {
      closed = true;
      clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // ignore
      }
    },
  };
}
