/**
 * Vite config for the design benchmark.
 *
 * A measured agent run must not be interrupted by hot updates: a HMR full
 * reload destroys the page's execution context mid-turn and the benchmark
 * loses the whole run. The benchmark therefore serves the app without HMR,
 * while still reusing the app's real Vite configuration.
 */
import { fileURLToPath } from "node:url";
import baseConfig from "../../vite.config.js";

export default async function benchConfig(env) {
  const base = typeof baseConfig === "function" ? await baseConfig(env) : baseConfig;
  return {
    ...base,
    // Keep the benchmark's optimized deps out of node_modules/.vite: a second
    // Vite server (the app dev server) re-optimizes that shared cache and the
    // bench page then reloads forever on 504 Outdated Optimize Dep.
    cacheDir: fileURLToPath(new URL("../../.cache/vite-bench", import.meta.url)),
    server: {
      ...(base?.server ?? {}),
      hmr: false,
    },
  };
}
