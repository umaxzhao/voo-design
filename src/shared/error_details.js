/** Message, JS stack and React component stack in one copyable block. */
export function formatBoundaryDetails(error, errorInfo) {
  return [
    error?.message || String(error ?? ""),
    error?.stack || "",
    errorInfo?.componentStack || "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
