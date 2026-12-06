import { useSyncExternalStore } from "react";
import { createCollabSession, STATUS } from "./session.js";
import { createRemoteWsTransport } from "./remote_ws_transport.js";
import { ownerKeyFromLink } from "./room.js";
import { loadIdentity } from "./identity.js";
import {
  VOO_REMOTE_COLLAB_INFO_PATH,
  buildRemoteCollabWsUrl,
  normaliseRemoteServerUrl,
} from "../../shared/remote_server_contract.js";
import { localRequest } from "../../shared/local_transport.js";

let state = {
  status: "off",
  guest: false,
  access: "edit",
  error: null,
  session: null,
};
let session = null;
let transport = null;
let detach = null;
let revision = 0;
const listeners = new Set();

function publish(patch) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export const getRemoteCollabState = () => state;
export const getRemoteCollabSession = () => session;
export const subscribeRemoteCollab = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useRemoteCollabState = () =>
  useSyncExternalStore(
    subscribeRemoteCollab,
    getRemoteCollabState,
    getRemoteCollabState,
  );

function updateSession(snapshot) {
  publish({
    session: snapshot,
    access: snapshot.access ?? state.access,
    status: snapshot.status === STATUS.CONNECTED ? "ready" : "starting",
  });
}

async function ensureEditorAndAttach(current, { createShellDoc = false } = {}) {
  const [{ createDocumentBridge }, db, { useDesignStore }] = await Promise.all([
    import("./document_bridge.js"),
    import("../store/db.js"),
    import("../../store/design_store.js"),
  ]);

  if (createShellDoc) {
    const store = useDesignStore.getState();
    if (!store.activeDocumentId) {
      store.newVooProject({ label: "Shared Canvas" });
    }
  }

  const deadline = Date.now() + 6000;
  while (!globalThis.window?.__vooEditor?.getDocument) {
    if (revision !== current || Date.now() >= deadline) {
      throw new Error("Editor is not ready");
    }
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  if (revision !== current) throw new Error("Remote collab cancelled");
  detach = createDocumentBridge({
    session,
    engine: window.__vooEditor,
    store: useDesignStore,
    db,
  });
}

async function openRemoteSession({
  wsUrl,
  token,
  secret,
  roomId,
  ownerKey,
  guest,
  access,
  onAuthorityReady,
}) {
  const current = ++revision;
  detach?.();
  detach = null;
  session?.stop();
  session = null;
  transport = null;

  publish({ status: "starting", error: null, guest, access, session: null });
  const identity = loadIdentity();
  session = createCollabSession({
    userId: identity.userId,
    name: identity.name,
    onChange: updateSession,
    connect: (id, handlers) => {
      transport = createRemoteWsTransport(id, handlers, {
        url: wsUrl,
        token,
        initialAccess: guest ? undefined : access,
      });
      return transport;
    },
  });

  if (!guest) {
    await session.prepareAuthority();
  }
  await ensureEditorAndAttach(current, { createShellDoc: true });
  if (revision !== current) throw new Error("Remote collab cancelled");

  session.start(roomId, { secret, ownerKey, viaLink: guest });
  session.setAccess(access);

  if (!guest && typeof onAuthorityReady === "function") {
    const link = session.getSnapshot()?.link || "";
    const resolvedOwnerKey = ownerKeyFromLink(link);
    if (resolvedOwnerKey) {
      await onAuthorityReady(resolvedOwnerKey);
    }
  }

  return roomId;
}

/**
 * Host side: attaches the desktop app's active canvas to its own Remote VOO Server
 * WebSocket relay so any browser or paired client joins this live canvas.
 */
export async function startRemoteServerCollab({
  wsUrl,
  roomId,
  hostToken,
  guestToken,
  access = "edit",
} = {}) {
  if (!wsUrl || !roomId || !hostToken || !guestToken) return null;
  try {
    return await openRemoteSession({
      wsUrl,
      token: hostToken,
      secret: guestToken,
      roomId,
      ownerKey: undefined,
      guest: false,
      access,
      onAuthorityReady: async (ownerKey) => {
        await globalThis.window?.vooDesktop?.remoteServer?.setCollabMeta?.({
          ownerKey,
          access,
        });
      },
    });
  } catch (error) {
    detach?.();
    detach = null;
    session?.stop();
    session = null;
    transport = null;
    publish({ status: "error", error: String(error?.message || error), session: null });
    return null;
  }
}

/**
 * Guest side (Web browser or paired VOO Desktop): queries the remote server's
 * live collab room info and joins over WebSocket (`ws://` or `wss://`).
 */
export async function joinRemoteServerCollab({
  serverUrl,
  token,
  fetch: fetchImpl,
} = {}) {
  const base = normaliseRemoteServerUrl(serverUrl);
  if (!base || !token) return null;
  try {
    const info = await localRequest(`${base}${VOO_REMOTE_COLLAB_INFO_PATH}`, {
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs: 6000,
      fetch: fetchImpl,
    });
    if (!info?.ok || !info.active || !info.roomId || !info.ownerKey) {
      return null;
    }
    const wsUrl = buildRemoteCollabWsUrl(base);
    return await openRemoteSession({
      wsUrl,
      token: info.guestToken || token,
      secret: info.guestToken || token,
      roomId: info.roomId,
      ownerKey: info.ownerKey,
      guest: true,
      access: info.access === "view" ? "view" : "edit",
    });
  } catch (error) {
    publish({ status: "error", error: String(error?.message || error) });
    return null;
  }
}

export function setRemoteCollabAccess(access) {
  if (!["edit", "view"].includes(access)) return;
  if (!session || state.guest) return;
  transport?.setAccess(access);
  session.setAccess(access);
  publish({ access });
  void globalThis.window?.vooDesktop?.remoteServer?.setCollabMeta?.({ access });
}

export async function stopRemoteServerCollab() {
  revision += 1;
  const wasHost = !state.guest && Boolean(session);
  detach?.();
  detach = null;
  session?.stop();
  session = null;
  transport = null;
  if (wasHost) {
    await globalThis.window?.vooDesktop?.remoteServer?.setCollabMeta?.({
      ownerKey: null,
    });
  }
  publish({ status: "off", guest: false, error: null, session: null });
}
