import { afterEach, expect, it, vi } from "vitest";
import DesignBotMenu from "../../src/canvas/components/agent-panel/design_bot_menu.jsx";

const hooks = vi.hoisted(() => ({ effects: [] }));
vi.mock("react", async (original) => ({
  ...(await original()),
  useRef: (current) => ({ current }),
  useEffect: (effect) => hooks.effects.push(effect),
}));
vi.mock("../../src/canvas/components/agent-panel/use_active_design_bot.js", () => ({
  useDockDesignBots: () => [[{ id: "general" }], vi.fn()],
}));

afterEach(() => {
  hooks.effects.length = 0;
});

it.each([
  ["ArrowDown", 2], ["ArrowUp", 0], ["Home", 0], ["End", 3],
])("keeps %s inside the Bot menu while moving focus from a pin", (key, next) => {
  const menu = DesignBotMenu({
    activeBotId: "general", onSelect: vi.fn(), onClose: vi.fn(), t: (key) => key,
  });
  const buttons = Array.from({ length: 4 }, () => ({ focus: vi.fn(), scrollIntoView: vi.fn() }));
  menu.ref.current = { querySelectorAll: () => buttons };
  vi.stubGlobal("document", { activeElement: buttons[1] });
  try {
    const event = { key, target: buttons[1], preventDefault: vi.fn(), stopPropagation: vi.fn() };
    menu.props.onKeyDown(event);

    expect(buttons[next].focus).toHaveBeenCalledTimes(1);
    expect(buttons[next].focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(buttons[next].scrollIntoView).toHaveBeenCalledWith({
      block: "nearest", inline: "nearest", container: "nearest",
    });
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(event.stopPropagation).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("enters the Bot menu at the last item on ArrowUp when no item has focus", () => {
  const menu = DesignBotMenu({
    activeBotId: "general", onSelect: vi.fn(), onClose: vi.fn(), t: (key) => key,
  });
  const buttons = Array.from({ length: 4 }, () => ({ focus: vi.fn() }));
  menu.ref.current = { querySelectorAll: () => buttons };
  vi.stubGlobal("document", { activeElement: menu.ref.current });
  try {
    menu.props.onKeyDown({
      key: "ArrowUp", target: menu.ref.current, preventDefault: vi.fn(), stopPropagation: vi.fn(),
    });
    expect(buttons[3].focus).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("reveals the active Bot within the scrollable menu on open", () => {
  const menu = DesignBotMenu({
    activeBotId: "copywriter", onSelect: vi.fn(), onClose: vi.fn(), t: (key) => key,
  });
  const selected = { focus: vi.fn(), scrollIntoView: vi.fn() };
  menu.ref.current = { querySelector: () => selected };
  vi.stubGlobal("document", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  try {
    const cleanup = hooks.effects.shift()();
    cleanup();
    expect(selected.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(selected.scrollIntoView).toHaveBeenCalledWith({
      block: "nearest", inline: "nearest", container: "nearest",
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("names each pin control after the Bot it toggles", () => {
  const menu = DesignBotMenu({
    activeBotId: "general", onSelect: vi.fn(), onClose: vi.fn(), t: (key) => key,
  });
  const labels = Object.fromEntries(menu.props.children[1].props.children.map((row) => {
    const pin = row.props.children[1].props.children;
    return [pin.props["data-testid"], pin.props["aria-label"]];
  }));

  expect(labels).toMatchObject({
    "design-bot-pin-general": "agent.bot.dock.manage Voo",
    "design-bot-pin-designer": "agent.bot.dock.manage Hex",
  });
});

it("returns focus to the trigger after selecting a different Bot", () => {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  const focus = vi.fn();
  const menu = DesignBotMenu({
    activeBotId: "general", onSelect, onClose,
    triggerRef: { current: { focus } }, t: (key) => key,
  });
  const designer = menu.props.children[1].props.children
    .map((row) => row.props.children[0])
    .find((option) => option.props["data-testid"] === "design-bot-option-designer");
  designer.props.onClick();

  expect(onSelect).toHaveBeenCalledWith("designer");
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(focus).toHaveBeenCalledTimes(1);
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
});

it("returns focus without scrolling the panel on Escape", () => {
  const onClose = vi.fn();
  const focus = vi.fn();
  const menu = DesignBotMenu({
    activeBotId: "general", onSelect: vi.fn(), onClose,
    triggerRef: { current: { focus } }, t: (key) => key,
  });
  const event = { key: "Escape", preventDefault: vi.fn(), stopPropagation: vi.fn() };
  menu.props.onKeyDown(event);

  expect(event.preventDefault).toHaveBeenCalledTimes(1);
  expect(event.stopPropagation).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
});

it.each([false, true])("closes the Bot menu and lets native Tab continue from the trigger (shiftKey=%s)", (shiftKey) => {
  const onClose = vi.fn();
  const focus = vi.fn();
  const menu = DesignBotMenu({
    activeBotId: "general", onSelect: vi.fn(), onClose,
    triggerRef: { current: { focus } }, t: (key) => key,
  });
  const event = { key: "Tab", shiftKey, preventDefault: vi.fn() };
  menu.props.onKeyDown(event);

  expect(onClose).toHaveBeenCalledTimes(1);
  expect(focus).toHaveBeenCalledTimes(1);
  expect(event.preventDefault).not.toHaveBeenCalled();
});

it.each([
  ["designer", "designer"],
  ["missing", "general"],
])("focuses the correct Bot option when general is pinned and %s is active", (activeBotId, expectedId) => {
  const menu = DesignBotMenu({
    activeBotId, onSelect: vi.fn(), onClose: vi.fn(), t: (key) => key,
  });
  // Keep the rendered order and checked states of both kinds of button.
  const buttons = menu.props.children[1].props.children.flatMap((row) => {
    const [option, tooltip] = row.props.children;
    return [option, tooltip.props.children].map(({ props }) => ({ ...props, focus: vi.fn() }));
  });
  menu.ref.current = {
    querySelector(selector) {
      return buttons.find((button) => [...selector.matchAll(/\[([\w-]+)="([^"]+)"\]/g)]
        .every(([, name, value]) => String(button[name]) === value));
    },
  };
  vi.stubGlobal("document", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  try {
    const cleanup = hooks.effects.shift()();
    cleanup();
    const focused = buttons.filter((button) => button.focus.mock.calls.length);
    expect(focused.map((button) => button["data-testid"])).toEqual([
      `design-bot-option-${expectedId}`,
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});
