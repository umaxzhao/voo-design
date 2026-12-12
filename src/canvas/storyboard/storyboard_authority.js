/**
 * In-memory hand-off of a confirmed Storyboard authorization from the UI to
 * the code that actually submits the paid job.
 *
 * This is the only place authority may travel: a ticket is kept in this
 * module's Map, never in the model prompt, an agent argument, a log line, a
 * receipt or persisted document state. `take` removes the ticket before the
 * caller can submit, so a second consumer (double click, replay, undo/redo,
 * reload) gets nothing and the guard sees at most one submit per confirmation.
 */
const pending = new Map();

function isTicket(ticket) {
  return Boolean(
    ticket &&
      typeof ticket === "object" &&
      typeof ticket.shotId === "string" &&
      typeof ticket.versionHash === "string" &&
      (ticket.localOnly === true || typeof ticket.authorizationId === "string"),
  );
}

/** Registers one confirmed ticket. Replacing an unconsumed ticket is refused. */
export function registerShotAuthorization(ticket, { boardId = null } = {}) {
  if (!isTicket(ticket)) throw new Error("storyboardInvalidAuthorization");
  if (pending.has(ticket.shotId)) throw new Error("storyboardAuthorizationAlreadyPending");
  pending.set(ticket.shotId, Object.freeze({ ticket: Object.freeze({ ...ticket }), boardId }));
  return true;
}

/** Reads the pending ticket without consuming it (UI status only). */
export function peekShotAuthorization(shotId) {
  return pending.get(shotId)?.ticket ?? null;
}

/**
 * Consumes the pending ticket for the exact shot version. A mismatch returns
 * null but leaves the ticket pending, because the caller may still be looking
 * at stale content; the confirmation itself is invalidated by the board.
 */
export function takeShotAuthorization(shotId, { versionHash = null, boardId = null } = {}) {
  const entry = pending.get(shotId);
  if (!entry) return null;
  if (versionHash && entry.ticket.versionHash !== versionHash) return null;
  if (boardId && entry.boardId && entry.boardId !== boardId) return null;
  pending.delete(shotId);
  return entry.ticket;
}

/** Drops every pending ticket (project close, mode switch, cancel). */
export function clearShotAuthorizations(shotId = null) {
  if (shotId == null) pending.clear();
  else pending.delete(shotId);
}
