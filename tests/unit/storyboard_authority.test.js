import { beforeEach, describe, expect, it } from "vitest";
import {
  clearShotAuthorizations,
  peekShotAuthorization,
  registerShotAuthorization,
  takeShotAuthorization,
} from "../../src/canvas/storyboard/storyboard_authority.js";

const ticket = {
  authorizationId: "vsz-1",
  localOnly: false,
  shotId: "shot-1",
  versionHash: "v1",
  mode: "video_model",
};

describe("storyboard in-memory authority", () => {
  beforeEach(() => clearShotAuthorizations());

  it("hands a ticket to exactly one consumer", () => {
    registerShotAuthorization(ticket, { boardId: "board-1" });
    expect(peekShotAuthorization("shot-1")).toMatchObject({ shotId: "shot-1" });
    expect(takeShotAuthorization("shot-1", { versionHash: "v1" })).toMatchObject({
      authorizationId: "vsz-1",
    });
    expect(takeShotAuthorization("shot-1", { versionHash: "v1" })).toBeNull();
    expect(peekShotAuthorization("shot-1")).toBeNull();
  });

  it("does not hand over a ticket for a different shot version or board", () => {
    registerShotAuthorization(ticket, { boardId: "board-1" });
    expect(takeShotAuthorization("shot-1", { versionHash: "v2" })).toBeNull();
    expect(takeShotAuthorization("shot-1", { versionHash: "v1", boardId: "board-2" })).toBeNull();
    expect(takeShotAuthorization("shot-1", { versionHash: "v1", boardId: "board-1" })).not.toBeNull();
  });

  it("never stores a second unconsumed ticket for the same shot", () => {
    registerShotAuthorization(ticket);
    expect(() => registerShotAuthorization(ticket)).toThrow("storyboardAuthorizationAlreadyPending");
  });

  it("rejects malformed tickets", () => {
    expect(() => registerShotAuthorization({ shotId: "shot-1" })).toThrow(
      "storyboardInvalidAuthorization",
    );
  });

  it("can be cleared on mode switch or project close", () => {
    registerShotAuthorization(ticket);
    clearShotAuthorizations("shot-1");
    expect(peekShotAuthorization("shot-1")).toBeNull();
  });
});
