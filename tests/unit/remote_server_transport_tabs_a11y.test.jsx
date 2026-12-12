// The share-transport selector (LAN / Tailscale / Cloudflare) is a tablist, so
// the ARIA tabs pattern applies: one tab stop on the selected transport,
// ArrowLeft and ArrowRight move the selection (wrapping), Home/End jump to the
// ends, and focus follows the selection. Before this test every transport tab
// was a Tab stop and no key was handled.
import { describe, expect, it, vi } from "vitest";

import {
  remoteTransportTabIndex,
  remoteTransportTabsProps,
} from "../../src/canvas/components/settings_remote_server.jsx";
import { VOO_REMOTE_SERVER_MODE } from "../../src/shared/remote_server_contract.js";

const MODES = [
  VOO_REMOTE_SERVER_MODE.LAN,
  VOO_REMOTE_SERVER_MODE.TAILSCALE,
  VOO_REMOTE_SERVER_MODE.CLOUDFLARE,
];

describe("remote server transport tabs", () => {
  it("moves between transports with arrows and wraps", () => {
    expect(remoteTransportTabIndex(VOO_REMOTE_SERVER_MODE.LAN, "ArrowRight")).toBe(
      VOO_REMOTE_SERVER_MODE.TAILSCALE,
    );
    expect(remoteTransportTabIndex(VOO_REMOTE_SERVER_MODE.CLOUDFLARE, "ArrowRight")).toBe(
      VOO_REMOTE_SERVER_MODE.LAN,
    );
    expect(remoteTransportTabIndex(VOO_REMOTE_SERVER_MODE.LAN, "ArrowLeft")).toBe(
      VOO_REMOTE_SERVER_MODE.CLOUDFLARE,
    );
  });

  it("jumps to the ends with Home and End and ignores other keys", () => {
    expect(remoteTransportTabIndex(VOO_REMOTE_SERVER_MODE.TAILSCALE, "Home")).toBe(
      VOO_REMOTE_SERVER_MODE.LAN,
    );
    expect(remoteTransportTabIndex(VOO_REMOTE_SERVER_MODE.LAN, "End")).toBe(
      VOO_REMOTE_SERVER_MODE.CLOUDFLARE,
    );
    expect(remoteTransportTabIndex(VOO_REMOTE_SERVER_MODE.LAN, "Enter")).toBe(null);
  });

  it("starts from the first transport when the selected one is unknown", () => {
    expect(remoteTransportTabIndex("not-a-mode", "ArrowRight")).toBe(
      VOO_REMOTE_SERVER_MODE.TAILSCALE,
    );
  });

  it("keeps one tab stop on the selected transport", () => {
    for (const mode of MODES) {
      const stops = MODES.map((other) =>
        remoteTransportTabsProps(mode, other).tabIndex,
      );
      expect(stops.filter((stop) => stop === 0)).toHaveLength(1);
      expect(stops[MODES.indexOf(mode)]).toBe(0);
    }
  });

  it("moves the selection and focuses the target tab on an arrow key", () => {
    const onSelect = vi.fn();
    const focuses = MODES.map(() => vi.fn());
    const event = {
      key: "ArrowRight",
      preventDefault: vi.fn(),
      currentTarget: {
        querySelectorAll: () => focuses.map((focus) => ({ focus })),
      },
    };

    remoteTransportTabsProps(VOO_REMOTE_SERVER_MODE.LAN, VOO_REMOTE_SERVER_MODE.LAN, {
      onSelect,
    }).onKeyDown(event);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(onSelect).toHaveBeenCalledWith(VOO_REMOTE_SERVER_MODE.TAILSCALE);
    expect(focuses[1]).toHaveBeenCalled();
  });

  it("leaves other keys to the browser", () => {
    const onSelect = vi.fn();
    const event = {
      key: "Enter",
      preventDefault: vi.fn(),
      currentTarget: { querySelectorAll: () => [] },
    };

    remoteTransportTabsProps(VOO_REMOTE_SERVER_MODE.LAN, VOO_REMOTE_SERVER_MODE.LAN, {
      onSelect,
    }).onKeyDown(event);

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
