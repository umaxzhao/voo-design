import { expect, it, vi } from "vitest";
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
