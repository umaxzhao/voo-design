import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import EditorTextOverlay from "../../../src/canvas/components/editor_text_overlay.jsx";

const node = {
  id: "ime-text",
  name: "IME",
  x: 20,
  y: 30,
  width: 220,
  height: 24,
  fontSize: 16,
  text: "占位",
  fontFamily: "sans-serif",
  fill: "#111111",
};

function Harness() {
  const [committed, setCommitted] = useState([]);
  const [updates, setUpdates] = useState([]);
  return (
    <>
      <EditorTextOverlay
        node={node}
        viewport={{ zoom: 1, panX: 0, panY: 0 }}
        onCommit={(value) => {
          setCommitted((previous) => [...previous, value]);
          window.__imeCommits = [...(window.__imeCommits ?? []), value];
        }}
        onUpdate={(value) => {
          setUpdates((previous) => [...previous, value]);
          window.__imeUpdates = [...(window.__imeUpdates ?? []), value];
        }}
      />
      <output id="state">{JSON.stringify({ committed, updates })}</output>
    </>
  );
}

createRoot(document.getElementById("root")).render(<Harness />);
