import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import EditorLayerName from "../../../src/canvas/components/editor_layer_name.jsx";
import EditorContextualAiInput from "../../../src/canvas/components/editor_contextual_ai_input.jsx";
import EditorFindReplace from "../../../src/canvas/components/editor_find_replace.jsx";
import { HexField } from "../../../src/canvas/components/editor_properties/paint_hex_field.jsx";
import FrameSizeSection from "../../../src/canvas/components/editor_properties/frame_size_section.jsx";

const doc = {
  width: 200,
  height: 100,
  nodes: [{
    id: "text-1",
    kind: "text",
    x: 0,
    y: 0,
    width: 200,
    height: 20,
    text: "hello world",
    fontSize: 16,
    fontFamily: "sans-serif",
  }],
};

function Harness() {
  const [renamingId, setRenamingId] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const cancelRenameRef = useRef(false);
  const renameModel = {
    renamingId,
    t: (key) => key,
    labels: {},
    cancelRenameRef,
    commitRename: (index, name) => {
      window.__renameCommits = [...(window.__renameCommits ?? []), {
        index,
        name,
        cancelled: cancelRenameRef.current,
      }];
      setRenamingId(null);
    },
    pickRow() {},
    maskEdit: null,
    onEndMaskEdit() {},
    onOpenCanvasInstance() {},
    setRenamingId,
  };
  return (
    <div>
      <section data-testid="rename">
        <EditorLayerName
          model={renameModel}
          row={{ node: { id: "node-1", name: "Layer", kind: "rect", visible: true }, index: 0 }}
        />
      </section>
      <section data-testid="composer">
        <EditorContextualAiInput
          embedded
          onDispatch={(prompt) => {
            window.__composerDispatches = [...(window.__composerDispatches ?? []), prompt];
          }}
          onClose={() => {
            window.__composerClosed = (window.__composerClosed ?? 0) + 1;
          }}
        />
      </section>
      <section data-testid="search">
        <button type="button" data-testid="open-search" onClick={() => setSearchOpen(true)}>
          open search
        </button>
        <EditorFindReplace
          open={searchOpen}
          doc={doc}
          onClose={() => {
            window.__searchClosed = (window.__searchClosed ?? 0) + 1;
          }}
          onFocusMatch={() => {
            window.__searchFocus = (window.__searchFocus ?? 0) + 1;
          }}
        />
      </section>
      <section data-testid="frame-size">
        <FrameSizeSection
          x={10}
          y={20}
          width={100}
          height={50}
          onSetPosition={(x, y) => {
            window.__framePositions = [...(window.__framePositions ?? []), { x, y }];
          }}
          onSetSize={(width, height) => {
            window.__frameSizes = [...(window.__frameSizes ?? []), { width, height }];
          }}
        />
      </section>
      <section data-testid="hex">
        <HexField
          value="#112233"
          ariaLabel="Hex value"
          onCommit={(value) => {
            window.__hexCommits = [...(window.__hexCommits ?? []), value];
          }}
        />
      </section>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<Harness />);
