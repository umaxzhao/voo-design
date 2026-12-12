/**
 * Deterministic offline stand-in for the model stream.
 *
 * The real prompt builders in `src/canvas/agent/html_pipeline/` call a
 * `streamStep` function. This module supplies a scripted one so those builders
 * run unchanged without a model, a network, credentials or a browser. Every
 * call is recorded (system prompt, user content, tool names) for later checks.
 */
export function createScriptedModel(script) {
  const calls = [];
  const streamStep = async (request = {}) => {
    const index = calls.length;
    const messages = request.messages ?? [];
    calls.push({
      index,
      system: messages[0]?.content ?? '',
      user: messages[1]?.content ?? '',
      tools: (request.tools ?? []).map(tool => tool?.name ?? tool?.function?.name).filter(Boolean),
    });
    const reply = typeof script === 'function' ? script(index, request) : script[index];
    if (reply === undefined || reply === null) throw new Error(`scripted model has no reply for call ${index}`);
    return typeof reply === 'string' ? { text: reply } : reply;
  };
  return {
    streamStep,
    calls,
    get callCount() {
      return calls.length;
    },
  };
}
