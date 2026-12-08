/**
 * Builds the publishable VOO DeepSeek Harness plugin and its format-1 market
 * index into one empty folder.
 *
 * The folder is the root of the public artifact repository: the package is
 * installed from a pinned commit of it, and `index.json` is the market document
 * users add under Plugins -> Discover -> Add index source. Every runtime file
 * is built from this checkout, so the published copy never references a local
 * path.
 *
 * Usage:
 *   node scripts/build-dsh-market.mjs /absolute/empty/folder \
 *     --commit <40-hex-sha> --source-url https://github.com/owner/repo
 */
import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CONNECTOR_PACKAGE_NAME,
  CONNECTOR_VERSION,
  DSH_ENGINE_RANGE,
  MARKET_HOMEPAGE_URL,
  MARKET_REPOSITORY_URL,
  buildPortableConnector,
} from "./build-agent-plugin.mjs";

export const MARKET_INDEX_FILE = "index.json";
export const MARKET_SOURCE_URL = "https://github.com/umaxzhao/dsh-voo";
export const MARKET_TITLE = { en: "VOO", zh: "VOO" };
export const MARKET_DESCRIPTION = {
  en: "The VOO design editor in the Harness right sidebar, its canvas MCP tools (mcp__voo__*), and a loopback OpenAI-compatible model bridge.",
  zh: "在 Harness 右侧面板运行 VOO 设计编辑器，暴露画布 MCP 工具（mcp__voo__*），并提供本机 OpenAI 兼容模型桥。",
};

const defaultRoot = fileURLToPath(new URL("../", import.meta.url));
const commitPattern = /^[0-9a-f]{40}$/;

/** Builds the market JSON document for one pinned artifact commit. */
export function createMarketIndex({
  version = CONNECTOR_VERSION,
  commit,
  sourceUrl = MARKET_SOURCE_URL,
  repositoryUrl = MARKET_REPOSITORY_URL,
  publishTimestamp = Math.floor(Date.now() / 1000),
} = {}) {
  if (!commitPattern.test(commit ?? "")) {
    throw new Error("createMarketIndex requires a lowercase 40-character commit SHA");
  }
  return {
    format: 1,
    title: MARKET_TITLE,
    description: {
      en: "VOO plugins for DeepSeek Harness.",
      zh: "VOO 的 DeepSeek Harness 插件。",
    },
    metadata: {
      categories: {
        design: { title: { en: "Design and canvas", zh: "设计与画布" } },
      },
      labels: {
        mcp: { title: { en: "MCP", zh: "MCP" } },
        editor: { title: { en: "Editor", zh: "编辑器" } },
      },
    },
    plugins: [
      {
        name: CONNECTOR_PACKAGE_NAME,
        title: MARKET_TITLE,
        description: MARKET_DESCRIPTION,
        icon: "icon.png",
        author: "VOO Design",
        homepage: MARKET_HOMEPAGE_URL,
        repository: { url: repositoryUrl, directory: "plugins/voo" },
        metadata: { category: "design", labels: ["mcp", "editor"] },
        versions: [
          {
            version,
            publishTimestamp,
            source: { type: "git", url: sourceUrl, commit },
            engines: { dsh: DSH_ENGINE_RANGE },
          },
        ],
      },
    ],
  };
}

/** Builds the bundle and writes `index.json` beside it. */
export async function buildDshMarket({
  root = defaultRoot,
  destination,
  commit,
  version = CONNECTOR_VERSION,
  sourceUrl = MARKET_SOURCE_URL,
  repositoryUrl = MARKET_REPOSITORY_URL,
  publishTimestamp,
} = {}) {
  if (!destination || !path.isAbsolute(destination)) {
    throw new Error("Usage: node scripts/build-dsh-market.mjs /absolute/empty/folder --commit <sha>");
  }
  const index = createMarketIndex({ version, commit, sourceUrl, repositoryUrl, publishTimestamp });
  const outputDirectory = path.resolve(destination);
  // buildPortableConnector creates the folder and refuses an existing one: a
  // published folder is never replaced in place.
  await buildPortableConnector({ root, destination: outputDirectory, market: true });
  await writeFile(path.join(outputDirectory, MARKET_INDEX_FILE), `${JSON.stringify(index, null, 2)}\n`);
  return {
    destination: outputDirectory,
    index,
    indexPath: path.join(outputDirectory, MARKET_INDEX_FILE),
  };
}

function parseArguments(argv) {
  const options = { destination: undefined, commit: undefined, version: undefined, sourceUrl: undefined };
  const rest = [];
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--commit") options.commit = argv[++index];
    else if (value === "--version") options.version = argv[++index];
    else if (value === "--source-url") options.sourceUrl = argv[++index];
    else rest.push(value);
  }
  options.destination = rest[0];
  return options;
}

const entrypoint = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (entrypoint === fileURLToPath(import.meta.url)) {
  try {
    const options = parseArguments(process.argv.slice(2));
    const commit = options.commit ?? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const result = await buildDshMarket({ ...options, commit });
    process.stdout.write(`Built DSH market bundle: ${result.destination}\n`);
    process.stdout.write(`Index: ${result.indexPath}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
