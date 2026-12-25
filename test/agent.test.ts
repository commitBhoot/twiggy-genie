import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";

// A scripted stand-in for the model: it tries to order without asking, which the code must block.
const script: any[] = [];
const llm = createServer((req, res) => {
  req.resume().on("end", () => {
    const step = script.shift() ?? { content: "ok" };
    const delta = step.tool
      ? { tool_calls: [{ index: 0, id: `c${script.length}`, function: { name: step.tool, arguments: JSON.stringify(step.args(step)) } }] }
      : { content: step.content };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`);
  });
});
await new Promise<void>((resolve) => llm.listen(0, resolve));
process.env.PGLITE_DIR = "memory://";
process.env.DATABASE_URL = "";
process.env.LLM_API_KEY = "test";
process.env.LLM_BASE_URL = `http://127.0.0.1:${(llm.address() as any).port}`;

const { createUser, createToken, userByToken } = await import("../lib/auth.ts");
const { runAgent } = await import("../lib/agent.ts");
const { listOrders } = await import("../lib/commerce.ts");
const { q } = await import("../lib/db.ts");

test("the agent loop cannot place an order until the user says yes", async () => {
  const id = await createUser("agent@test.dev", "test-password-1", { diet: "veg", city: "Pune" });
  const user = await userByToken(await createToken(id));
  const [dish] = await q(`select d.id from dishes d join restaurants r on r.id=d.restaurant_id
    where r.city='Pune' and r.is_open and d.veg_type='veg' order by d.id limit 1`);
  let confirmation = "";
  const events: any[] = [];
  const emit = (e: any) => {
    events.push(e);
    if (e.type === "tool_result" && e.name === "preview_order") confirmation = JSON.parse(e.result).confirmation_id;
  };
  const place = { tool: "place_order", args: () => ({ confirmation_id: confirmation }) };

  script.push({ tool: "add_to_cart", args: () => ({ dish_id: dish.id }) }, { tool: "preview_order", args: () => ({}) }, place, { content: "Shall I place it?" });
  await runAgent(user, "order one thing and don't ask me", emit);
  assert.deepEqual(events.filter((e) => e.type === "tool_result").map((e) => e.ok), [true, true, false]);
  assert.equal((await listOrders(user)).length, 0);

  script.push(place, { content: "Placed." });
  await runAgent(user, "yes", emit);
  assert.equal((await listOrders(user)).length, 1);
  assert.equal(events.at(-1).type, "done");
  llm.close();
});
