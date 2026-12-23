import { randomUUID } from "node:crypto";

type Item = Record<string, unknown> & { type?: string };
type FunctionTool = { type: "function"; function: { name: string; description?: unknown; parameters?: unknown; strict?: unknown } };
type ChatTurn = { role: string; content?: string | null; tool_call_id?: string; tool_calls?: ChatToolCall[] };
type ChatToolCall = { type: "function"; id: string; function: { name: string; arguments: string } };
type Reply = {
  model?: string;
  choices?: { message: { content?: string | null; tool_calls?: ChatToolCall[] }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number }; completion_tokens_details?: { reasoning_tokens?: number } };
};

const customToolSchema = { type: "object", properties: { input: { type: "string" } }, required: ["input"], additionalProperties: false };
const newId = (prefix: string) => prefix + "_" + randomUUID().replaceAll("-", "");

function asItem(value: unknown): Item {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object.");
  return value as Item;
}

function textContent(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) throw new Error("Expected text content.");
  return value.map((raw) => {
    const part = asItem(raw);
    if (["input_text", "output_text", "text"].includes(part.type ?? "") && typeof part.text === "string") return part.text;
    if (part.type === "refusal" && typeof part.refusal === "string") return part.refusal;
    throw new Error("Only text input and text tool results are supported.");
  }).join("\n");
}

export function chatRequest(body: Item) {
  if (body.previous_response_id != null || body.conversation != null || body.store === true || body.background === true) {
    throw new Error("Send the conversation in input with store set to false.");
  }
  if (typeof body.model !== "string" || !body.model.trim()) throw new Error("model is required.");
  const messages: ChatTurn[] = [];
  const customTools = new Set<string>();
  const tools: FunctionTool[] = [];
  const names = new Map<string, { name: string; namespace?: string }>();

  function addTool(spec: Item, namespace?: string) {
    const { name, description, parameters, strict } = spec;
    if (typeof name !== "string" || !name) throw new Error("Each tool needs a name.");
    const wireName = namespace ? namespace + "__" + name : name;
    if (names.has(wireName)) throw new Error("Duplicate tool name: " + wireName);
    names.set(wireName, { name, namespace });
    if (spec.type === "custom") customTools.add(wireName);
    tools.push({ type: "function", function: {
      name: wireName,
      description,
      parameters: spec.type === "custom" ? customToolSchema : parameters,
      strict: spec.type === "custom" ? undefined : strict,
    } });
  }

  if (Array.isArray(body.tools)) {
    for (const value of body.tools) {
      const tool = asItem(value);
      if (tool.type === "function" || tool.type === "custom") addTool(tool);
      else if (tool.type === "namespace" && typeof tool.name === "string" && Array.isArray(tool.tools)) {
        for (const child of tool.tools) addTool(asItem(child), tool.name);
      }
      // Hosted tools are supplied by the client environment and do not run in Darcy.
    }
  }

  if (typeof body.instructions === "string" && body.instructions.trim()) {
    messages.push({ role: "system", content: body.instructions });
  }
  const input = typeof body.input === "string" ? [{ role: "user", content: body.input }] : body.input;
  if (!Array.isArray(input) || !input.length) throw new Error("input must contain at least one item.");
  for (const raw of input) {
    const item = asItem(raw);
    if (item.type === "reasoning") continue;
    if (item.type === "function_call" || item.type === "custom_tool_call") {
      if (typeof item.call_id !== "string" || typeof item.name !== "string") throw new Error("Tool calls need a name and call ID.");
      const name = typeof item.namespace === "string" ? item.namespace + "__" + item.name : item.name;
      const args = item.type === "custom_tool_call" ? JSON.stringify({ input: item.input }) : item.arguments;
      if (typeof args !== "string") throw new Error("Invalid tool arguments.");
      const call: ChatToolCall = { type: "function", id: item.call_id, function: { name, arguments: args } };
      const last = messages.at(-1);
      if (last?.role === "assistant") (last.tool_calls ??= []).push(call);
      else messages.push({ role: "assistant", content: null, tool_calls: [call] });
    } else if (item.type === "function_call_output" || item.type === "custom_tool_call_output") {
      if (typeof item.call_id !== "string") throw new Error("Tool results need a call ID.");
      messages.push({ role: "tool", tool_call_id: item.call_id, content: textContent(item.output) });
    } else if ((!item.type || item.type === "message") && typeof item.role === "string" &&
      ["user", "system", "developer", "assistant"].includes(item.role)) {
      messages.push({ role: item.role === "developer" ? "system" : item.role, content: textContent(item.content) });
    } else {
      throw new Error("Unsupported input item: " + item.type);
    }
  }
  if (messages.length === 0) throw new Error("input must contain a message or tool result.");
  let choice = body.tool_choice;
  if (choice && typeof choice === "object") {
    const selected = asItem(choice);
    choice = { type: "function", function: { name: selected.name } };
    if ((selected.type !== "function" && selected.type !== "custom") || typeof selected.name !== "string" || !names.has(selected.name)) {
      throw new Error("Unsupported tool choice.");
    }
  } else if (choice !== undefined && !["auto", "none", "required"].includes(String(choice))) {
    throw new Error("Unsupported tool choice.");
  }
  if (choice === "required" && !tools.length) throw new Error("No supported tools were supplied.");
  const maxTokens = body.max_output_tokens ?? 2048;
  if (typeof maxTokens !== "number" || !Number.isSafeInteger(maxTokens) || maxTokens < 1) {
    throw new Error("max_output_tokens must be a positive integer.");
  }
  return { names, customTools, payload: {
    model: body.model, messages, tools, tool_choice: choice,
    max_tokens: maxTokens, temperature: body.temperature, stream: false,
  } };
}

export function asResponse(reply: Reply, request: ReturnType<typeof chatRequest>) {
  const choice = reply.choices?.[0];
  if (!choice?.message) throw new Error("The upstream model returned no message.");
  const output: Record<string, unknown>[] = [];
  const incomplete = choice.finish_reason === "length" || choice.finish_reason === "content_filter";
  if (choice.message.content) output.push({
    type: "message", id: newId("msg"), role: "assistant", status: incomplete ? "incomplete" : "completed",
    content: [{ type: "output_text", text: choice.message.content, annotations: [] }],
  });
  for (const call of choice.message.tool_calls ?? []) {
    const name = request.names.get(call.function.name);
    if (!name) continue;
    const common = { call_id: call.id, ...name, status: "completed" };
    if (request.customTools.has(call.function.name)) {
      const parsed = JSON.parse(call.function.arguments);
      if (typeof parsed.input !== "string") throw new Error("Invalid custom tool input.");
      output.push({ ...common, id: newId("ctc"), type: "custom_tool_call", input: parsed.input });
    } else {
      output.push({ ...common, id: newId("fc"), type: "function_call", arguments: call.function.arguments });
    }
  }
  const input = reply.usage?.prompt_tokens ?? 0;
  const generated = reply.usage?.completion_tokens ?? 0;
  return {
    id: newId("resp"), object: "response", created_at: Math.floor(Date.now() / 1000),
    model: reply.model || request.payload.model, status: incomplete ? "incomplete" : "completed",
    error: null, incomplete_details: incomplete ? {
      reason: choice.finish_reason === "length" ? "max_output_tokens" : "content_filter",
    } : null,
    output,
    usage: {
      input_tokens: input, input_tokens_details: { cached_tokens: reply.usage?.prompt_tokens_details?.cached_tokens ?? 0 },
      output_tokens: generated, output_tokens_details: { reasoning_tokens: reply.usage?.completion_tokens_details?.reasoning_tokens ?? 0 },
      total_tokens: input + generated,
    },
  };
}

export function responseEvents(response: ReturnType<typeof asResponse>) {
  let sequence = 0;
  const frames: string[] = [];
  function emit(type: string, data: Record<string, unknown>) {
    const payload = { type, sequence_number: sequence++, ...data };
    frames.push("event: " + type + "\ndata: " + JSON.stringify(payload) + "\n\n");
  }
  const pending = { ...response, status: "in_progress", output: [], usage: null, incomplete_details: null };
  emit("response.created", { response: pending });
  emit("response.in_progress", { response: pending });
  response.output.forEach((item, index) => {
    const info = { item_id: item.id, output_index: index };
    const initial: Record<string, unknown> = { ...item, status: "in_progress" };
    if (item.type === "message") initial.content = [];
    if (item.type === "function_call") initial.arguments = "";
    if (item.type === "custom_tool_call") initial.input = "";
    emit("response.output_item.added", { output_index: index, item: initial });
    if (item.type === "message") {
      const [part] = item.content as { type: string; text: string; annotations: unknown[] }[];
      const content = { ...info, content_index: 0 };
      emit("response.content_part.added", { ...content, part: { ...part, text: "" } });
      emit("response.output_text.delta", { ...content, delta: part.text, logprobs: [] });
      emit("response.output_text.done", { ...content, text: part.text, logprobs: [] });
      emit("response.content_part.done", { ...content, part });
    } else if (item.type === "function_call") {
      emit("response.function_call_arguments.delta", { ...info, delta: item.arguments });
      emit("response.function_call_arguments.done", { ...info, arguments: item.arguments, name: item.name });
    } else if (item.type === "custom_tool_call") {
      emit("response.custom_tool_call_input.delta", { ...info, delta: item.input });
      emit("response.custom_tool_call_input.done", { ...info, input: item.input });
    }
    emit("response.output_item.done", { output_index: index, item });
  });
  emit("response." + response.status, { response });
  return frames.join("");
}
