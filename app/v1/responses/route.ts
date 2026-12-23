import { NextRequest } from "next/server";
import { asResponse, chatRequest, responseEvents } from "../../../lib/responses";
import { POST as chatCompletion } from "../chat/completions/route";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let parsed: ReturnType<typeof chatRequest>;
  let stream: boolean;
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Expected a JSON object.");
    parsed = chatRequest(body);
    stream = body.stream === true;
  } catch (error) {
    return Response.json({ error: {
      type: "invalid_request_error", message: error instanceof Error ? error.message : "Invalid request.",
    } }, { status: 400 });
  }

  // Use the same credential, spending policy and receipts as Chat Completions.
  const chat = await chatCompletion(new NextRequest(req.url, {
    method: "POST",
    headers: req.headers,
    body: JSON.stringify(parsed.payload),
    signal: req.signal,
  }));
  if (!chat.ok) return chat;
  const headers = new Headers(chat.headers);
  headers.delete("content-type");
  try {
    const result = asResponse(await chat.json(), parsed);
    if (!stream) return Response.json(result, { headers });
    headers.set("content-type", "text/event-stream; charset=utf-8");
    headers.set("cache-control", "no-cache, no-transform");
    return new Response(responseEvents(result), { headers });
  } catch {
    return Response.json({ error: {
      type: "server_error", message: "The upstream response could not be translated.",
    } }, { status: 502, headers });
  }
}
