/**
 * Safe, dependency-free SKILL.md preview parsing.
 *
 * Returns fenced code blocks and text blocks whose markdown links are turned
 * into segments. Only http(s) links become link segments; javascript:, data:
 * and other schemes stay literal text, so the renderer never creates an
 * unsafe anchor.
 */

export function isSafePreviewUrl(url) {
  try {
    const parsed = new URL(String(url));
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

// CommonMark title forms: "Docs", 'Docs' or (Docs). A backslash escapes the
// next character inside a title (\" in a "..." title), so an escaped delimiter
// does not end it early. Used by a link reference definition; the inline link
// scanner reads its own title.
const TITLE_PATTERN = String.raw`(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\))`;

// <https://example.com> is a CommonMark autolink: the URL is both the label
// and the destination. Only http(s) is matched, the only scheme the renderer
// turns into an anchor, so any other <scheme:...> stays literal text. A URI
// scheme is case-insensitive (CommonMark), so <HTTPS://...> is an autolink too.
const AUTOLINK_PATTERN = /<(https?:\/\/[^<>\s]+)>/gi;

// CommonMark: a backslash escapes the next character only when it is ASCII
// punctuation; before anything else (a space, a letter) it stays literal.
const ESCAPED_PUNCTUATION = /\\([!-/:-@[-`{-~])/g;

/** Resolves CommonMark backslash escapes in a link destination. */
function unescapeDestination(destination) {
  const angled = destination.startsWith("<") && destination.endsWith(">");
  const inner = angled ? destination.slice(1, -1) : destination;
  return inner.replace(ESCAPED_PUNCTUATION, "$1");
}

/** Resolves CommonMark backslash escapes in a link label. */
function unescapeLabel(label) {
  return label.replace(ESCAPED_PUNCTUATION, "$1");
}

// A reference label is matched case-insensitively, and runs of whitespace
// (including a line break) count as one space (CommonMark).
function normalizeLabel(label) {
  return String(label).trim().replace(/\s+/g, " ").toLowerCase();
}

// [label]: destination "optional title" - a link reference definition. The
// destination is a non-space run (with balanced parentheses) or <...>, and the
// title may be in double quotes, single quotes or parentheses.
const DEFINITION_PATTERN = new RegExp(
  String.raw`^ {0,3}\[((?:\\.|[^\\[\]])+)\]:[ \t]*(<[^<>\n]+>|\S+)(?:[ \t]+${TITLE_PATTERN})?[ \t]*$`,
);

/**
 * A link reference definition on its own line, or null. Definitions are
 * document-wide, can be used before they appear, and are not shown as text.
 */
function readDefinition(line) {
  const match = String(line).match(DEFINITION_PATTERN);
  if (!match) return null;
  const label = normalizeLabel(unescapeLabel(match[1]));
  const href = unescapeDestination(match[2]);
  if (!label || !href) return null;
  return { label, href };
}

/** True when the character at `index` is escaped by an odd run of backslashes. */
function isEscaped(text, index) {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i -= 1) backslashes += 1;
  return backslashes % 2 === 1;
}

/**
 * End of the paragraph that contains `index`. A code span cannot contain a
 * blank line (CommonMark), so a closer is only searched for before the next
 * blank line; a whitespace-only line is a blank line too.
 */
function paragraphEnd(text, index) {
  const blank = /\n[ \t]*\n/g;
  blank.lastIndex = index;
  const match = blank.exec(text);
  return match ? match.index : text.length;
}

/**
 * Half-open ranges of inline code spans, where markdown is literal. A span
 * opens on a backtick run and closes on a run of the same length (CommonMark),
 * so ``a ` b`` is one span; an unmatched run is plain text and covers nothing.
 * A backslash-escaped backtick is literal text, so it never opens a span; once
 * a span is open, escapes do not apply inside it, so a run there still closes.
 */
function inlineCodeRanges(text) {
  const ranges = [];
  for (let i = 0; i < text.length; ) {
    if (text[i] !== "`" || isEscaped(text, i)) {
      i += 1;
      continue;
    }
    let run = 0;
    while (text[i + run] === "`") run += 1;
    let close = -1;
    const limit = paragraphEnd(text, i + run);
    for (let j = i + run; j < limit && close < 0; ) {
      if (text[j] !== "`") {
        j += 1;
        continue;
      }
      let length = 0;
      while (text[j + length] === "`") length += 1;
      if (length === run) close = j;
      j += length;
    }
    if (close < 0) {
      i += run;
      continue;
    }
    ranges.push([i, close + run]);
    i = close + run;
  }
  return ranges;
}

function inRanges(ranges, index) {
  return ranges.some(([start, end]) => index >= start && index < end);
}

/**
 * The destination of an inline link that starts at `index` (a "("), or null.
 *
 * A scanner, not a pattern: CommonMark lets a bare destination nest balanced
 * parentheses arbitrarily (foo(and(bar))), which a regular expression cannot
 * count, and it allows spaces around the destination and title. The angle form
 * (<...>) may contain spaces; a backslash escapes the next character in both.
 */
function readDestination(text, index) {
  if (text[index] !== "(") return null;
  let i = index + 1;
  const skipSpaces = () => {
    while (text[i] === " " || text[i] === "\t") i += 1;
  };
  skipSpaces();
  let href;
  if (text[i] === "<") {
    const start = i;
    i += 1;
    while (i < text.length && text[i] !== ">") {
      if (text[i] === "\n" || text[i] === "<") return null;
      i += text[i] === "\\" ? 2 : 1;
    }
    if (text[i] !== ">") return null;
    i += 1;
    href = unescapeDestination(text.slice(start, i));
  } else {
    const start = i;
    let depth = 0;
    while (i < text.length) {
      const char = text[i];
      if (char === "\\") {
        i += 2;
        continue;
      }
      if (char === "(") {
        depth += 1;
        i += 1;
        continue;
      }
      if (char === ")") {
        if (depth === 0) break;
        depth -= 1;
        i += 1;
        continue;
      }
      if (/\s/.test(char)) break;
      i += 1;
    }
    if (depth !== 0) return null;
    href = unescapeDestination(text.slice(start, i));
  }
  skipSpaces();
  // An optional title follows the destination; it is display-only here.
  if (text[i] === '"' || text[i] === "'" || text[i] === "(") {
    const close = text[i] === "(" ? ")" : text[i];
    i += 1;
    while (i < text.length && text[i] !== close) i += text[i] === "\\" ? 2 : 1;
    if (text[i] !== close) return null;
    i += 1;
    skipSpaces();
  }
  if (text[i] !== ")") return null;
  return { length: i - index + 1, href };
}

/**
 * Half-open ranges of inline images, which the preview keeps literal.
 *
 * ![alt](src) is an image, not a link, and the alt text may hold anything a
 * link label can - including another link ([![a](b)](c)) - so the whole
 * construct has to be read as one range, not by looking at the character
 * before a single match. The alt is closed by its balanced bracket pair and
 * the range ends after the destination, so a nested link is never rendered
 * inside an image. An image inside a code span is sample text and is left to
 * the code range.
 *
 * An image can also be a reference (![alt][ref], ![alt][] or ![alt] with a
 * definition), so the reference part is read the same way a link's is; the
 * alt text is the label in the collapsed and shortcut forms.
 */
function imageRanges(text, codeRanges, definitions) {
  const ranges = [];
  for (let i = 0; i + 1 < text.length; i += 1) {
    if (text[i] !== "!" || text[i + 1] !== "[" || isEscaped(text, i) || inRanges(codeRanges, i)) continue;
    let depth = 0;
    let close = -1;
    for (let j = i + 1; j < text.length; j += 1) {
      if (text[j] === "\\") {
        j += 1;
        continue;
      }
      if (text[j] === "[") depth += 1;
      else if (text[j] === "]" && (depth -= 1) === 0) {
        close = j;
        break;
      }
    }
    if (close < 0) continue;
    const alt = text.slice(i + 2, close);
    const destination =
      readDestination(text, close + 1) ?? readReference(text, close + 1, definitions, alt);
    if (!destination) continue;
    const end = close + 1 + destination.length;
    ranges.push([i, end]);
    i = end - 1;
  }
  return ranges;
}

/**
 * The reference part after a link's closing bracket: [label], [] (the link text
 * is the label) or nothing (a shortcut reference, where the link text is the
 * label). A second bracket that is not a defined label is not a link at all,
 * so there is no shortcut fallback in that case (CommonMark).
 */
function readReference(text, index, definitions, linkText) {
  if (text[index] !== "[") {
    const href = definitions.get(normalizeLabel(unescapeLabel(linkText)));
    return href === undefined ? null : { length: 0, href };
  }
  let close = index + 1;
  for (; close < text.length; close += 1) {
    if (text[close] === "\\") {
      close += 1;
      continue;
    }
    // An unescaped "[" makes this label invalid, not nested.
    if (text[close] === "[") return null;
    if (text[close] === "]") break;
  }
  if (close >= text.length) return null;
  const rawLabel = text.slice(index + 1, close);
  const href = definitions.get(normalizeLabel(unescapeLabel(rawLabel || linkText)));
  return href === undefined ? null : { length: close - index + 1, href };
}

/**
 * Every markdown link and autolink in `text`, in source order.
 *
 * Labels are read with a bracket stack, not a bracket-excluding pattern: a
 * CommonMark label may nest ([a [b] c](url)), so the innermost open bracket is
 * tried first and the outer one closes the label only once the inner one has no
 * destination. A bracket inside an inline code span is sample text, and after a
 * link is made the earlier openers are dropped, because a link cannot contain
 * another link.
 */
function linkMatches(text, literalRanges, definitions) {
  const matches = [];
  const openers = [];
  let rangeIndex = 0;
  for (let i = 0; i < text.length; ) {
    while (rangeIndex < literalRanges.length && i >= literalRanges[rangeIndex][1]) rangeIndex += 1;
    if (rangeIndex < literalRanges.length && i >= literalRanges[rangeIndex][0]) {
      i = literalRanges[rangeIndex][1];
      continue;
    }
    const char = text[i];
    // A backslash escapes the next character, so \[ and \\ are read as atoms.
    if (char === "\\") {
      i += 2;
      continue;
    }
    if (char === "[") {
      openers.push(i);
      i += 1;
      continue;
    }
    if (char !== "]" || !openers.length) {
      i += 1;
      continue;
    }
    const open = openers.pop();
    const linkText = text.slice(open + 1, i);
    // Inline link first, then a reference link ([text][label], [text][] or
    // [text] with a definition); no match leaves the bracket literal text.
    const destination =
      readDestination(text, i + 1) ?? readReference(text, i + 1, definitions, linkText);
    if (!destination) {
      i += 1;
      continue;
    }
    const end = i + 1 + destination.length;
    matches.push({
      index: open,
      length: end - open,
      raw: text.slice(open, end),
      label: unescapeLabel(linkText),
      href: destination.href,
    });
    openers.length = 0;
    i = end;
  }
  for (const match of text.matchAll(AUTOLINK_PATTERN)) {
    matches.push({ index: match.index, length: match[0].length, raw: match[0], label: match[1], href: match[1] });
  }
  return matches.sort((a, b) => a.index - b.index);
}

function withSegments(block, definitions) {
  if (block.type !== "text") return block;
  const segments = [];
  const codeRanges = inlineCodeRanges(block.text);
  // Code spans and images are both literal text: markdown inside them is not
  // read, so a nested link in an image alt stays part of the image.
  const literalRanges = [...codeRanges, ...imageRanges(block.text, codeRanges, definitions)].sort(
    (a, b) => a[0] - b[0],
  );
  let last = 0;
  for (const link of linkMatches(block.text, literalRanges, definitions)) {
    // A match that starts before the previous one ended is inside it; an
    // autolink in an angle-bracket destination must not be read twice.
    if (link.index < last) continue;
    // \[ is a literal bracket, not the start of a link.
    if (isEscaped(block.text, link.index)) continue;
    // A link inside an inline code span or an image is literal text.
    if (inRanges(literalRanges, link.index)) continue;
    // ![alt](src) is an image, not a link. The preview does not render images,
    // so the whole construct stays literal text, and its source is not read as
    // an autolink; an escaped \! is a literal bang followed by a real link.
    if (link.index > 0 && block.text[link.index - 1] === "!" && !isEscaped(block.text, link.index - 1)) {
      segments.push({ type: "text", text: block.text.slice(last, link.index + link.length) });
      last = link.index + link.length;
      continue;
    }
    if (link.index > last) segments.push({ type: "text", text: block.text.slice(last, link.index) });
    if (isSafePreviewUrl(link.href)) segments.push({ type: "link", label: link.label, href: link.href });
    else segments.push({ type: "text", text: link.raw });
    last = link.index + link.length;
  }
  if (last < block.text.length) segments.push({ type: "text", text: block.text.slice(last) });
  return { ...block, segments };
}

/**
 * A fence opener: up to three leading spaces, three or more backticks or
 * tildes, then an optional info string. SKILL.md is ordinary markdown, so it
 * uses the same fences it does: a tilde fence, an info string with attributes
 * ("bash copy"), a longer fence wrapping a shorter one and a fence indented
 * under a list item all occur in real files. Four or more spaces is an
 * indented code block, not a fence.
 */
const FENCE_PATTERN = /^( {0,3})(`{3,}|~{3,})\s*(.*)$/;

function readFence(line) {
  const match = String(line).match(FENCE_PATTERN);
  if (!match) return null;
  // Only a backtick fence forbids a backtick in its info string (CommonMark), as
  // it would read as a nested fence; a tilde fence takes any info string.
  if (match[2][0] === "`" && match[3].includes("`")) return null;
  return {
    marker: match[2],
    length: match[2].length,
    char: match[2][0],
    info: match[3].trim(),
    indent: match[1].length,
  };
}

/** Drops up to `indent` leading spaces, as a fence's content is dedented. */
function stripIndent(line, indent) {
  let count = 0;
  while (count < indent && line[count] === " ") count += 1;
  return line.slice(count);
}

export function parseSkillPreview(raw) {
  const text = String(raw ?? "").replace(/\r\n/g, "\n");
  const blocks = [];
  const definitions = new Map();
  let buffer = [];
  let code = null;
  const flushText = () => {
    if (!buffer.length) return;
    const text = buffer.join("\n");
    // Whitespace around fences (and an empty document) is not a visible block.
    if (text.trim()) blocks.push({ type: "text", text });
    buffer = [];
  };
  for (const line of text.split("\n")) {
    const fence = readFence(line);
    if (code) {
      // A closing fence uses the opener's character and is at least as long,
      // so a ``` sample inside a ```` block stays sample text.
      const closes =
        fence && fence.char === code.char && fence.length >= code.fenceLength && !fence.info;
      if (closes) {
        blocks.push({ type: "code", language: code.language, text: code.lines.join("\n") });
        code = null;
      } else {
        code.lines.push(stripIndent(line, code.indent));
      }
      continue;
    }
    if (fence) {
      flushText();
      // Only the first word of the info string is the language; the rest are
      // attributes ("bash copy", "js title=app.js").
      code = {
        language: fence.info.split(/\s+/)[0] || "",
        lines: [],
        char: fence.char,
        fenceLength: fence.length,
        indent: fence.indent,
      };
      continue;
    }
    // A definition is only a definition at the start of a block; it cannot
    // interrupt a paragraph, and it is consumed instead of shown as text.
    const atBlockStart = !buffer.length || !buffer[buffer.length - 1].trim();
    const definition = atBlockStart ? readDefinition(line) : null;
    if (definition) {
      if (!definitions.has(definition.label)) definitions.set(definition.label, definition.href);
      continue;
    }
    buffer.push(line);
  }
  if (code) blocks.push({ type: "code", language: code.language, text: code.lines.join("\n") });
  flushText();
  return blocks.map((block) => withSegments(block, definitions));
}
