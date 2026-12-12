/**
 * Vite config for the visual-feedback prototype.
 *
 * Reuses the real app configuration but keeps its own dependency cache (away
 * from a concurrent design-bench run) and disables HMR: the prototype drives
 * the page through Playwright and a hot reload would destroy the page context
 * between the before and after captures.
 */
import { fileURLToPath } from "node:url";
import baseConfig from "../../../vite.config.js";

export default async function visualFeedbackConfig(env) {
  const base = typeof baseConfig === "function" ? await baseConfig(env) : baseConfig;
  return {
    ...base,
    cacheDir: fileURLToPath(new URL("./.cache/vite", import.meta.url)),
    server: {
      ...(base?.server ?? {}),
      hmr: false,
      host: "127.0.0.1",
      port: Number(process.env.VOO_VF_VITE_PORT || 5399),
      strictPort: true,
    },
  };
}
