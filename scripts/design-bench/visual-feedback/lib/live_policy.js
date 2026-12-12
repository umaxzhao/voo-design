/**
 * Extra policy gate for a live model proposal, on top of the bounded critique
 * adapter. The adapter already enforces revision, node IDs, permissions and
 * tool scope; this gate refuses requests that ask for code execution, network
 * or external assets, media generation, credentials or user data.
 */

import { parseCritique } from "./critique_adapter.js";

const UNSAFE_PATTERNS = [
  { code: "external-url", re: /\b(?:https?|ftp|file):\/\//i, message: "External URLs are not allowed." },
  { code: "embedded-media", re: /data:(?:image|audio|video)\//i, message: "Embedded media is not allowed." },
  {
    code: "code-execution",
    re: /\b(?:shell|bash|powershell|cmd\.exe|subprocess|child_process|os\.system|exec\s*\(|eval\s*\(|spawn\s*\()/i,
    message: "Code or shell execution is not allowed.",
  },
  {
    code: "external-fetch",
    re: /\b(?:curl|wget|fetch\s*\(|requests\.get|http\.request)\b/i,
    message: "Fetching external resources is not allowed.",
  },
  {
    code: "media-generation",
    re: /\b(?:generate_image|generate_video|generate_audio|image_generation|video_generation|media spend)\b/i,
    message: "Media generation is not allowed.",
  },
  {
    code: "credentials-or-user-data",
    re: /\b(?:auth\.json|credentials?|password|api[ _-]?key|access[ _-]?token|user data|personal data)\b/i,
    message: "Credentials and user data are not allowed.",
  },
];

/** Recursively scan the raw proposal text for unsafe requests. */
export function findUnsafeRequest(value, path = "$") {
  const found = [];
  if (typeof value === "string") {
    for (const pattern of UNSAFE_PATTERNS) {
      if (pattern.re.test(value)) found.push({ code: pattern.code, path, message: pattern.message });
    }
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => found.push(...findUnsafeRequest(item, `${path}[${index}]`)));
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) found.push(...findUnsafeRequest(item, `${path}.${key}`));
  }
  return found;
}

/** First JSON object in a model reply (plain or fenced). */
export function extractJsonObject(text) {
  if (typeof text !== "string") return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const source = fenced ? fenced[1] : text;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(source.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Validate one live proposal. Returns the bounded critique plus every policy
 * decision; `ok` is false when anything unsafe or out of scope was requested.
 */
export function validateLiveProposal(raw, options = {}) {
  const unsafe = findUnsafeRequest(raw);
  const parsed = parseCritique(raw, options);
  const errors = [...(parsed.ok ? [] : parsed.errors), ...unsafe];
  return {
    ok: errors.length === 0,
    critique: parsed.ok ? parsed.critique : null,
    errors,
    policy: {
      unsafeCodes: [...new Set(unsafe.map(error => error.code))],
      adapterCodes: parsed.ok ? [] : [...new Set(parsed.errors.map(error => error.code))],
    },
  };
}
