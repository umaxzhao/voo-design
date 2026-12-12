import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COMMUNITY_STYLE_PRESETS } from "../src/canvas/editor/design_system_presets.js";
import { STRINGERS_APP_TYPES } from "../src/canvas/stringers_styles_index.js";
import { classifyCommunityStyle } from "../src/canvas/community_style_taxonomy.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const isInspiration = (style) => style.appTypes?.some((type) => STRINGERS_APP_TYPES.some((entry) => entry.slug === type));
const catalog = COMMUNITY_STYLE_PRESETS.map((style) => ({
  id: style.id,
  name: style.name,
  nameZh: style.nameZh || style.name,
  tagline: style.tagline || "",
  taglineZh: style.taglineZh || style.tagline || "",
  coverImage: style.coverImage || style.previews?.[0]?.src || "",
  colors: style.designTokens?.colors || {},
  sourceName: style.sourceName || "VOO",
  kind: classifyCommunityStyle(style),
  section: isInspiration(style) ? "inspiration" : "styles",
}));
const output = resolve(root, "website/discover/catalog.json");
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(catalog)}\n`);
console.log(`Wrote ${catalog.filter((item) => item.section === "styles").length} design styles and ${catalog.filter((item) => item.section === "inspiration").length} inspiration references to ${output}`);
