const T = require("./tokens.cjs");
// The semantic hue families are Tailwind's own palette (tailwind.config.js
// overrides none of them), so the shade a class names is read from there
// rather than copied into tokens.cjs and left to drift.
const TAILWIND_COLORS = require("tailwindcss/colors");
// The hue families that carry meaning (Design.md §2). They are both text
// colours and washes, so one list feeds the foreground and background matchers
// and the two can never disagree about which hues exist.
const SEMANTIC_HUES = [...T.ALLOWED_HUES].filter((hue) => hue !== "neutral");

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
// A semantic wash (`bg-amber-500/10`) is a surface too: Design.md §2 pairs it
// with semantic text, and measuring that text against the darker panel let a
// sub-3:1 pair pass.
const BACKGROUND_UTILITY = new RegExp(
  `^(.*?)bg-(?:\\[(#[0-9a-f]{3,8})\\]|neutral-(\\d{2,3})|(white|black)|surface-(canvas|card|panel|raised|hover)|(${SEMANTIC_HUES.join("|")})-(\\d{2,3}))(?:\\/(\\d{1,3}|\\[0?\\.\\d+\\]))?$`,
  "i",
);
// Named neutral text tones are measured too: the step floor (neutral-500 for
// text, neutral-400 for placeholders) is derived from the panel, so the same
// tone can fall under the floor on a lighter wash. Steps the static rules
// already reject are skipped to avoid reporting one class twice.
const NAMED_TEXT_UTILITY =
  /^(.*?)(placeholder:text-|placeholder-|text-)neutral-(\d{2,3})(?:\/(\d{1,3}))?$/i;
// Alpha text is text too. `text-white/30` is 2.72:1 on the panel, under the
// 3:1 floor for auxiliary text and icons, but nothing measured it: the static
// tone rule only knows neutral-600 and darker, and the hex rule needs a hex.
// White always sits on a surface in this dark-only UI. Black is the light-chip
// pattern whose ground is usually on a parent element, so it is measured only
// when the class string itself declares a light ground (see below).
const ALPHA_TEXT_UTILITY =
  /^(.*?)(placeholder:text-|placeholder-|text-)(white|black)\/(\d{1,3}|\[0?\.\d+\])$/i;
// Semantic colour is text too. Design.md §2 keeps colour for meaning (emerald
// success, amber warning, rose error), and these classes are used in dozens of
// components, but nothing measured them: the static tone rule only knows
// neutral steps, and the hex and alpha rules need a hex or white/black.
// `text-rose-400/80` is 2.99:1 on the hover surface, under the 3:1 floor.
const SEMANTIC_TEXT_UTILITY = new RegExp(
  `^(.*?)(placeholder:text-|placeholder-|text-)(${SEMANTIC_HUES.join("|")})-(\\d{2,3})(?:\\/(\\d{1,3}|\\[0?\\.\\d+\\]))?$`,
  "i",
);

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

/**
 * Tailwind spells one opacity two ways: `bg-white/8` and `bg-white/[0.08]`.
 * composite() wants a percentage, whichever form the class used.
 */
function opacityPeak(opacity) {
  if (opacity === undefined) return undefined;
  return opacity.startsWith("[")
    ? String(Math.round(Number.parseFloat(opacity.slice(1, -1)) * 100))
    : opacity;
}

function backgroundFor(tokens, variant) {
  let base = T.SURFACE.panel;
  let state = null;
  for (const token of tokens) {
    const match = BACKGROUND_UTILITY.exec(token);
    if (!match) continue;
    const [, prefix, hex, step, plain, surface, hue, hueStep, opacity] = match;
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
              : hue
                ? TAILWIND_COLORS[hue.toLowerCase()]?.[hueStep]
                : null);
    if (!color) continue;
    const alpha = opacityPeak(opacity);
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

function suggestHue(hue, foreground, background, floor) {
  const scale = TAILWIND_COLORS[hue];
  if (!scale) return null;
  const luminance = T.relativeLuminance(T.hexToRgb(foreground));
  let best = null;
  let delta = Infinity;
  for (const [step, candidate] of Object.entries(scale)) {
    if (typeof candidate !== "string") continue;
    if (T.contrastRatio(candidate, background) < floor) continue;
    const distance = Math.abs(
      T.relativeLuminance(T.hexToRgb(candidate)) - luminance,
    );
    if (distance < delta) {
      best = `${hue}-${step}`;
      delta = distance;
    }
  }
  return best;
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

function hueTextViolation(token, tokens) {
  const match = SEMANTIC_TEXT_UTILITY.exec(token);
  if (!match) return null;
  const [, variant, property, hue, step, alpha] = match;
  const hueName = hue.toLowerCase();
  const color = TAILWIND_COLORS[hueName]?.[step];
  if (typeof color !== "string") return null;
  const placeholder = property.startsWith("placeholder");
  const state = variant.replace(/placeholder:$/, "");
  const background = backgroundFor(tokens, state);
  const foreground = composite(color, opacityPeak(alpha), background);
  if (!foreground) return null;
  const floor = placeholder ? 4.5 : 3;
  const ratio = T.contrastRatio(foreground, background);
  if (ratio >= floor) return null;
  const replacementProperty = placeholder ? "placeholder:text" : "text";
  // Semantics survive the fix: the suggestion stays in the same hue family,
  // because replacing an error tone with a neutral step would silence the
  // finding and lose the meaning. A neutral is only the fallback when no step
  // of that hue clears the floor on this ground.
  const hueStep = suggestHue(hueName, foreground, background, floor);
  return {
    messageId: placeholder ? "contrastPlaceholderHue" : "contrastTextHue",
    data: {
      token,
      replacement: `${state}${replacementProperty}-${
        hueStep ?? suggestNeutral(foreground, background, floor)
      }`,
      ratio: `${ratio.toFixed(2)}:1`,
      background,
    },
  };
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

function alphaTextViolation(token, tokens) {
  const match = ALPHA_TEXT_UTILITY.exec(token);
  if (!match) return null;
  const [, variant, property, colorName, alpha] = match;
  const color = colorName.toLowerCase() === "black" ? "#000000" : "#ffffff";
  const placeholder = property.startsWith("placeholder");
  const state = variant.replace(/placeholder:$/, "");
  const background = backgroundFor(tokens, state);
  // Black text only reads on a light ground, and that ground is usually on a
  // parent element rather than in this class string. Judge it only when the
  // string declares a light ground itself; otherwise the dark panel default
  // would report every active-state label on a white chip.
  if (color === "#000000" && T.contrastRatio(background, color) < 4.5) {
    return null;
  }
  const foreground = composite(color, opacityPeak(alpha), background);
  if (!foreground) return null;
  const floor = placeholder ? 4.5 : 3;
  const ratio = T.contrastRatio(foreground, background);
  if (ratio >= floor) return null;
  // The first 5% step that clears the floor is the smallest legible change,
  // but it must clear it on every surface the class can land on, not only the
  // one measured here: white/35 passes on the panel (3.22:1) and fails on the
  // hover surface (2.73:1). On the panel that is white/40 (3.84:1) — the alpha
  // equivalent of neutral-500 (3.78:1), the documented auxiliary-text floor.
  let replacement = 100;
  // White text must clear the floor on every surface it can land on, so the
  // lighter hover ground is checked too. Black text is only measured on a
  // declared light ground, which is the ground the suggestion has to clear.
  const grounds = color === "#000000" ? [background] : [background, T.SURFACE.hover];
  for (let step = 5; step <= 100; step += 5) {
    const clears = grounds.every((ground) => {
      const candidate = composite(color, String(step), ground);
      return candidate && T.contrastRatio(candidate, ground) >= floor;
    });
    if (clears) {
      replacement = step;
      break;
    }
  }
  return {
    messageId: placeholder ? "contrastPlaceholderAlpha" : "contrastTextAlpha",
    data: {
      token,
      replacement: `${state}${placeholder ? "placeholder:text" : "text"}-${colorName.toLowerCase()}/${replacement}`,
      ratio: `${ratio.toFixed(2)}:1`,
      background,
    },
  };
}

/**
 * Tailwind's important modifier is spelling, not meaning: `!bg-white` (v3,
 * before the utility) and `bg-white!` (v4, after it) paint exactly what the
 * unmarked class paints, the bang only raises specificity. Matching the raw
 * token made it look like a variant prefix, so `!bg-white/[0.08]` was never
 * read as a ground (the panel was assumed instead) and `hover:!text-…` stopped
 * pairing with `hover:bg-…`. 19 `!bg-*` and 18 `!text-*` classes use the form.
 */
function withoutImportant(token) {
  return token.replace(/(^|:)!+/g, "$1").replace(/!+$/, "");
}

function contrastViolations(text) {
  const written = text.split(/\s+/);
  // Measure the utility, quote the class as written: a reader has to go and
  // edit `!text-neutral-400`, not the name the rule matched it under.
  const tokens = written.map(withoutImportant);
  const violations = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const push = (violation) => {
      if (!violation) return;
      violation.data.token = written[i];
      violations.push(violation);
    };
    const match = COLOR_UTILITY.exec(token);
    if (!match) {
      push(
        namedToneViolation(token, tokens) ??
          alphaTextViolation(token, tokens) ??
          hueTextViolation(token, tokens),
      );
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
    push({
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
