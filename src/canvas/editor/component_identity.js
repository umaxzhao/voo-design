// Legacy component sheets stored the diamond in the frame name.
export function isComponentSheet(node) {
  return node != null && node.kind !== "canvasInstance" &&
    (node.isComponentSet === true || node.isComponent === true ||
      ((node.isFrame || node.frame) && /^◇\s+Components$/i.test(node.name)));
}

export function isComponentObject(node) {
  return node?.kind === "canvasInstance" || isComponentSheet(node);
}
