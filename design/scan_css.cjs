/**
 * The design gate for stylesheets.
 *
 * CSS needs its own scanner because ESLint does not parse it, so the four .css
 * files were the one place in the UI with no enforcement at all.
 *
 * This checks deliberately LESS than the JSX rule does, because the same
 * utilities mean different things here:
 *
 *  - Gradients are not checked. Every gradient in this codebase is an effect,
 *    not a skeuomorphic surface: radial-gradient drives `mask-image`,
 *    conic-gradient draws the node selection halo, linear-gradient runs the
 *    loading shimmer and the editor-shell glow. Design.md bans gradients that
 *    fake lighting on a surface, which none of these do.
 *  - box-shadow is checked only for `inset`. The rest are overlay shadows and
 *    accent glows, both sanctioned.
 *  - Colours are read in every spelling the gate can map: hex, `rgb()` /
 *    `rgba()` and `hsl()` / `hsla()`. Scanning hex alone let the same colour
 *    pass or fail by notation — `rgb(178 255 214)` is the retired #b2ffd6 mint
 *    that tokens.cjs collapsed into #a7ffd4, and it survived in stylesheets
 *    for exactly that reason; `hsl(218 11% 65%)` was the same tinted gray as
 *    #9ca3af and was equally invisible. A notation the gate cannot map
 *    (`oklch()`, `lab()`, `color-mix()`, …) is REPORTED rather than skipped:
 *    an unjudged colour that passes silently is the hole this rule exists to
 *    close. The one exception is the generated offline Tailwind sheet
 *    (`tailwind_lite.css`, passed as `generated`): it is produced from the
 *    installed Tailwind package so agent-authored documents can speak the
 *    standard palette, so hue/gray scales there are the product it ships,
 *    not VOO chrome. Its radius and type ladders are Tailwind's too, so those
 *    rules stand down there as well; its hex checks still run.
 *
 * A rule that fires on legitimate code trains people to reach for a disable
 * comment, and then it stops working even where it is right. Narrow and
 * trusted beats broad and ignored.
 */

const T = require("./tokens.cjs");

/** Capsule idioms: these mean "fully round", not an off-ladder radius. */
const CAPSULE = new Set(["999px", "9999px", "50%", "100%", "9999em"]);

const RADIUS_PX = { 6: "md", 8: "lg", 12: "xl", 16: "2xl", 24: "3xl" };

/** Strips comments so their contents are never reported. */
function stripComments(css) {
  // Replace with spaces of equal length to keep offsets (and line numbers) intact.
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

/**
 * The selector whose block contains `index`. Used only for the control
 * exemptions — a declaration's meaning can depend on which control it styles.
 */
function selectorAt(css, index) {
  const open = css.lastIndexOf("{", index);
  if (open === -1) return "";
  const prev = Math.max(
    css.lastIndexOf("}", open),
    css.lastIndexOf("{", open - 1),
    css.lastIndexOf(";", open),
  );
  return css.slice(prev + 1, open).trim().replace(/\s+/g, " ");
}

/** True when Design.md §5 fixes this exact value for this control. */
function isExempt(selector, prop, value) {
  for (const [ctrl, props] of Object.entries(T.CONTROL_EXEMPT)) {
    if (!selector.includes(ctrl)) continue;
    if ((props[prop] || []).includes(value)) return true;
  }
  return false;
}

/**
 * True when `index` sits inside a parenthesised at-rule prelude, e.g. the
 * `(color: oklch(…))` of an `@supports` feature query or a `@media` condition.
 * Those are capability tests, not declarations: reporting them would be the
 * gate firing on legitimate code, which trains people to disable it.
 */
function inConditionPrelude(css, index) {
  const start = Math.max(
    css.lastIndexOf("{", index),
    css.lastIndexOf("}", index),
    css.lastIndexOf(";", index),
  );
  const segment = css.slice(start + 1, index);
  const open = (segment.match(/\(/g) || []).length;
  const close = (segment.match(/\)/g) || []).length;
  return open > close;
}

/**
 * A font size written in px or rem, measured at the 16px root, or null when
 * it is relative to something the scanner cannot know (`em`, `%`, a keyword).
 * 1rem is 16px on the default root, exactly as a radius in rem is: judging
 * only px let the same off-scale size pass by spelling it in rem.
 */
function fontSizeToken(token) {
  const m = /^((?:\d*\.)?\d+)(px|rem)$/i.exec(token);
  if (!m) return null;
  const unit = m[2].toLowerCase();
  return { token, px: parseFloat(m[1]) * (unit === "rem" ? 16 : 1) };
}

/**
 * The size component of a `font` shorthand, or null when it carries none.
 *
 * `font: 13px/1.4 sans-serif` sets font-size exactly as `font-size: 13px`
 * does, so judging only the longhand let the same off-scale size pass by
 * spelling it shorter. The shorthand grammar puts the size after the style,
 * variant, weight and stretch keywords and before the family, with an
 * optional `/ line-height` right behind it: the first length token before
 * the slash is the size, and nothing after the slash is (16px there is a
 * line-height, and a family name may contain a number too).
 */
function fontShorthandSize(value) {
  const [beforeSlash] = value.split("/");
  const tokens = beforeSlash.trim().split(/\s+/);
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const size = fontSizeToken(tokens[i]);
    if (size) return size;
  }
  return null;
}

function nearestRadius(px) {
  const steps = Object.keys(RADIUS_PX).map(Number);
  return RADIUS_PX[steps.reduce((a, b) => (Math.abs(b - px) < Math.abs(a - px) ? b : a))];
}

/**
 * The literal channels of an `rgb()` / `rgba()` body, or null when there is
 * nothing literal to judge: the relative-colour syntax (`rgb(from var(--x)
 * r g b / …)`) derives its channels from a variable that is declared — and
 * checked — where it is set, and a `var()` channel has no fixed colour.
 * Alpha is dropped, exactly as the 8-digit hex path compares on the RGB half.
 */
function rgbChannels(body) {
  const text = body.trim();
  if (/^from\b/.test(text)) return null;
  const [main] = text.split("/");
  const parts = main.includes(",")
    ? main.split(",").slice(0, 3)
    : main.trim().split(/\s+/);
  if (parts.length !== 3) return null;
  const channels = parts.map((part) => {
    const token = part.trim();
    if (token.includes("var(")) return null;
    const value = token.endsWith("%")
      ? (parseFloat(token) / 100) * 255
      : parseFloat(token);
    return Number.isFinite(value)
      ? Math.min(255, Math.max(0, Math.round(value)))
      : null;
  });
  return channels.every((channel) => channel !== null) ? channels : null;
}

/** A hue token in degrees: `150`, `150deg`, `0.5turn`, `2.6rad`, `166grad`. */
function hueDegrees(token) {
  const m = /^(-?\d+(?:\.\d+)?)(deg|grad|rad|turn)?$/.exec(token);
  if (!m) return null;
  const n = parseFloat(m[1]);
  switch (m[2]) {
    case "turn":
      return n * 360;
    case "rad":
      return (n * 180) / Math.PI;
    case "grad":
      return n * 0.9;
    default:
      return n;
  }
}

/**
 * The literal channels of an `hsl()` / `hsla()` body, or null when there is
 * nothing literal to judge. Both syntaxes are accepted: the legacy comma form
 * `hsl(330, 80%, 60%, 0.4)` and the modern `hsl(330 80% 60% / 0.4)`. Alpha is
 * dropped, exactly as the rgb() and 8-digit hex paths compare on RGB only.
 * `none` is the CSS null-hue keyword and means zero.
 */
function hslChannels(body) {
  const text = body.trim();
  if (/^from\b/.test(text)) return null;
  const [main] = text.split("/");
  const parts = main.includes(",")
    ? main.split(",").map((part) => part.trim()).slice(0, 3)
    : main.trim().split(/\s+/);
  if (parts.length !== 3) return null;
  if (parts.some((part) => part.includes("var("))) return null;

  const [rawH, rawS, rawL] = parts.map((part) => (part === "none" ? "0" : part));
  const h = hueDegrees(rawH);
  const s = parseFloat(rawS);
  const l = parseFloat(rawL);
  if (h === null || !Number.isFinite(s) || !Number.isFinite(l)) return null;

  const hue = (((h % 360) + 360) % 360) / 60;
  const sat = Math.min(1, Math.max(0, s / 100));
  const light = Math.min(1, Math.max(0, l / 100));
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs((hue % 2) - 1));
  const m = light - c / 2;
  const rgb =
    hue < 1 ? [c, x, 0] :
    hue < 2 ? [x, c, 0] :
    hue < 3 ? [0, c, x] :
    hue < 4 ? [0, x, c] :
    hue < 5 ? [x, 0, c] :
    [c, 0, x];
  return rgb.map((channel) => Math.round((channel + m) * 255));
}

/** `#rrggbb` for three 0-255 channels. */
function channelsToHex(channels) {
  return "#" + channels.map((c) => c.toString(16).padStart(2, "0")).join("");
}

/**
 * CSS named colours, as the sRGB hex each one means (CSS Color 4). A named
 * colour IS a colour: reading only hex and functional notation let `red` pass
 * while its hex twin #ff0000 was rejected. Stored as "name hex" pairs so the
 * table stays greppable without 148 lines of punctuation.
 */
const NAMED_COLOR_PAIRS = `
aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff
beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff
blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00
chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c
cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9
darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b
darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000
darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f
darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493
deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222
floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc
ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000
greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c
indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5
lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080
lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90
lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa
lightskyblue 87cefa lightslategray 778899 lightslategrey 778899
lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32
linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa
mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371
mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc
mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1
moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000
olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6
palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093
papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd
powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f
royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57
seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd
slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4
tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0
violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00
yellowgreen 9acd32
`.trim();

const NAMED_COLORS = (() => {
  const parts = NAMED_COLOR_PAIRS.split(/\s+/);
  const table = {};
  for (let i = 0; i < parts.length; i += 2) table[parts[i]] = "#" + parts[i + 1];
  return table;
})();

/**
 * One named colour in a value. Longest name first so `aquamarine` is tried
 * before `aqua`; the boundaries keep `darkred` (one colour) from also reading
 * as `red`, and `--red` / `tan(` / `red.png` from reading as colours at all.
 */
const NAMED_COLOR = new RegExp(
  `(?<![\\w-])(?:${Object.keys(NAMED_COLORS)
    .sort((a, b) => b.length - a.length)
    .join("|")})(?![\\w-(.])`,
  "gi",
);

/**
 * A declaration value with the parts that are never a colour blanked out:
 * quoted strings (a family name, a content string) and `url()` (red.png is a
 * path). Length is preserved so offsets stay meaningful.
 */
function maskNonColourText(value) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  return value
    .replace(/"[^"]*"|'[^']*'/g, blank)
    .replace(/\burl\([^)]*\)/gi, blank);
}

/**
 * Colour functions the gate cannot map to an sRGB hex, and therefore cannot
 * compare against the palette. `hwb()` is technically convertible too, but it
 * is not a notation this codebase writes: the gate supports exactly the
 * spellings it must judge, and reports the rest instead of guessing.
 */
const UNJUDGEABLE_COLOR =
  /(?<![\w-])(oklch|oklab|lab|lch|hwb|color-mix|color|device-cmyk)\(/gi;

/**
 * Why a colour is off-palette (`"tinted"` / `"hue"`), or null when it may be
 * used: the neutral ramp, a registered accent, an agent identity dot, or a
 * brand mark's own colour.
 */
function paletteStatus(hexColor) {
  if (T.isNeutralHex(hexColor)) return null;
  const norm = hexColor.toLowerCase();
  if (Object.keys(T.ACCENTS).some((a) => a.toLowerCase() === norm)) return null;
  if (Object.keys(T.AGENT_IDENTITY_COLORS || {}).some((a) => a.toLowerCase() === norm))
    return null;
  if ([...T.BRAND_COLORS].some((b) => b.toLowerCase() === norm)) return null;
  return T.isTintedHex(hexColor) ? "tinted" : "hue";
}

/**
 * Scans one stylesheet. Returns `{ line, label, message }[]`.
 *
 * Only declaration VALUES are examined — matching `prop: value` rather than
 * scanning raw text keeps ID selectors (`#root`, `#fade`) from being read as
 * colours.
 */
function scanCss(source, { generated = false } = {}) {
  const css = stripComments(source);
  const out = [];
  const push = (index, label, message) =>
    out.push({ line: lineOf(css, index), label, message });

  for (const m of css.matchAll(/([a-zA-Z-]+)\s*:\s*([^;{}]+)/g)) {
    const [, rawProp, rawValue] = m;
    const prop = rawProp.toLowerCase();
    const value = rawValue.trim();
    const at = m.index + rawProp.length;
    const prelude = inConditionPrelude(css, m.index);

    // A prelude declaration is a capability test, not an applied style: the
    // `(font: 13px sans-serif)` of `@supports` asks whether the shorthand
    // parses, it does not set a 13px font. Only the colour checks used to
    // honour that, so the same condition was reported as a real declaration.

    // The generated Tailwind sheet ships Tailwind's own radius ladder, not
    // VOO's (its `rounded` is 0.25rem), so it is not judged here.
    if (!generated && !prelude && (prop === "border-radius" || prop.startsWith("border-") && prop.endsWith("-radius"))) {
      for (const token of value.split(/\s+/)) {
        const normalized = token.toLowerCase();
        if (CAPSULE.has(normalized)) continue;
        const length = /^((?:\d*\.)?\d+)(px|rem)$/.exec(normalized);
        if (!length) continue;
        const n = parseFloat(length[1]) * (length[2] === "rem" ? 16 : 1);
        if (isExempt(selectorAt(css, m.index), prop, normalized)) continue;
        if (!Object.prototype.hasOwnProperty.call(RADIUS_PX, n)) {
          push(at, "radius",
            `\`border-radius: ${token}\` is off the radius ladder. Use ${nearestRadius(n)} (${Object.entries(RADIUS_PX).find(([, k]) => k === nearestRadius(n))[0]}px) — the scale is 6/8/12/16/24px, or 999px for a capsule (Design.md §4).`);
        }
      }
    }

    // The generated Tailwind sheet ships Tailwind's own type scale, not
    // VOO's (`text-sm` there is 0.875rem), so it is not judged here.
    if (!generated && !prelude && prop === "font-size") {
      const size = fontSizeToken(value);
      if (size && !T.TYPE_SCALE.includes(size.px)) {
        const near = T.TYPE_SCALE.reduce((a, b) =>
          Math.abs(b - size.px) < Math.abs(a - size.px) ? b : a);
        push(at, "type",
          `\`font-size: ${value}\` is off the type scale. Use ${near}px — the scale is ${T.TYPE_SCALE.join("/")}px (Design.md §3).`);
      }
    }

    // The shorthand sets the same property: judge the size it carries too.
    if (!generated && !prelude && prop === "font") {
      const size = fontShorthandSize(value);
      if (size && !T.TYPE_SCALE.includes(size.px)) {
        const near = T.TYPE_SCALE.reduce((a, b) =>
          Math.abs(b - size.px) < Math.abs(a - size.px) ? b : a);
        push(at, "type",
          `\`font: ${value}\` sets ${size.token} as its size, which is off the type scale. Use ${near}px — the scale is ${T.TYPE_SCALE.join("/")}px (Design.md §3).`);
      }
    }

    if (!prelude && prop === "box-shadow" && /\binset\b/.test(value)) {
      push(at, "flat",
        "`box-shadow: … inset` is skeuomorphic — use a darker fill instead (Design.md §1).");
    }

    if (!prelude && prop === "accent-color") {
      push(at, "flat",
        "`accent-color` renders platform-specific skeuomorphic controls — use `.flat-range` / `.flat-check` (Design.md §5).");
    }

    // Colours. 8-digit hex carries alpha; compare on the RGB half.
    for (const hex of prelude ? [] : value.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
      const raw = hex[0];
      const rgbOnly = raw.length > 7 ? raw.slice(0, 7) : raw;
      const status = paletteStatus(rgbOnly);
      if (!status) continue;
      if (status === "tinted") {
        push(at, "palette",
          `\`${raw}\` is a tinted hex gray. UI structure must use Tailwind's neutral scale (e.g. bg-neutral-900, text-neutral-400) or alpha washes (Design.md §2).`);
      } else {
        push(at, "palette",
          `\`${raw}\` is a non-neutral colour outside the palette. Accents are ${Object.keys(T.ACCENTS).slice(0, 2).join(" / ")}; everything else is the neutral ramp. Register a new one in design/tokens.cjs with its role (Design.md §2).`);
      }
    }

    // The same colours in functional notation. `rgb(178 255 214)` is the
    // retired #b2ffd6 mint: judging only hex let it (and every tinted gray
    // spelled with rgb()) sail through a gate that rejects its hex twin.
    if (!generated && !prelude) {
      const functional = [
        { name: "rgb()", re: /\brgba?\(([^)]*)\)/gi, read: rgbChannels },
        { name: "hsl()", re: /\bhsla?\(([^)]*)\)/gi, read: hslChannels },
      ];
      for (const { name, re, read } of functional) {
        for (const fn of value.matchAll(re)) {
          const channels = read(fn[1]);
          if (!channels) continue;
          const status = paletteStatus(channelsToHex(channels));
          if (!status) continue;
          if (status === "tinted") {
            push(at, "palette",
              `\`${fn[0]}\` writes a tinted gray outside the neutral ramp — functional ${name} is the same colour as its hex. UI structure must use Tailwind's neutral scale (e.g. bg-neutral-900, text-neutral-400) or alpha washes (Design.md §2).`);
          } else {
            push(at, "palette",
              `\`${fn[0]}\` writes a non-neutral colour outside the palette — functional ${name} is the same colour as its hex. Accents are ${Object.keys(T.ACCENTS).slice(0, 2).join(" / ")}; everything else is the neutral ramp. Register a new one in design/tokens.cjs with its role (Design.md §2).`);
          }
        }
      }

      // Named colours are colours too: `red` is #ff0000 and `linen` is a
      // tinted gray. Without this loop only their hex spelling was judged.
      for (const name of maskNonColourText(value).matchAll(NAMED_COLOR)) {
        const hex = NAMED_COLORS[name[0].toLowerCase()];
        const status = paletteStatus(hex);
        if (!status) continue;
        if (status === "tinted") {
          push(at, "palette",
            `\`${name[0]}\` is a tinted gray outside the neutral ramp (${hex}). UI structure must use Tailwind's neutral scale (e.g. bg-neutral-900, text-neutral-400) or alpha washes (Design.md §2).`);
        } else {
          push(at, "palette",
            `\`${name[0]}\` is a non-neutral colour outside the palette (${hex}). Accents are ${Object.keys(T.ACCENTS).slice(0, 2).join(" / ")}; everything else is the neutral ramp. Register a new one in design/tokens.cjs with its role (Design.md §2).`);
        }
      }

      // Unknown is failure. A colour function with no sRGB hex equivalent the
      // gate can compute is not silently allowed: it is reported, because an
      // unjudged value is exactly how an off-palette colour survives a gate.
      for (const fn of value.matchAll(UNJUDGEABLE_COLOR)) {
        const end = value.indexOf(")", fn.index);
        const written = end === -1 ? fn[0] : value.slice(fn.index, end + 1);
        push(at, "palette",
          `\`${written}\` cannot be judged: the palette check reads hex, rgb() and hsl(). Write the colour as a registered token from design/tokens.cjs, or its rgb()/hsl() equivalent (Design.md §2).`);
      }
    }

    if (!prelude && T.EMOJI.test(value) && prop === "content") {
      push(at, "emoji",
        "Emoji in CSS `content`. VOO uses no emoji as icons or decoration (Design.md §1).");
    }
  }

  return out.sort((a, b) => a.line - b.line);
}

/** Whether a path is the generated offline Tailwind sheet, whatever the separator. */
function isGeneratedStylesheet(filePath) {
  return /(^|\/)tailwind_lite\.css$/.test(String(filePath).replace(/\\/g, "/"));
}

module.exports = { scanCss, selectorAt, CAPSULE, RADIUS_PX, isGeneratedStylesheet };
