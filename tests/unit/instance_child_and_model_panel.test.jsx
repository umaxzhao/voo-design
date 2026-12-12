import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import EditorInstanceChildRows from "../../src/canvas/components/editor_instance_child_rows.jsx";
import EditorInstanceOverrides from "../../src/canvas/components/editor_instance_overrides.jsx";
import MediaSection from "../../src/canvas/components/editor_properties/media_section.jsx";
import CanvasInstanceContent from "../../src/canvas/components/editor_canvas_instance_content.jsx";
import { editorPageInteractions } from "../../src/canvas/components/editor_page_interactions.js";

vi.mock("../../src/canvas/use_i18n.js", () => ({ useI18n: () => ({ t: key => key }) }));
const sourceDoc = { nodes: [
  { id: "a", kind: "text", name: "A", text: "first", fill: "#000000" },
  { id: "b", kind: "text", name: "B", text: "second", fill: "#000000" },
] };
const t = key => key;

it("double-clicks through a scaled instance without navigating to the master", () => {
  const hit = { id: "i", kind: "canvasInstance", sourceCanvasId: "s", x: 100, y: 50, width: 100, height: 100 };
  const child = { id: "leaf", kind: "rect", x: 10, y: 10, width: 20, height: 20, fill: "#ff0000" };
  const select = vi.fn(), open = vi.fn();
  const actions = editorPageInteractions({ mixedLayers: true,
    engine: { toDocPoint: () => ({ x: 110, y: 85 }), nodeAtPoint: () => hit },
    resolveCanvas: () => ({ width: 200, height: 100, nodes: [child] }),
    onOpenCanvasSource: open, onSelectInstanceChild: select });
  actions.openInstanceAtPoint({ preventDefault() {}, stopPropagation() {} });
  expect(select).toHaveBeenCalledWith(expect.objectContaining({ instanceId: "i", nodeId: "leaf" }));
  expect(open).not.toHaveBeenCalled();
});

it("shows a purple outline for each selected child", () => {
  const html = renderToStaticMarkup(<CanvasInstanceContent sourceDoc={{...sourceDoc, width:200,height:80}}
    selectedNodeIds={["a","b"]} width={100} height={40} resolveCanvas={vi.fn()} visited={new Set()} depth={0} />);
  expect(html.match(/#E5B2FF/g)).toHaveLength(2);
});

it("keeps both active and inactive children purple", () => {
  const html = renderToStaticMarkup(<EditorInstanceChildRows instanceNode={{ id: "i", sourceCanvasId: "s" }}
    selectedInstanceChild={{ instanceId: "i", sourceCanvasId: "s", nodeId: "a" }}
    sourceDoc={sourceDoc} query="" depth={1} labels={{}} />);
  expect(html.match(/text-\[#e5b2ff\]/gi)).toHaveLength(2);
});

it("limits child editing to the selected layer", () => {
  const html = renderToStaticMarkup(<EditorInstanceOverrides sourceDoc={sourceDoc} nodeIds={["a"]}
    instance={{}} t={t} onPatch={vi.fn()} onPreview={vi.fn()} onCommit={vi.fn()} />);
  expect(html).toContain('value="first"');
  expect(html).not.toContain('value="second"');
});

it("gives rotation values a half-row and keeps camera controls grouped", () => {
  const html = renderToStaticMarkup(<MediaSection object={{kind:"model3d", model:{rotation:{y:-31}}}}
    edit={vi.fn()} editAndCommit={vi.fn()} commitNow={vi.fn()} t={t} />);
  expect(html).toContain('value="-31"');
  expect(html).not.toContain("grid-cols-3");
  expect(html).toContain("editor.three.camera");
  expect(html).toContain("editor.three.material");
});
