import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import EditorToolbar from "../../src/canvas/components/editor_toolbar.jsx";
import { TOOL } from "../../src/canvas/editor/editor_constants.js";

vi.mock("../../src/canvas/use_i18n.js", () => ({
  useI18n: () => ({ t: (key) => key, locale: "en", toggleLocale: () => {} }),
}));

function findElement(element, predicate) {
  if (!element || typeof element !== "object") return null;
  if (predicate(element)) return element;
  const children = element.props?.children;
  for (const child of Array.isArray(children) ? children : [children]) {
    const found = findElement(child, predicate);
    if (found) return found;
  }
  return null;
}

describe("Frame tool", () => {
  it("exists and renders between Select and Brush", () => {
    expect(TOOL.FRAME).toBe("frame");
    const markup = renderToStaticMarkup(
      React.createElement(EditorToolbar, {
        tool: TOOL.SELECT,
        onTool: () => {},
      }),
    );
    const selectIndex = markup.indexOf('aria-label="editor.tool.select"');
    const frameIndex = markup.indexOf('aria-label="editor.tool.frame"');
    // Crop lives in the Select family menu, not as a separate toolbar button.
    // The Frame button must stay before that menu's trigger in the toolbar.
    const selectMenuIndex = markup.indexOf('aria-haspopup="menu"');
    const brushIndex = markup.indexOf('aria-label="editor.tool.brush"');
    expect(selectIndex).toBeLessThan(frameIndex);
    expect(selectMenuIndex).toBeLessThan(frameIndex);
    expect(frameIndex).toBeLessThan(brushIndex);
  });

  it("passes TOOL.FRAME to onTool when clicked and exposes Section in its dropdown", () => {
    const onTool = vi.fn();
    const tree = EditorToolbar({ tool: TOOL.SELECT, onTool });
    const frameMenu = findElement(
      tree,
      (element) => typeof element.type === "function" && element.type.name === "EditorFrameMenu",
    );
    expect(frameMenu).toBeTruthy();
    const menuTree = frameMenu.type(frameMenu.props);
    const frameButton = findElement(
      menuTree,
      (element) =>
        element.type === "button" &&
        element.props["aria-label"] === "editor.tool.frame",
    );
    expect(frameButton).toBeTruthy();
    frameButton.props.onClick();
    expect(onTool).toHaveBeenCalledWith(TOOL.FRAME);
    expect(menuTree.props.items.map((item) => item.key)).toEqual([TOOL.FRAME, TOOL.SECTION]);
  });
});
