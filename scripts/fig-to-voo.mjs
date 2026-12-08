// Convert a native Figma .fig file into a .voo project by reusing the
// canvas FIG importer, so the Rust editor can open the result.
import { readFile, writeFile } from "node:fs/promises";
import { figBytesToVooFileStreaming } from "../src/canvas/figma/figma-streaming-import.js";
import { encodeVooBinary } from "../src/canvas/store/voo_binary.js";

const [input, output] = process.argv.slice(2);
if (!input || !output) {
  console.error("usage: node scripts/fig-to-voo.mjs <input.fig> <output.voo>");
  process.exit(1);
}
const bytes = new Uint8Array(await readFile(input));
const { vooFile, layerCount, warnings, fonts } = await figBytesToVooFileStreaming(bytes);
const encoded = encodeVooBinary(vooFile);
await writeFile(output, encoded);
console.log(`wrote ${output}: ${layerCount} layers, ${encoded.length} bytes`);
for (const warning of warnings) {
  console.warn(`warning: ${warning.message} (${warning.count})`);
}
if (fonts?.length) console.warn(`fonts used: ${JSON.stringify(fonts)}`);
