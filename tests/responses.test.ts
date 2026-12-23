import { describe, expect, it } from "vitest";
import { asResponse, chatRequest, responseEvents } from "../lib/responses";

const model = "poolside/laguna-xs-2.1";
const shell = { type: "function", name: "shell_command", parameters: { type: "object" } };

describe("Responses API translation", () => {
  it("replays the tool call and its output when Codex sends the next turn", () => {
    const { payload } = chatRequest({ model, store: false, tools: [shell], input: [
      { role: "user", content: [{ type: "input_text", text: "Use the shell." }] },
      { type: "reasoning", summary: [] },
      { type: "function_call", name: shell.name, call_id: "call_1", arguments: '{"command":"echo OK"}' },
      { type: "function_call_output", call_id: "call_1", output: "OK" },
    ] });
    expect(payload.messages).toEqual([
      { role: "user", content: "Use the shell." },
      { role: "assistant", content: null, tool_calls: [
        { type: "function", function: { name: shell.name, arguments: '{"command":"echo OK"}' }, id: "call_1" },
      ] },
      { role: "tool", content: "OK", tool_call_id: "call_1" },
    ]);
  });

  it("completes a tool turn with the same call ID and usage", () => {
    const request = chatRequest({ model, tools: [shell], input: "Use the shell." });
    const response = asResponse({ choices: [{ message: { tool_calls: [
      { type: "function", id: "call_1", function: { name: shell.name, arguments: "{}" } },
    ] } }], usage: { prompt_tokens: 31, completion_tokens: 5 } }, request);
    expect(response.output[0]).toMatchObject({ call_id: "call_1", type: "function_call", name: shell.name });
    expect(response.usage.total_tokens).toBe(36);
    const events = responseEvents(response);
    expect(events).toContain("event: response.function_call_arguments.delta");
    expect(events).toContain("event: response.output_item.done");
    expect(events).toContain("event: response.completed");
  });

  it("does not silently accept stateful requests or image input", () => {
    expect(() => chatRequest({ model, input: "hello", previous_response_id: "resp_1" })).toThrow();
    expect(() => chatRequest({ model, input: [{ role: "user", content: [{ type: "input_image" }] }] })).toThrow();
  });
});
