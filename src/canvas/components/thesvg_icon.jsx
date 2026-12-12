import PropTypes from "prop-types";
import { useEffect, useState } from "react";
import { assetUrl } from "../asset_url.js";

export const THESVG_BASE_URL = "https://thesvg.org/icons";

/** Local high-fidelity brand assets (preferred over monochrome remote icons). */
export const LOCAL_BRAND_ICON_MAP = Object.freeze({
  gemini: "brand-icons/gemini.svg",
  "google-gemini": "brand-icons/gemini.svg",
  "gemini-cli": "brand-icons/gemini.svg",
  opencode: "brand-icons/opencode.svg",
  "opencode-cli": "brand-icons/opencode.svg",
});

/**
 * Verified thesvg.org slugs + dark-UI variants.
 * Monochrome black logos use `dark` so they stay legible on VOO's dark canvas.
 */
export const THESVG_BRAND_MAP = Object.freeze({
  // AI Models & Providers
  openai: { slug: "openai", variant: "dark" },
  chatgpt: { slug: "openai", variant: "dark" },
  cli: { slug: "openai", variant: "dark" },
  codex: { slug: "openai", variant: "dark" },
  claude: { slug: "claude", variant: "default" },
  "claude-cli": { slug: "claude", variant: "default" },
  "claude-code": { slug: "claude", variant: "default" },
  anthropic: { slug: "anthropic", variant: "dark" },
  gemini: { slug: "google-gemini", variant: "default" },
  "google-gemini": { slug: "google-gemini", variant: "default" },
  antigravity: { slug: "google-antigravity", variant: "default" },
  "antigravity-cli": { slug: "google-antigravity", variant: "default" },
  "google-antigravity": { slug: "google-antigravity", variant: "default" },
  cursor: { slug: "cursor", variant: "dark" },
  windsurf: { slug: "windsurf", variant: "dark" },
  ollama: { slug: "ollama", variant: "dark" },
  "ollama-cli": { slug: "ollama", variant: "dark" },
  deepseek: { slug: "deepseek", variant: "default" },
  "deepseek-harness": { slug: "deepseek", variant: "default" },
  "deepseek-harness-models": { slug: "deepseek", variant: "default" },
  "deepseek-cli": { slug: "deepseek", variant: "default" },
  qwen: { slug: "qwen", variant: "default" },
  dashscope: { slug: "qwen", variant: "default" },
  alibabacloud: { slug: "alibaba-cloud", variant: "default" },
  "alibaba-cloud": { slug: "alibaba-cloud", variant: "default" },
  openrouter: { slug: "openrouter", variant: "dark" },
  minimax: { slug: "minimax", variant: "default" },
  moonshot: { slug: "moonshot", variant: "default" },
  kimi: { slug: "moonshot", variant: "default" },
  zhipu: { slug: "zhipu", variant: "default" },

  // MCP Connectors & Design Tools
  figma: { slug: "figma", variant: "default" },
  blender: { slug: "blender", variant: "default" },
  playwright: { slug: "playwright", variant: "default" },
  chrome: { slug: "chrome", variant: "default" },
  github: { slug: "github", variant: "dark" },
  supabase: { slug: "supabase", variant: "default" },
  notion: { slug: "notion", variant: "default" },
  linear: { slug: "linear", variant: "default" },
  slack: { slug: "slack", variant: "default" },
  stripe: { slug: "stripe", variant: "default" },
  mongodb: { slug: "mongodb", variant: "default" },
  redis: { slug: "redis", variant: "default" },
  docker: { slug: "docker", variant: "default" },
  kubernetes: { slug: "kubernetes", variant: "default" },
  aws: { slug: "aws", variant: "default" },
  "google-cloud": { slug: "google-cloud", variant: "default" },
  google: { slug: "google", variant: "default" },

  // Design Skills & Ecosystems
  vercel: { slug: "vercel", variant: "dark" },
  shadcn: { slug: "shadcn-ui", variant: "dark" },
  "shadcn-ui": { slug: "shadcn-ui", variant: "dark" },
  apple: { slug: "apple", variant: "dark" },
  framer: { slug: "framer", variant: "dark" },
  lottiefiles: { slug: "lottiefiles", variant: "default" },
  motion: { slug: "framer", variant: "dark" },
  react: { slug: "react", variant: "default" },
  tailwindcss: { slug: "tailwindcss", variant: "default" },
  tailwind: { slug: "tailwindcss", variant: "default" },
});

const THESVG_SUBSTRING_ENTRIES = Object.entries(THESVG_BRAND_MAP)
  .filter(([token]) => token.length >= 4)
  .sort((a, b) => b[0].length - a[0].length);

/** Build the canonical thesvg.org SVG URL for a known brand/tool key. */
export function resolveTheSvgUrl(key) {
  if (!key) return null;
  const normalized = String(key).trim().toLowerCase();
  const localAsset = LOCAL_BRAND_ICON_MAP[normalized];
  if (localAsset) {
    return assetUrl(localAsset);
  }
  const direct = THESVG_BRAND_MAP[normalized];
  if (direct) {
    return `${THESVG_BASE_URL}/${direct.slug}/${direct.variant}.svg`;
  }
  // Substring match (longest token first) for custom MCP IDs or skill names.
  for (const [token, entry] of THESVG_SUBSTRING_ENTRIES) {
    if (normalized.includes(token)) {
      return `${THESVG_BASE_URL}/${entry.slug}/${entry.variant}.svg`;
    }
  }
  return null;
}

/**
 * Renders a crisp brand SVG from thesvg.org with graceful fallback if offline
 * or if the icon is unavailable.
 */
export function TheSvgIcon({
  brand,
  size = 16,
  className = "",
  fallback = null,
}) {
  const url = resolveTheSvgUrl(brand);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!url || failed) {
    return fallback;
  }

  return (
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`shrink-0 object-contain ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

TheSvgIcon.propTypes = {
  brand: PropTypes.string,
  size: PropTypes.number,
  className: PropTypes.string,
  fallback: PropTypes.node,
};
