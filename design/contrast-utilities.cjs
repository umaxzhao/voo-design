const T = require("./tokens.cjs");

// Capture state variants separately: a hover background cannot excuse text
// that is invisible before hover. Alpha must be measured after compositing.
const COLOR_UTILITY =
  /^(.*?)(text|stroke|fill|placeholder|placeholder:text)-\[(#[0-9a-f]{3,8})\](?:\/(\d{1,3}))?$/i;
// Surfaces are not only opaque hexes and neutral steps: the sanctioned raised
// and hover grounds are alpha washes (`bg-white/[0.08]`, `bg-white/10`). A wash
// is lighter than the panel, so ignoring it measured text against a darker
// ground than it actually sits on and let sub-3:1 pairs pass.
// Tailwind's surface.canvas is the stage colour; every other role shares its
// name with tokens.SURFACE.
const SURFACE_ROLE = { canvas: "stage" };
const BACKGROUND_UTILITY =
  /^(.*?)bg-(?:\[(#[0-9a-f]{3,8})\]|neutral-(\d{2,3})|(white|black)|surface-(canvas|card|panel|raised|hover))(?:\/(\d{1,3}|\[0?\.\d+\]))?$/i;
// Named neutral text tones are measured too: the step floor (neutral-500 for
// text, neutral-400 for placeholders) is derived from the panel, so the same
// tone can fall under the floor on a lighter wash. Steps the static rules
// already reject are skipped to avoid reporting one class twice.
const NAMED_TEXT_UTILITY =
  /^(.*?)(placeholder:text-|placeholder-|text-)neutral-(\d{2,3})(?:\/(\d{1,3}))?$/i;

function composite(hex, suffix, background) {
  const rgb = T.hexToRgb(hex);
  const ground = T.hexToRgb(background);
  if (!rgb || !ground) return null;
  const inlineAlpha =
    hex.length === 5
      ? Number.parseInt(hex[4] + hex[4], 16) / 255
      : hex.length === 9
        ? Number.parseInt(hex.slice(7), 16) / 255
        : 1;
  const alpha =
    inlineAlpha *
    (suffix === undefined ? 1 : Math.min(100, Number(suffix)) / 100);
  return (
    "#" +
    rgb
      .map((channel, i) =>
        Math.round(channel * alpha + ground[i] * (1 - alpha)),
      )
      .map((channel) => channel.toString(16).padStart(2, "0"))
      .join("")
  );
}

function backgroundFor(tokens, variant) {
  let base = T.SURFACE.panel;
  let state = null;
  for (const token of tokens) {
    const match = BACKGROUND_UTILITY.exec(token);
    if (!match) continue;
    const [, prefix, hex, step, plain, surface, opacity] = match;
    const color =
      hex ||
      (step
        ? T.NEUTRAL_SCALE[step]
        : plain === "white"
          ? "#ffffff"
          : plain === "black"
            ? "#000000"
            : surface
              ? T.SURFACE[SURFACE_ROLE[surface] ?? surface]
              : null);
    if (!color) continue;
    // `bg-white/[0.08]` spells the same opacity as `bg-white/8` in Tailwind's
    // bracket syntax; composite() wants a percentage.
    const alpha =
      opacity === undefined
        ? undefined
        : opacity.startsWith("[")
          ? String(Math.round(Number.parseFloat(opacity.slice(1, -1)) * 100))
          : opacity;
    if (!prefix) base = composite(color, alpha, T.SURFACE.panel) || base;
    else if (prefix === variant) state = { color, alpha };
  }
  // A variant background overrides the resting one on the same element
  // (`disabled:bg-white/[0.08]` replaces `bg-white`, it is not painted on top
  // of it), so the state wash is composited over the surface behind the
  // element, not over the colour it replaces.
  return state
    ? composite(state.color, state.alpha, T.SURFACE.panel) || base
    : base;
}

function suggestNeutral(hex, background, floor) {
  const luminance = T.relativeLuminance(T.hexToRgb(hex));
  const maxStep =
    floor === 4.5 ? T.NEUTRAL_PLACEHOLDER_FLOOR : T.NEUTRAL_TEXT_FLOOR;
  let best = null;
  let delta = Infinity;
  for (const [step, candidate] of Object.entries(T.NEUTRAL_SCALE)) {
    // Advice must also clear the existing named-tone rule after replacement.
    if (Number(step) > maxStep) continue;
    if (T.contrastRatio(candidate, background) < floor) continue;
    const distance = Math.abs(
      T.relativeLuminance(T.hexToRgb(candidate)) - luminance,
    );
    if (distance < delta) {
      best = `neutral-${step}`;
      delta = distance;
    }
  }
  return (
    best ??
    (T.contrastRatio("#000000", background) >= floor ? "black" : "white")
  );
}

function namedToneViolation(token, tokens) {
  const match = NAMED_TEXT_UTILITY.exec(token);
  if (!match) return null;
  const [, variant, property, stepText, alpha] = match;
  const step = Number(stepText);
  const color = T.NEUTRAL_SCALE[step];
  if (!color) return null;
  const placeholder = property.startsWith("placeholder");
  // The static tone rules already reject every step darker than these floors
  // (neutral-600 text, neutral-500 placeholders); measuring them again here
  // would double each finding.
  if (
    placeholder
      ? step > T.NEUTRAL_PLACEHOLDER_FLOOR
      : step > T.NEUTRAL_TEXT_FLOOR
  ) {
    return null;
  }
  const state = variant.replace(/placeholder:$/, "");
  const background = backgroundFor(tokens, state);
  const foreground = composite(color, alpha, background);
  if (!foreground) return null;
  const floor = placeholder ? 4.5 : 3;
  const ratio = T.contrastRatio(foreground, background);
  if (ratio >= floor) return null;
  const replacementProperty = placeholder ? "placeholder:text" : "text";
  return {
    messageId: placeholder ? "contrastPlaceholderTone" : "contrastTextTone",
    data: {
      token,
      replacement: `${state}${replacementProperty}-${suggestNeutral(foreground, background, floor)}`,
      ratio: `${ratio.toFixed(2)}:1`,
      background,
    },
  };
}

function contrastViolations(text) {
  const tokens = text.split(/\s+/);
  const violations = [];
  for (const token of tokens) {
    const match = COLOR_UTILITY.exec(token);
    if (!match) {
      const violation = namedToneViolation(token, tokens);
      if (violation) violations.push(violation);
      continue;
    }
    const [, variant, property, hex, alpha] = match;
    const placeholder =
      property.startsWith("placeholder") || variant.endsWith("placeholder:");
    const state = variant.replace(/placeholder:$/, "");
    const background = backgroundFor(tokens, state);
    const foreground = composite(hex, alpha, background);
    if (!foreground) continue;
    const floor = placeholder ? 4.5 : 3;
    const ratio = T.contrastRatio(foreground, background);
    if (ratio >= floor) continue;
    const replacementProperty = placeholder ? "placeholder:text" : property;
    violations.push({
      messageId: placeholder ? "contrastPlaceholderHex" : "contrastTextHex",
      data: {
        token,
        replacement: `${state}${replacementProperty}-${suggestNeutral(foreground, background, floor)}`,
        ratio: `${ratio.toFixed(2)}:1`,
        background,
      },
    });
  }
  return violations;
}

module.exports = { contrastViolations };
