/** Agent tools: text and path editing. */

const TOOL_ERROR = Object.freeze({
  NO_EDITOR: "agentNoEditor",
  NODE_NOT_FOUND: "agentNodeNotFound",
  INVALID_ARGS: "agentInvalidArgs",
});

function invalidArgs(message = TOOL_ERROR.INVALID_ARGS) {
  const full = message === TOOL_ERROR.INVALID_ARGS ? message : `${TOOL_ERROR.INVALID_ARGS}: ${message}`;
  throw Object.assign(new Error(full), {
    code: TOOL_ERROR.INVALID_ARGS,
  });
}

function nodeNotFound() {
  throw Object.assign(new Error(TOOL_ERROR.NODE_NOT_FOUND), {
    code: TOOL_ERROR.NODE_NOT_FOUND,
  });
}

function requireEditor(context = {}) {
  const editor = context?.editor ?? (typeof window !== "undefined" ? window.__vooEditor : null);
  if (!editor) {
    throw Object.assign(new Error(TOOL_ERROR.NO_EDITOR), {
      code: TOOL_ERROR.NO_EDITOR,
    });
  }
  return editor;
}

function requireId(value, name = "layerId") {
  if (typeof value !== "string" || value.trim() === "") {
    invalidArgs(`Invalid argument "${name}": expected a non-empty string, got ${JSON.stringify(value)}`);
  }
  return value;
}

function getDocument(editor) {
  const doc = editor.getDocument?.() ?? editor.getDoc?.() ?? null;
  if (!doc || !Array.isArray(doc.nodes)) {
    invalidArgs("The editor does not expose a document with a nodes array");
  }
  return doc;
}

function getNode(editor, layerId) {
  return (
    editor.getNode?.(layerId) ??
    getDocument(editor).nodes.find((node) => node.id === layerId) ??
    null
  );
}

function requireNode(editor, layerId) {
  const node = getNode(editor, layerId);
  if (!node) nodeNotFound();
  return node;
}

function commitDocument(editor, next, message) {
  if (typeof editor.setDoc === "function") {
    editor.setDoc(next, { name: message });
    return true;
  }
  if (typeof editor.updateDocument === "function") {
    editor.updateDocument(next, { name: message });
    return true;
  }
  if (typeof editor.setDocument === "function") {
    editor.setDocument(next, { name: message });
    return true;
  }
  if (typeof editor.applyDocument === "function") {
    editor.applyDocument(next, { name: message });
    return true;
  }
  const current = editor.getDocument?.() ?? editor.getDoc?.() ?? null;
  if (current && typeof current === "object") {
    for (const [key, value] of Object.entries(next)) current[key] = value;
    if (typeof editor.commitEditorDocument === "function") {
      editor.commitEditorDocument({ message });
    }
    editor.requestRender?.();
    return true;
  }
  invalidArgs("The editor cannot commit document changes");
}

function cloneAnchor(anchor) {
  if (!anchor || typeof anchor !== "object") return anchor;
  const clone = { ...anchor };
  if (Array.isArray(clone.in)) clone.in = clone.in.slice();
  if (Array.isArray(clone.out)) clone.out = clone.out.slice();
  return clone;
}

function cloneStyle(style) {
  if (style === null || typeof style !== "object") return style;
  try {
    return JSON.parse(JSON.stringify(style));
  } catch {
    return { ...style };
  }
}

function stylesEqual(a, b) {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return a === b;
  }
}

function getNodeText(node) {
  if (typeof node?.text === "string") return node.text;
  if (typeof node?.textContent === "string") return node.textContent;
  if (typeof node?.content === "string") return node.content;
  return "";
}

function applyTextRangeStyleToNode(node, start, end, style) {
  const text = getNodeText(node);
  const length = text.length;
  if (!Number.isFinite(start) || !Number.isFinite(end)) invalidArgs(`Invalid argument "start"/"end": expected finite numbers`);
  if (!Number.isInteger(start) || !Number.isInteger(end)) invalidArgs(`Invalid argument "start"/"end": expected integers`);
  if (start < 0 || end > length || start >= end) invalidArgs(`Invalid argument "start"/"end": expected 0 <= start < end <= ${length}`);
  const nextStyle = cloneStyle(style);

  const existing = Array.isArray(node.textRuns) ? node.textRuns : [];
  const runs = existing
    .filter(
      (run) =>
        run &&
        typeof run === "object" &&
        Number.isFinite(run.start) &&
        Number.isFinite(run.end) &&
        run.end > run.start,
    )
    .map((run) => ({
      start: Math.max(0, Math.min(length, Number(run.start))),
      end: Math.max(0, Math.min(length, Number(run.end))),
      style: cloneStyle(run.style),
    }))
    .filter((run) => run.end > run.start);

  if (runs.length === 0 && length > 0) {
    const baseStyle = cloneStyle(node.textStyle ?? node.style ?? {});
    runs.push({ start: 0, end: length, style: baseStyle });
  }

  const boundaries = new Set([0, length, start, end]);
  for (const run of runs) {
    boundaries.add(run.start);
    boundaries.add(run.end);
  }
  const sorted = [...boundaries]
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);

  const nextRuns = [];
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const segStart = sorted[i];
    const segEnd = sorted[i + 1];
    if (segEnd <= segStart) continue;
    let segStyle;
    if (segStart >= start && segEnd <= end) {
      segStyle = nextStyle;
    } else {
      const mid = (segStart + segEnd) / 2;
      const covering = runs.find(
        (run) => mid >= run.start && mid < run.end,
      );
      segStyle = covering ? cloneStyle(covering.style) : cloneStyle({});
    }
    nextRuns.push({ start: segStart, end: segEnd, style: segStyle });
  }

  const merged = [];
  for (const run of nextRuns) {
    if (
      merged.length > 0 &&
      stylesEqual(merged[merged.length - 1].style, run.style)
    ) {
      merged[merged.length - 1].end = run.end;
    } else {
      merged.push({ start: run.start, end: run.end, style: cloneStyle(run.style) });
    }
  }

  return merged.filter((run) => run.end > run.start);
}

function normalizeAnchorFromOp(op) {
  if (op?.point && typeof op.point === "object") {
    return validateAnchor(op.point, "ops[].point");
  }
  if (op?.x !== undefined) requireFinitePathNumber(op.x, "ops[].x");
  if (op?.y !== undefined) requireFinitePathNumber(op.y, "ops[].y");
  const anchor = {
    x: Number.isFinite(Number(op?.x)) ? Number(op.x) : 0,
    y: Number.isFinite(Number(op?.y)) ? Number(op.y) : 0,
  };
  if (op?.in !== undefined) {
    anchor.in = Array.isArray(op.in) ? op.in.slice() : op.in;
  }
  if (op?.out !== undefined) {
    anchor.out = Array.isArray(op.out) ? op.out.slice() : op.out;
  }
  if (op?.close !== undefined) anchor.close = Boolean(op.close);
  if (op?.type !== undefined) anchor.type = op.type;
  return validateAnchor(anchor, "ops[]");
}

function validateHandle(value, field) {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length !== 2 || value.some((entry) => typeof entry !== "number" || !Number.isFinite(entry) || Math.abs(entry) > 100000)) {
    invalidArgs(`Invalid field "${field}": expected null or [finite dx, finite dy] within +/-100000, got ${JSON.stringify(value)}`);
  }
  return value.slice();
}

function requireFinitePathNumber(value, field) {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 100000) {
    invalidArgs(`Invalid field "${field}": expected a finite number within +/-100000, got ${JSON.stringify(value)}`);
  }
  return value;
}

function validateAnchor(anchor, field) {
  if (!anchor || typeof anchor !== "object" || Array.isArray(anchor)) invalidArgs(`Invalid field "${field}": expected an anchor object`);
  anchor = { ...anchor };
  const allowed = ["x", "y", "in", "out", "close", "type", "value"];
  for (const key of Object.keys(anchor)) if (!allowed.includes(key)) invalidArgs(`Invalid field "${field}.${key}": unsupported anchor field`);
  for (const key of ["x", "y"]) {
    if (typeof anchor[key] !== "number" || !Number.isFinite(anchor[key]) || Math.abs(anchor[key]) > 100000) {
      invalidArgs(`Invalid field "${field}.${key}": expected a finite coordinate within +/-100000, got ${JSON.stringify(anchor[key])}`);
    }
  }
  if (anchor.in !== undefined) anchor.in = validateHandle(anchor.in, `${field}.in`);
  if (anchor.out !== undefined) anchor.out = validateHandle(anchor.out, `${field}.out`);
  if (anchor.close !== undefined && typeof anchor.close !== "boolean") invalidArgs(`Invalid field "${field}.close": expected a boolean`);
  if (anchor.type !== undefined && !["corner", "smooth", "symmetric", "auto"].includes(anchor.type)) invalidArgs(`Invalid field "${field}.type": expected corner, smooth, symmetric, or auto`);
  return cloneAnchor(anchor);
}

function setTextRangeStyle(args = {}, context = {}) {
  const editor = requireEditor(context);
  const layerId = requireId(args.layerId);
  const node = requireNode(editor, layerId);
  const style = args.style;
  if (style === null || typeof style !== "object" || Array.isArray(style)) {
    invalidArgs(`Invalid argument "style": expected a plain object, got ${JSON.stringify(style)}`);
  }
  const start = Number(args.start);
  const end = Number(args.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) invalidArgs(`Invalid argument "start"/"end": expected finite numbers, got start=${JSON.stringify(args.start)}, end=${JSON.stringify(args.end)}`);
  if (!Number.isInteger(start) || !Number.isInteger(end)) invalidArgs(`Invalid argument "start"/"end": expected integers, got start=${JSON.stringify(args.start)}, end=${JSON.stringify(args.end)}`);

  const doc = getDocument(editor);
  const textRuns = applyTextRangeStyleToNode(node, start, end, style);

  const nextNode = { ...node, textRuns };
  const nextDoc = {
    ...doc,
    nodes: doc.nodes.map((item) =>
      item.id === layerId ? nextNode : item,
    ),
  };
  commitDocument(editor, nextDoc, "AI: Set text range style");
  return { ok: true, layerId, start, end, style: cloneStyle(style), textRuns };
}

function getPathNodes(args = {}, context = {}) {
  const editor = requireEditor(context);
  const layerId = requireId(args.layerId);
  const doc = getDocument(editor);
  const node = requireNode(editor, layerId);
  const points = Array.isArray(node.points) ? node.points : [];
  return { ok: true, layerId, points };
}

function editPathNodes(args = {}, context = {}) {
  const editor = requireEditor(context);
  const layerId = requireId(args.layerId);
  const ops = args.ops;
  if (!Array.isArray(ops)) invalidArgs(`Invalid argument "ops": expected an array, got ${JSON.stringify(ops)}`);
  const doc = getDocument(editor);
  const node = requireNode(editor, layerId);
  const points = Array.isArray(node.points)
    ? node.points.map((point) => cloneAnchor(point))
    : [];

  for (const op of ops) {
    if (!op || typeof op !== "object") invalidArgs(`Invalid argument "ops[]": expected an object, got ${JSON.stringify(op)}`);
    const kind = op.op;
    switch (kind) {
      case "move": {
        const index = Number(op.index);
        if (!Number.isInteger(index) || index < 0 || index >= points.length) {
          invalidArgs(`Invalid argument "index": expected integer in [0, ${points.length}), got ${JSON.stringify(op.index)}`);
        }
        const point = points[index];
        if (op.point && typeof op.point === "object") {
          const next = normalizeAnchorFromOp(op);
          if (Number.isFinite(next.x)) point.x = next.x;
          if (Number.isFinite(next.y)) point.y = next.y;
        } else {
          const hasX = Number.isFinite(Number(op.x));
          const hasY = Number.isFinite(Number(op.y));
          const hasDx = Number.isFinite(Number(op.dx));
          const hasDy = Number.isFinite(Number(op.dy));
          if (!hasX && !hasY && !hasDx && !hasDy) {
            invalidArgs(`Invalid argument "ops[].x"/"ops[].y"/"ops[].dx"/"ops[].dy": move needs at least one finite coordinate or delta, got ${JSON.stringify(op)}`);
          }
          if (hasX) point.x = Number(op.x);
          if (hasY) point.y = Number(op.y);
          if (hasDx) point.x += Number(op.dx);
          if (hasDy) point.y += Number(op.dy);
        }
        break;
      }
      case "insert":
      case "add": {
        let index = op.index;
        if (index === undefined) index = points.length;
        index = Number(index);
        if (!Number.isInteger(index) || index < 0 || index > points.length) {
          invalidArgs(`Invalid argument "index": expected integer in [0, ${points.length}], got ${JSON.stringify(op.index)}`);
        }
        const anchor = normalizeAnchorFromOp(op);
        if (!op.point && (!Number.isFinite(Number(op.x)) || !Number.isFinite(Number(op.y)))) {
          invalidArgs(`Invalid argument "ops[].x"/"ops[].y": insert needs finite coordinates or a point object, got ${JSON.stringify(op)}`);
        }
        points.splice(index, 0, anchor);
        break;
      }
      case "delete":
      case "remove": {
        if (Array.isArray(op.indices)) {
          const indices = op.indices
            .map((value) => Number(value))
            .sort((a, b) => b - a);
          for (const index of indices) {
            if (!Number.isInteger(index) || index < 0 || index >= points.length) {
              invalidArgs(`Invalid argument "indices": expected integers in [0, ${points.length}), got ${JSON.stringify(index)}`);
            }
            points.splice(index, 1);
          }
        } else {
          const index = Number(op.index);
          if (!Number.isInteger(index) || index < 0 || index >= points.length) {
            invalidArgs(`Invalid argument "index": expected integer in [0, ${points.length}), got ${JSON.stringify(op.index)}`);
          }
          points.splice(index, 1);
        }
        break;
      }
      case "setHandles": {
        const index = Number(op.index);
        if (!Number.isInteger(index) || index < 0 || index >= points.length) {
          invalidArgs(`Invalid argument "index": expected integer in [0, ${points.length}), got ${JSON.stringify(op.index)}`);
        }
        const point = points[index];
        if (op.handles === undefined && op.in === undefined && op.out === undefined) {
          invalidArgs(`Invalid argument "ops[].handles": setHandles needs a handles object or in/out values, got ${JSON.stringify(op)}`);
        }
        if (op.handles !== undefined && (!op.handles || typeof op.handles !== "object" || Array.isArray(op.handles))) {
          invalidArgs(`Invalid argument "ops[].handles": expected a plain object, got ${JSON.stringify(op.handles)}`);
        }
        if (op.handles && Object.keys(op.handles).some((key) => !["in", "out"].includes(key))) invalidArgs(`Invalid field "ops[].handles": only in and out are supported`);
        if (op.handles && typeof op.handles === "object") {
          if (op.handles.in !== undefined) {
            point.in = validateHandle(op.handles.in, "ops[].handles.in");
          }
          if (op.handles.out !== undefined) {
            point.out = validateHandle(op.handles.out, "ops[].handles.out");
          }
        }
        if (op.in !== undefined) {
          point.in = validateHandle(op.in, "ops[].in");
        }
        if (op.out !== undefined) {
          point.out = validateHandle(op.out, "ops[].out");
        }
        break;
      }
      case "setType": {
        const index = Number(op.index);
        if (!Number.isInteger(index) || index < 0 || index >= points.length) {
          invalidArgs(`Invalid argument "index": expected integer in [0, ${points.length}), got ${JSON.stringify(op.index)}`);
        }
        const point = points[index];
        if (op.type === undefined && op.close === undefined && op.value === undefined) {
          invalidArgs(`Invalid argument "ops[].type"/"ops[].close"/"ops[].value": setType needs one of them, got ${JSON.stringify(op)}`);
        }
        if (op.type !== undefined) {
          if (!["corner", "smooth", "symmetric", "auto"].includes(op.type)) invalidArgs(`Invalid field "ops[].type": expected corner, smooth, symmetric, or auto`);
          point.type = op.type;
        }
        if (op.close !== undefined) {
          if (typeof op.close !== "boolean") invalidArgs(`Invalid field "ops[].close": expected a boolean`);
          point.close = op.close;
        }
        if (op.value !== undefined) {
          if (typeof op.value !== "string" && typeof op.value !== "number") invalidArgs(`Invalid field "ops[].value": expected a string or finite number`);
          if (typeof op.value === "number" && !Number.isFinite(op.value)) invalidArgs(`Invalid field "ops[].value": expected a finite number`);
          point.value = op.value;
        }
        break;
      }
      default:
        invalidArgs(`Invalid argument "op": expected one of move, insert, add, delete, remove, setHandles, setType, got ${JSON.stringify(op.op)}`);
    }
  }

  const nextNode = { ...node, points };
  const nextDoc = {
    ...doc,
    nodes: getDocument(editor).nodes.map((item) =>
      item.id === layerId ? nextNode : item,
    ),
  };
  commitDocument(editor, nextDoc, "AI: Edit path nodes");
  return { ok: true, layerId, points: points.map((point) => cloneAnchor(point)) };
}

export const TEXT_PATH_TOOL_SCHEMAS = Object.freeze([
  {
    type: "function",
    function: {
      name: "set_text_range_style",
      description:
        "Apply a style to a character range [start, end) of a text layer, splitting and merging " +
        "text runs. start/end are integer character offsets with 0 <= start < end <= text length. " +
        "style is a partial typography object, e.g. { fontWeight: 'bold', color: '#ff0000' }.",
      parameters: {
        type: "object",
        properties: {
          layerId: { type: "string", description: "Text layer id." },
          start: { type: "number", description: "First character offset (inclusive)." },
          end: { type: "number", description: "End character offset (exclusive)." },
          style: {
            type: "object",
            description: "Partial text style applied to the range, e.g. { fontWeight, fontSize, color }.",
          },
        },
        required: ["layerId", "start", "end", "style"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_path_nodes",
      description:
        "Read a path layer's anchors and handles. Each point has x, y plus optional in/out " +
        "handle arrays ([dx, dy]) and close/type flags.",
      parameters: {
        type: "object",
        properties: {
          layerId: { type: "string", description: "Path layer id." },
        },
        required: ["layerId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "edit_path_nodes",
      description:
        "Edit a path layer's anchors and handles with a list of operations applied in order. " +
        "move uses index plus x/y (absolute) or dx/dy (delta); insert/add takes index and x/y " +
        "or point; delete/remove takes index or indices; setHandles takes index and handles " +
        "{ in?, out? } or top-level in/out; setType takes index and type/close/value.",
      parameters: {
        type: "object",
        properties: {
          layerId: { type: "string", description: "Path layer id." },
          ops: {
            type: "array",
            description: "Operations applied in order.",
            items: {
              type: "object",
              properties: {
                op: {
                  type: "string",
                  enum: ["move", "insert", "add", "delete", "remove", "setHandles", "setType"],
                  description: "Operation kind.",
                },
                index: { type: "number", description: "Zero-based anchor index." },
                indices: {
                  type: "array",
                  items: { type: "number" },
                  description: "Anchor indices for delete/remove.",
                },
                x: { type: "number", description: "Absolute x or new anchor x." },
                y: { type: "number", description: "Absolute y or new anchor y." },
                dx: { type: "number", description: "Relative x delta for move." },
                dy: { type: "number", description: "Relative y delta for move." },
                point: {
                  type: "object",
                  description: "Full anchor object for move/insert, e.g. { x, y, in?, out?, close? }.",
                },
                in: {
                  description: "Incoming bezier handle as [dx, dy] (or null).",
                  anyOf: [{ type: "array", items: { type: "number" } }, { type: "null" }],
                },
                out: {
                  description: "Outgoing bezier handle as [dx, dy] (or null).",
                  anyOf: [{ type: "array", items: { type: "number" } }, { type: "null" }],
                },
                handles: {
                  type: "object",
                  description: "Handle patch for setHandles: { in?, out? }.",
                },
                type: { description: "Anchor type for setType." },
                close: { type: "boolean", description: "Close/open flag for setType." },
              },
              required: ["op"],
            },
          },
        },
        required: ["layerId", "ops"],
      },
    },
  },
]);

export const TEXT_PATH_TOOL_EXECUTORS = Object.freeze({
  set_text_range_style: setTextRangeStyle,
  get_path_nodes: getPathNodes,
  edit_path_nodes: editPathNodes,
});
