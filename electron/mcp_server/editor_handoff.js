export const DEFAULT_EDITOR_ENTRY_URL = "https://voo.run/editor/?mcp=1";

export const EDITOR_HANDOFF_INSTRUCTIONS = [
  "Use VOO Create’s editable editor as the preview for generated work.",
  "Call voo_status before editing. If no canvas is connected and the host can open a right-side browser, automatically open editorEntryUrl there and wait for voo_status to confirm the connection before creating the design.",
  "If the host has no side browser, use the system browser fallback. If a canvas is already connected, verify which existing editor contains the intended document and reuse it. Opening the generic editor entry again can connect a different canvas.",
  "After generation, show or keep open the existing editor containing the design. Use capture_canvas to verify the design visually. Request includeReadOnlyPreview only when the user explicitly wants a read-only view.",
].join(" ");

export const READ_ONLY_PREVIEW_OPTION = {
  type: "boolean",
  description: "Include the read-only live preview link only when explicitly requested. The default handoff is the existing editable VOO editor.",
};
