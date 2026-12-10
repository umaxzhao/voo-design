import { describe, expect, it } from "vitest";
import {
  installFailureNotice,
  manualPlacementPath,
} from "../../src/canvas/components/settings_local_engine.jsx";
import { hasLocalModelInstallPlan } from "../../src/shared/local_model_states.js";

const DICTIONARY = {
  "localEngine.panel.manualPlacementNoticeRepo":
    "{model} is not available for automatic download yet. Get it from {repo} and place the files in {path}, then refresh.",
  "localEngine.panel.manualPlacementNotice":
    "{model} is not available for automatic download yet. Place its weights in {path}, then refresh.",
  "localEngine.panel.installFailedReason": "Model download failed: {reason}.",
};

const t = (key, params = {}) =>
  Object.entries(params).reduce(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    DICTIONARY[key] ?? key,
  );

const paintSmall = {
  id: "paint-small",
  name: "Hunyuan3D Paint Small RGB",
  repo: "zimengxiong/hunyuan3d-mlx-paint-small",
  subdir: "hunyuan3d-mlx/paint-small",
};

describe("local model manual placement", () => {
  it("distinguishes entries with a concrete download plan", () => {
    expect(hasLocalModelInstallPlan(paintSmall)).toBe(false);
    expect(hasLocalModelInstallPlan({ sourceUrl: "https://huggingface.co/x/y" })).toBe(true);
    expect(hasLocalModelInstallPlan({ repo: "x/y", files: ["model.safetensors"] })).toBe(true);
  });

  it("builds an actionable notice naming the repo and the manual path", () => {
    const notice = installFailureNotice(
      paintSmall,
      { error: "source_url_not_configured" },
      t,
      "/Users/me/VOO/Models",
    );
    expect(notice).toContain("Hunyuan3D Paint Small RGB");
    expect(notice).toContain("zimengxiong/hunyuan3d-mlx-paint-small");
    expect(notice).toContain("/Users/me/VOO/Models/hunyuan3d-mlx/paint-small");
  });

  it("prefers the engine-reported path and falls back for other failures", () => {
    expect(
      manualPlacementPath({ ...paintSmall, path: "/custom/models/paint-small" }, "/ignored"),
    ).toBe("/custom/models/paint-small");
    expect(manualPlacementPath({ id: "shape-small" }, "/models")).toBe("/models/shape-small");
    expect(installFailureNotice(paintSmall, { error: "checksum_mismatch" }, t)).toBe(
      "Model download failed: checksum_mismatch.",
    );
  });
});
