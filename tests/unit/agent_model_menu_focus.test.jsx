import { expect, it, vi } from "vitest";
import AgentModelMenu from "../../src/canvas/components/agent-panel/agent_model_menu.jsx";

vi.mock("react", async (original) => ({
  ...(await original()),
  useRef: (current) => ({ current }),
  useState: (initial) => [initial, vi.fn()],
  useEffect: vi.fn(),
  useLayoutEffect: vi.fn(),
}));
vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key }),
}));

it("closes the model menu on Escape and restores trigger focus without scrolling", () => {
  const onClose = vi.fn();
  const focus = vi.fn();
  const onSelect = vi.fn();
  const menu = AgentModelMenu({
    groups: [], onClose, onSelect,
    triggerRef: { current: { focus } }, composerRef: { current: null },
  });
  const event = { key: "Escape", preventDefault: vi.fn(), stopPropagation: vi.fn() };
  menu.props.onKeyDown(event);

  expect(event.preventDefault).toHaveBeenCalledTimes(1);
  expect(event.stopPropagation).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(onSelect).not.toHaveBeenCalled();
});

it.each([false, true])("closes the model menu and lets Tab continue from the trigger (shiftKey=%s)", (shiftKey) => {
  const onClose = vi.fn();
  const focus = vi.fn();
  const onSelect = vi.fn();
  const menu = AgentModelMenu({
    groups: [], onClose, onSelect,
    triggerRef: { current: { focus } }, composerRef: { current: null },
  });
  const event = { key: "Tab", shiftKey, preventDefault: vi.fn() };
  menu.props.onKeyDown(event);

  expect(onClose).toHaveBeenCalledTimes(1);
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(event.preventDefault).not.toHaveBeenCalled();
  expect(onSelect).not.toHaveBeenCalled();
});
