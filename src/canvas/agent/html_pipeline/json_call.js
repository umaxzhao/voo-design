export class JsonCallError extends Error {
  constructor(trace) { super('Model returned invalid JSON after one retry'); this.name = 'JsonCallError'; this.code = 'htmlPipelineJson'; this.trace = trace; }
}
export function stripFences(raw) {
  let text = String(raw ?? '')
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .trim();
  const fenced = text.match(/```(?:json|html)?\s*([\s\S]*?)```/i);
  if (fenced) {
    text = fenced[1].trim();
  } else {
    text = text.replace(/^```(?:json|html)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  const htmlEnd = text.search(/<\/html>/i);
  if (htmlEnd !== -1) {
    const htmlStart = text.search(/<!doctype\s+html|<html/i);
    text = text.slice(htmlStart >= 0 ? htmlStart : 0, htmlEnd + '</html>'.length).trim();
  }
  return text;
}
function parseJsonLoose(raw) {
  const cleaned = stripFences(raw);
  try {
    return JSON.parse(cleaned);
  } catch (firstErr) {
    const firstObj = cleaned.indexOf('{');
    const lastObj = cleaned.lastIndexOf('}');
    if (firstObj !== -1 && lastObj > firstObj) {
      try { return JSON.parse(cleaned.slice(firstObj, lastObj + 1)); } catch {}
    }
    const firstArr = cleaned.indexOf('[');
    const lastArr = cleaned.lastIndexOf(']');
    if (firstArr !== -1 && lastArr > firstArr) {
      try { return JSON.parse(cleaned.slice(firstArr, lastArr + 1)); } catch {}
    }
    throw firstErr;
  }
}
export async function callJson({ streamStep, config, system, user, validate, signal }) {
  const messages = [{ role: 'system', content: `${system}\nReturn ONLY JSON. No markdown, prose, tools, or comments. Follow the requested schema exactly.` }, { role: 'user', content: user }];
  const trace = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    signal?.throwIfAborted();
    const prompt = structuredClone(messages);
    const { text: raw } = await streamStep({ config, messages, tools: [], signal });
    let result;
    try { const value = parseJsonLoose(raw); result = validate ? validate(value) : { ok: true, value, errors: [] }; }
    catch (error) { result = { ok: false, errors: [error.message] }; }
    trace.push({ prompt, raw, errors: result.errors ?? [] });
    if (result.ok) return { value: result.value, trace };
    messages.push({ role: 'assistant', content: raw }, { role: 'user', content: `Correct these errors and return the entire JSON again:\n${JSON.stringify(result.errors)}` });
  }
  throw new JsonCallError(trace);
}
