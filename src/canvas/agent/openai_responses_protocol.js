function responseContent(content, role) {
  if (!Array.isArray(content)) return content;
  return content.flatMap((part) => {
    if (part.type === "text") {
      return [{ type: role === "assistant" ? "output_text" : "input_text", text: part.text }];
    }
    if (part.type === "image_url" && role === "user") {
      return [{ type: "input_image", image_url: part.image_url.url, detail: part.image_url.detail || "auto" }];
    }
    return [];
  });
}

export function buildOpenAIResponsesBody(model, messages, tools) {
  const input = [];
  for (const message of messages) {
    const { role, content } = message;
    if (role === "tool") {
      input.push({
        type: "function_call_output",
        call_id: message.tool_call_id,
        output: typeof content === "string" ? content : JSON.stringify(content),
      });
      continue;
    }
    if (content?.length) input.push({ role, content: responseContent(content, role) });
    for (const call of message.tool_calls ?? []) {
      input.push({
        type: "function_call",
        call_id: call.id,
        name: call.function.name,
        arguments: call.function.arguments || "{}",
      });
    }
  }
  const functions = (tools ?? []).filter((tool) => tool.type === "function")
    .map((tool) => ({ ...tool.function, type: "function", strict: tool.function.strict ?? false }));
  return { model, input, tools: functions, stream: true, store: false };
}

export function openAIResponsesDelta(event) {
  if (event.type === "response.output_text.delta") return { content: event.delta };
  if (event.type === "response.output_item.done" && event.item?.type === "function_call") {
    return {
      tool_calls: [{
        index: event.output_index,
        id: event.item.call_id,
        function: { name: event.item.name, arguments: event.item.arguments },
      }],
    };
  }
  if (event.type === "error" || event.type === "response.failed" || event.type === "response.incomplete") {
    const error = event.error ?? event.response?.error;
    const reason = error?.message ?? event.message ?? event.response?.incomplete_details?.reason ?? event.type;
    throw Object.assign(new Error(reason), { code: "agentHttpError" });
  }
  return null;
}
