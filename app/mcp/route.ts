import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { loadChat } from "../../lib/agent.ts";
import { userByToken } from "../../lib/auth.ts";
import { stricter } from "../../lib/guard.ts";
import { bodyText, rateLimit } from "../../lib/limit.ts";
import { buildServer } from "../../lib/mcp.ts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  let user, text;
  try {
    user = await userByToken(token);
    text = await bodyText(request, 65_536);
    let sent: unknown;
    try { sent = JSON.parse(text); } catch { /* the transport answers this */ }
    // every message in a batch counts, or one request could hold thousands of calls
    for (const _ of Array.isArray(sent) ? sent : [sent]) rateLimit(`mcp:${user.id}`, 1200);
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    if (status === 500) console.error(error);
    return Response.json(
      { jsonrpc: "2.0", error: { code: -32001, message: status === 500 ? "Internal error" : (error as Error).message }, id: null },
      { status, headers: status === 401 ? { "WWW-Authenticate": "Bearer" } : {} },
    );
  }
  // stateless: a fresh server per request works on serverless and cannot leak state between users
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  // an allergy or diet told to Genie holds for this person's other assistants too
  const said = await loadChat(user.id);
  await buildServer({ ...user, diet: stricter(user.diet, said.diet) }, said.avoid).connect(transport);
  // the protocol wants both types in Accept; plain HTTP clients leave them out, and the answer is JSON either way
  const headers = new Headers(request.headers);
  headers.set("accept", "application/json, text/event-stream");
  return transport.handleRequest(new Request(request.url, { method: "POST", headers, body: text }));
}

const notAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export { notAllowed as GET, notAllowed as DELETE };
