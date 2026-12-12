/** Small evidence helpers: hashing, redaction checks and file output. */

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

export function imageRecord(image, buffer) {
  return {
    width: image.width,
    height: image.height,
    bytes: buffer.length,
    sha256: sha256(buffer),
  };
}

const isPlainObject = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Any embedded image bytes anywhere in a payload that is meant to be text-only. */
export function findImageDisclosure(value, path = "$") {
  const found = [];
  if (typeof value === "string") {
    if (/data:image\//i.test(value) || /^[A-Za-z0-9+/=]{400,}$/.test(value)) found.push(path);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => found.push(...findImageDisclosure(item, `${path}[${index}]`)));
  } else if (isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) found.push(...findImageDisclosure(item, `${path}.${key}`));
  }
  return found;
}

export function redact(value) {
  if (typeof value === "string") return value.replace(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/gi, "[image-bytes-redacted]");
  if (Array.isArray(value)) return value.map(redact);
  if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redact(item)]));
  return value;
}

export function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function writeJson(dir, name, value) {
  ensureDir(dir);
  const file = join(dir, name);
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
}

export function writeText(dir, name, value) {
  ensureDir(dir);
  const file = join(dir, name);
  writeFileSync(file, value);
  return file;
}

export function writeBinary(dir, name, buffer) {
  ensureDir(dir);
  const file = join(dir, name);
  writeFileSync(file, buffer);
  return file;
}

/** Markdown table from rows of primitives; null/undefined become an em dash. */
export function markdownTable(headers, rows) {
  const cell = value => {
    if (value === null || value === undefined || value === "") return "—";
    const text = Array.isArray(value) ? value.join(", ") : String(value);
    return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
  };
  return [
    `| ${headers.map(cell).join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map(row => `| ${row.map(cell).join(" | ")} |`),
  ].join("\n");
}
