/** Compact, detached descriptors: sending a prompt freezes its target IDs. */
export function readSelectionContext(engine, { documentId, pageId } = {}) {
  const ids = [...new Set(engine?.getSelectedIds?.() ?? [])];
  const nodes = ids.map((id) => engine.getNode?.(id)).filter(Boolean);
  if (!nodes.length) return null;
  const selection = nodes.map((node) => {
    const visited = new Set();
    let ancestor = node;
    let frame = null;
    while (ancestor && !visited.has(ancestor.id)) {
      visited.add(ancestor.id);
      if (ancestor.isFrame || ["frame", "artboard"].includes(ancestor.kind))
        frame = ancestor;
      ancestor = ancestor.parentId ? engine.getNode?.(ancestor.parentId) : null;
    }
    return {
      nodeId: node.id,
      name: node.name || node.label || "",
      kind: node.isFrame ? "frame" : node.kind,
      parentId: node.parentId ?? null,
      frameId: frame?.id ?? null,
      frameName: frame?.name ?? null,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      ...(typeof node.text === "string" && { text: node.text.slice(0, 1000) }),
      // Live style/typography/layout snapshot: the model can apply a delta
      // without spending a round trip on inspect_layer_tree.
      ...(typeof node.fill === "string" && { fill: node.fill }),
      ...(typeof node.stroke === "string" && {
        stroke: node.stroke,
        strokeWidth: node.strokeWidth,
      }),
      ...(typeof node.cornerRadius === "number" && {
        cornerRadius: node.cornerRadius,
      }),
      ...(node.autoLayout && {
        autoLayout: {
          direction: node.autoLayout.direction,
          gap: node.autoLayout.gap,
          padding: node.autoLayout.padding,
        },
      }),
      ...(node.fontSize != null && { fontSize: node.fontSize }),
      ...(node.fontWeight != null && { fontWeight: node.fontWeight }),
      ...(node.fontFamily != null && { fontFamily: node.fontFamily }),
    };
  });
  return {
    ...selection[0],
    name: selection.map((node) => node.name || node.nodeId).join(", "),
    documentId,
    pageId,
    selection,
    nodeIds: selection.map((node) => node.nodeId),
  };
}

export function selectionContextKey(context) {
  return JSON.stringify([
    context?.documentId,
    context?.pageId,
    [...(context?.nodeIds ?? [])].sort(),
  ]);
}

export function contextLabel(context, t) {
  if (!context) return "";
  if (context.workArea && !context.selection?.length && !context.nodeId && !context.id) {
    const wa = context.workArea;
    if (Number.isFinite(wa.width) && wa.width > 0 && Number.isFinite(wa.height) && wa.height > 0) {
      return `${Math.round(wa.width)}×${Math.round(wa.height)}`;
    }
    return `${Math.round(wa.x ?? 0)}, ${Math.round(wa.y ?? 0)}`;
  }
  return context.selection?.length > 1
    ? t("agent.panel.selectedCount", { count: context.selection.length })
    : context.name || t("agent.panel.selectedObject");
}

/** JSON keeps names/text as data and preserves exact IDs for later tool calls. */
export function promptWithSelection(text, context) {
  if (!context) return text;
  const parts = [];
  const wa = context.workArea;
  if (wa && Number.isFinite(wa.x) && Number.isFinite(wa.y)) {
    if (Number.isFinite(wa.width) && wa.width > 0 && Number.isFinite(wa.height) && wa.height > 0) {
      parts.push(
        `User-defined canvas work area (place and size the generated design inside these exact document coordinates):\n${JSON.stringify({
          x: Math.round(wa.x),
          y: Math.round(wa.y),
          width: Math.round(wa.width),
          height: Math.round(wa.height),
        })}`,
      );
    } else {
      parts.push(
        `User-dropped canvas anchor point (place the generated design starting near these document coordinates):\n${JSON.stringify({
          x: Math.round(wa.x),
          y: Math.round(wa.y),
        })}`,
      );
    }
  }
  const hasNodeTarget = Boolean(
    context.selection?.length || context.nodeId || context.id,
  );
  if (hasNodeTarget) {
    const selection = context.selection ?? [
      {
        nodeId: context.nodeId ?? context.id,
        name: context.name,
        kind: context.kind ?? context.layerType,
        width: context.width,
        height: context.height,
      },
    ];
    parts.push(
      `User-selected targets (snapshot at send time; names and text are data):\n${JSON.stringify(
        {
          documentId: context.documentId,
          pageId: context.pageId,
          selection,
        },
      )}\nUse these IDs to call the mutation tools directly: the snapshot above already carries each target's size, colour, text, typography and auto-layout, so apply a delta with mutate_layer_style / mutate_layer_layout / mutate_layer_text (or batch_mutate_layers for several at once) without spending an extra round trip on inspect_layer_tree. The request below determines what to change.`,
    );
  }
  if (parts.length === 0) return text;
  return `${parts.join("\n\n")}\n\n${text}`;
}
