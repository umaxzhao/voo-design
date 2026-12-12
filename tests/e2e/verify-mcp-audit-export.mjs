#!/usr/bin/env node
/**
 * Verifies a sanitized MCP audit export from VOO Settings.
 *
 * Usage: node tests/e2e/verify-mcp-audit-export.mjs <voo-mcp-audit.json>
 *
 * Fails when the file has unexpected fields, a token-like value, or anything
 * that could carry arguments, prompts or document text.
 */

import fs from "node:fs";

const TOP_KEYS = ["auditLimit", "entries", "exportedAt", "retentionDays", "version"];
const ENTRY_KEYS = ["at", "durationMs", "errorCode", "ok", "scope", "tool"];
const FORBIDDEN_KEY = /^(token|arguments|args|prompt|html|content|text|dataurl|secret|password|cookie|authorization)$/i;
const TOOL_NAME = /^[a-zA-Z0-9_.:-]{1,80}$/;
const ERROR_CODE = /^[a-zA-Z0-9_.-]{1,40}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const TOKEN_LIKE = /[a-f0-9]{48,}/i;

const failures = [];
const fail = (message) => failures.push(message);
const file = process.argv[2];
if (!file) {
  console.error("Usage: node tests/e2e/verify-mcp-audit-export.mjs <voo-mcp-audit.json>");
  process.exit(2);
}

let raw;
let data;
try {
  raw = fs.readFileSync(file, "utf8");
  data = JSON.parse(raw);
} catch (error) {
  console.error(`Cannot read ${file}: ${error.message}`);
  process.exit(2);
}

if (!data || typeof data !== "object" || Array.isArray(data)) {
  console.error("Audit export must be a JSON object");
  process.exit(1);
}
const topKeys = Object.keys(data).sort();
if (topKeys.join(",") !== TOP_KEYS.join(",")) fail(`Unexpected top-level fields: ${topKeys.join(",")}`);
if (data.version !== 1) fail(`Expected version 1, got ${data.version}`);
if (data.auditLimit !== 50) fail(`Expected auditLimit 50, got ${data.auditLimit}`);
if (data.retentionDays !== 7) fail(`Expected retentionDays 7, got ${data.retentionDays}`);
if (typeof data.exportedAt !== "string" || !ISO_DATE.test(data.exportedAt)) fail(`Invalid exportedAt: ${data.exportedAt}`);
if (!Array.isArray(data.entries)) {
  fail("entries must be an array");
} else {
  if (data.entries.length > data.auditLimit) fail(`entries exceed the ${data.auditLimit} limit`);
  data.entries.forEach((entry, index) => {
    const where = `entries[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      fail(`${where} is not an object`);
      return;
    }
    const keys = Object.keys(entry).sort();
    if (keys.join(",") !== ENTRY_KEYS.join(",")) fail(`${where} has unexpected fields: ${keys.join(",")}`);
    if (typeof entry.at !== "string" || !ISO_DATE.test(entry.at)) fail(`${where}.at is not an ISO timestamp`);
    if (typeof entry.tool !== "string" || !TOOL_NAME.test(entry.tool)) fail(`${where}.tool is not a plain tool name`);
    if (!["read", "write"].includes(entry.scope)) fail(`${where}.scope is invalid`);
    if (typeof entry.ok !== "boolean") fail(`${where}.ok is not a boolean`);
    if (!Number.isInteger(entry.durationMs) || entry.durationMs < 0) fail(`${where}.durationMs is invalid`);
    if (entry.errorCode !== null && (typeof entry.errorCode !== "string" || !ERROR_CODE.test(entry.errorCode))) {
      fail(`${where}.errorCode is invalid`);
    }
  });
}

const visit = (value, path) => {
  if (Array.isArray(value)) return value.forEach((item, index) => visit(item, `${path}[${index}]`));
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (FORBIDDEN_KEY.test(key)) fail(`Forbidden field at ${path}.${key}`);
    visit(child, `${path}.${key}`);
  }
};
visit(data, "$");

if (TOKEN_LIKE.test(raw)) fail("Token-like value found in the export");

if (failures.length) {
  console.error(`MCP audit export rejected (${failures.length} problem(s)):`);
  for (const message of failures) console.error(`- ${message}`);
  process.exit(1);
}
console.log(`MCP audit export verified: ${data.entries.length} entries, fields ${ENTRY_KEYS.join(",")}`);
