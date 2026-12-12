/** Keep a revision request bounded even when the previous design is large. */
export const WEB_DESIGN_CONTEXT_LIMIT = 40000;

/**
 * Builds the next web-design turn. With no previous design it is the user's
 * prompt; with one, Gemini gets the current HTML and the requested change so
 * a revision still works after the input was closed and reopened.
 */
export function buildWebDesignPrompt(prompt, previousHtml = "") {
  const text = String(prompt ?? "").trim();
  const previous =
    typeof previousHtml === "string"
      ? previousHtml.trim().slice(0, WEB_DESIGN_CONTEXT_LIMIT)
      : "";
  if (!previous) return text;
  return [
    "This is the current editable design HTML. Apply the requested change and return one complete updated HTML document.",
    "<current-design>",
    previous,
    "</current-design>",
    "Requested change:",
    text,
  ].join("\n");
}
