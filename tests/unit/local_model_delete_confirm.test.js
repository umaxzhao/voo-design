import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import LocalModelDeleteConfirm from "../../src/canvas/components/local_model_delete_confirm.jsx";

const t = (key, vars) =>
  key === "localEngine.panel.deleteConfirmTitle"
    ? `Delete ${vars.name}?`
    : key === "localEngine.panel.deleteConfirmBody"
      ? `This frees about ${vars.size} on disk. You can download it again later.`
      : key;

describe("delete confirmation", () => {
  it("names the model, the freed space and both choices", () => {
    const html = renderToStaticMarkup(
      React.createElement(LocalModelDeleteConfirm, {
        modelName: "Qwen 4 35B A3B",
        sizeBytes: 2.5 * 1024 ** 3,
        onConfirm: () => {},
        onKeep: () => {},
        t,
      }),
    );
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain("Delete Qwen 4 35B A3B?");
    expect(html).toContain("This frees about 2.50 GB on disk");
    expect(html).toContain("Keep");
    expect(html.match(/<button/g)).toHaveLength(2);
  });

  it("always shows a size, even when the model size is unknown", () => {
    const html = renderToStaticMarkup(
      React.createElement(LocalModelDeleteConfirm, {
        modelName: "Mystery",
        onConfirm: () => {},
        onKeep: () => {},
        t,
      }),
    );
    expect(html).toContain("frees about 0 B");
  });
});

describe("delete confirmation while a download runs", () => {
  it("disables the delete action and explains why", () => {
    const html = renderToStaticMarkup(
      React.createElement(LocalModelDeleteConfirm, {
        modelName: "Qwen 4 35B A3B",
        sizeBytes: 1024,
        disabledReason: "Pause or cancel the download before deleting this model.",
        onConfirm: () => {},
        onKeep: () => {},
        t,
      }),
    );
    expect(html).toContain("Pause or cancel the download before deleting this model.");
    expect(html).toContain('disabled=""');
    expect(html).toContain('role="note"');
  });
});
