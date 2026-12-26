// Breaks a running app on purpose and checks the database afterwards: no lost, double, wrong or unapproved orders.
// DATABASE_URL=postgres://... DB_STOP="..." DB_START="..." node scripts/failures.ts [url,url]   (needs `npm run build` first)
// The two urls (default http://127.0.0.1:3012,http://127.0.0.1:3013) must be free local ports: this script starts, kills and restarts both servers itself.
// DB_STOP and DB_START are shell commands that stop and start Postgres, best without a clean shutdown, e.g. "pg_ctl -D dir -m immediate stop".
// Use a throwaway local database: its connections are cut, its tables locked and Postgres itself is stopped.
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

const bases = (process.argv[2] ?? "http://127.0.0.1:3012,http://127.0.0.1:3013").split(",");
const { DATABASE_URL = "", DB_STOP = "", DB_START = "" } = process.env;
const must = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
must(DATABASE_URL && DB_STOP && DB_START, "set DATABASE_URL, DB_STOP and DB_START");
for (const url of [DATABASE_URL, ...bases]) must(["localhost", "127.0.0.1"].includes(new URL(url).hostname), "only for a local test database and local servers");

const sleep = (ms: number) => new Promise((go) => setTimeout(go, ms));
const times = <T>(n: number, run: (i: number) => Promise<T>) => Promise.all(Array.from({ length: n }, (_, i) => run(i)));
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const p95 = (list: number[]) => seconds(list.sort((a, b) => a - b)[Math.floor(list.length * 0.95)] ?? 0);
async function until(ok: () => unknown, what: string, ms = 60_000) {
  for (const end = Date.now() + ms; !(await ok()); await sleep(20)) must(Date.now() < end, `gave up waiting for ${what}`);
}

/** A new connection each time, because this script keeps breaking them. */
async function sql(text: string, params?: unknown[]) {
  const client = new pg.Client(DATABASE_URL);
  client.on("error", () => {});
  await client.connect();
  try { return (await client.query(text, params)).rows; } finally { await client.end(); }
}
const cutConnections = async () => (await sql("select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()")).length;
const shell = (command: string) => new Promise<void>((done, fail) => {
  spawn(command, { shell: true, stdio: "ignore" }).on("exit", (code) => (code ? fail(new Error(`exit ${code}: ${command}`)) : done()));
});

const servers: ChildProcess[] = [];
let crashes = 0;
async function startServer(i: number) {
  const child = servers[i] = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", new URL(bases[i]).port], {
    stdio: "ignore",
    env: { ...process.env, NODE_ENV: "production", LLM_API_KEY: "", STT_API_KEY: "", WEATHER: "off", NEXT_TELEMETRY_DISABLED: "1", SIM_STAGE_SECONDS: "30" },
  });
  child.on("exit", () => { if (!child.killed) crashes++; });
  await until(() => fetch(`${bases[i]}/api/me`).then((r) => r.status === 401, () => false), `server ${i + 1}`);
}
process.on("exit", () => servers.forEach((s) => s.kill("SIGKILL")));

let answers: number[] = [];
async function http(base: string, path: string, { token = "", body, timeout = 30_000 }: { token?: string; body?: object; timeout?: number }) {
  const sent = performance.now();
  try {
    const response = await fetch(base + path, {
      method: body ? "POST" : "GET", body: body && JSON.stringify(body), signal: AbortSignal.timeout(timeout),
      // each person has their own network address, as in check.ts
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}`, "x-forwarded-for": `10.1.${(people >> 8) & 255}.${people++ & 255}` },
    });
    return { status: response.status, text: await response.text() };
  } finally {
    answers.push(performance.now() - sent);
  }
}
let people = 0;
async function api(base: string, path: string, options: Parameters<typeof http>[2]) {
  const { status, text } = await http(base, path, options);
  if (status !== 200) throw new Error(`HTTP ${status}`);
  return JSON.parse(text);
}
async function tool(base: string, u: { token: string; timeout?: number }, name: string, args: object = {}) {
  const { result } = await api(base, "/mcp", { ...u, body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } });
  const text: string = result.content[0].text;
  if (text.includes("[INTERNAL]")) throw new Error("internal error");
  return result.isError ? { refused: text } : result.structuredContent;
}

const data = (name: string): any[] => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const open = new Set(data("restaurants").filter((r) => r.city === "Bengaluru" && r.is_open).map((r) => r.id));
const dishes = data("dishes").filter((d) => open.has(d.restaurant_id) && d.veg_type === "veg");

/** Runs one step the way a person does: when it fails, wait a moment and do exactly the same on the other server. */
let lost = new Map<string, number>();
async function step<T>(at: number, run: (base: string) => Promise<T>): Promise<T> {
  for (const end = Date.now() + 90_000; ; at++) {
    try {
      return await run(bases[at % bases.length]);
    } catch (error) {
      const { name, message, cause } = error as Error & { cause?: { code?: string } };
      const why = name === "TimeoutError" ? "timeout" : cause?.code ?? message;
      lost.set(why, (lost.get(why) ?? 0) + 1);
      if (Date.now() > end) throw new Error(`still failing after 90 s: ${why}`);
      await sleep(300);
    }
  }
}
const lostCalls = () => [...lost].map(([why, n]) => `${n}× ${why}`).join(", ") || "none";

type Person = { token: string; id: number; at: number; dish_id: string; quantity: number; approved: number; timeout?: number };
async function person(at = 0, timeout?: number): Promise<Person> {
  const { token } = await step(at, (base) => api(base, "/api/eval/token", { body: { diet: "veg", allergens: [], city: "Bengaluru" }, timeout }));
  return { token, id: 0, at, dish_id: dishes[at % dishes.length].id, quantity: 1 + (at % 3), approved: 0, timeout };
}
const add = (u: Person) => step(u.at, (base) => tool(base, u, "add_to_cart", { dish_id: u.dish_id, quantity: u.quantity }));
const preview = async (u: Person, at = u.at) => {
  const cart = await step(at, (base) => tool(base, u, "preview_order"));
  if (!cart.refused) u.approved = cart.total;
  return cart;
};
const place = (u: Person, confirmation_id: string, at = u.at) => step(at, (base) => tool(base, u, "place_order", { confirmation_id }));
const orders = (u: Person): Promise<any[]> => step(u.at, (base) => api(base, "/api/orders", u));
const shopper = async (at = 0) => { const u = await person(at); await add(u); return u; };

let placing = 0, doubled = 0, unsure = 0;
/** Everyone orders at once. Nobody approves a cart that is not what they want, and after a refusal they look at their orders first. */
async function crowd(size: number, timeout = (_: number): number | undefined => undefined) {
  [answers, lost, placing, doubled, unsure] = [[], new Map(), 0, 0, 0];
  const took: number[] = [];
  const everyone = await times(size, async (i) => {
    const started = Date.now();
    const u = await person(i, timeout(i));
    await add(u);
    for (let tries = 0; ; tries++) {
      must(tries < 10, "ten previews and still no order");
      const cart = await preview(u);
      if (!cart.refused && cart.items[0].quantity !== u.quantity) {
        doubled++;
        await step(u.at, (base) => tool(base, u, "add_to_cart", { dish_id: u.dish_id, quantity: u.quantity, mode: "set" }));
        continue;
      }
      if (!cart.refused) {
        placing++;
        const { refused } = await place(u, cart.confirmation_id);
        if (!refused || refused.includes("ALREADY_PLACED")) break;
      }
      if ((await orders(u)).length) { unsure++; break; }
    }
    took.push(Date.now() - started);
    return u;
  });
  return { everyone, took };
}

/** The truth, from the database: exactly `each` orders per person, each complete, as approved, with its approval spent and the cart emptied. */
async function verify(everyone: Person[], each = 1, cartMayHold = false) {
  const ids = await sql("select hash, user_id from tokens where hash = any($1)", [everyone.map((u) => createHash("sha256").update(u.token).digest("hex"))]);
  const idOf = new Map(ids.map((r) => [r.hash, r.user_id]));
  for (const u of everyone) u.id = idOf.get(createHash("sha256").update(u.token).digest("hex"));
  const who = [everyone.map((u) => u.id)];
  const found = await sql(`select o.*, c.user_id as approver, c.total as approved, c.used_at, d.price from orders o left join confirmations c on c.id = o.confirmation_id
    left join dishes d on d.id = o.items->0->>'dish_id' and d.restaurant_id = o.restaurant_id where o.user_id = any($1)`, who);
  for (const u of everyone) {
    const mine = found.filter((o) => o.user_id === u.id);
    must(mine.length === each, `a person has ${mine.length} orders, not ${each}`);
    for (const o of mine) {
      const [item, ...more] = o.items;
      must(!more.length && item.dish_id === u.dish_id && item.quantity === u.quantity && item.price === o.price, `wrong items: ${JSON.stringify(o.items)}`);
      must(o.approver === u.id && o.used_at && o.total === o.approved && o.total === u.approved && o.address && o.eta_minutes, `order ${o.id} is not what was approved`);
    }
  }
  const [{ spent }] = await sql("select count(*)::int as spent from confirmations where used_at is not null and user_id = any($1)", who);
  must(spent === found.length, `${spent} approvals spent for ${found.length} orders`);
  const [{ left }] = await sql("select count(distinct owner_id)::int as left from cart_lines where owner_id = any($1)", who);
  must(cartMayHold || !left, `${left} carts still hold what was ordered`);
  return { total: found.length, left, found };
}

/** Each server on its own takes a whole new order. */
async function bothWork() {
  await times(2, async (i) => {
    const u = { token: (await api(bases[i], "/api/eval/token", { body: { diet: "veg" } })).token };
    await tool(bases[i], u, "add_to_cart", { dish_id: dishes[0].id });
    const { confirmation_id } = await tool(bases[i], u, "preview_order");
    must((await tool(bases[i], u, "place_order", { confirmation_id })).order_id, `server ${i + 1} cannot take an order`);
  });
}
const summary = (size: number, total: number, took: number[]) =>
  `${size} people, ${total} orders, order p95 ${p95(took)}; lost calls retried: ${lostCalls()}; ${unsure} were told "refused" on the retry of an order that had gone through; ${doubled} saw a doubled cart after retrying "add" and fixed it`;

const scenarios: [string, () => Promise<string>][] = [
  ["Double checkout: one approval sent 20 times at once", async () => {
    const replies = new Map<string, number>();
    const everyone = await times(10, async (i) => {
      const u = await shopper(i);
      const { confirmation_id } = await preview(u);
      const all = await times(20, (n) => tool(bases[n % 2], u, "place_order", { confirmation_id }));
      must(all.filter((r) => r.order_id).length === 1, "not exactly one success reply");
      for (const r of all) { const code = r.refused?.match(/\[(\w+)\]$/)[1] ?? "placed"; replies.set(code, (replies.get(code) ?? 0) + 1); }
      return u;
    });
    return `10 people × 20 presses, ${(await verify(everyone)).total} orders; replies: ${[...replies].map(([k, n]) => `${n} ${k}`).join(", ")}`;
  }],
  ["Two previews of one cart, both approved at once", async () => {
    const won = { first: 0, second: 0 };
    const count = (a: any, b: any) => {
      must(!a.order_id !== !b.order_id, "not exactly one of two approvals worked");
      won[a.order_id ? "first" : "second"]++;
    };
    const everyone = await times(60, async (i) => {
      const u = await shopper(i);
      if (i % 3 === 0) { // one after the other
        const [a, b] = [await preview(u, 0), await preview(u, 1)];
        const [x, y] = await Promise.all([place(u, a.confirmation_id, 0), place(u, b.confirmation_id, 1)]);
        must(!x.order_id, "a replaced preview still worked");
        count(x, y);
      } else if (i % 3 === 1) { // previewed at the same moment too
        const [a, b] = await Promise.all([preview(u, 0), preview(u, 1)]);
        count(...(await Promise.all([place(u, a.confirmation_id, 0), place(u, b.confirmation_id, 1)])));
      } else { // the second preview is made while the first is being placed
        const a = await preview(u, 0);
        count(...(await Promise.all([place(u, a.confirmation_id, 0), preview(u, 1).then((b) => (b.refused ? b : place(u, b.confirmation_id, 1)))])));
      }
      return u;
    });
    const { total } = await verify(everyone);
    return `60 people, ${total} orders; first preview won ${won.first}, second ${won.second}: a new preview replaces the old one, so only one is ever live`;
  }],
  ["Server killed while 300 people order", async () => {
    const run = crowd(300);
    await until(() => placing >= 100, "the crowd");
    servers[1].kill("SIGKILL");
    const { everyone, took } = await run.finally(() => startServer(1));
    must(lost.size, "the kill hit nobody, so this proved nothing");
    const { total } = await verify(everyone);
    await bothWork();
    return summary(300, total, took);
  }],
  ["Database connections cut at least twice while 300 people order", async () => {
    const run = crowd(300);
    const cut: number[] = [];
    for (const n of [60, 140, 180, 220, 260]) {
      if (cut.length > 1 && lost.size) break; // a cut can fall between two queries and hurt nobody, so go on until one does not
      await until(() => placing >= n, "the crowd");
      cut.push(await cutConnections());
    }
    const { everyone, took } = await run;
    must(lost.size, "the cuts hit nobody, so this proved nothing");
    const { total } = await verify(everyone);
    await bothWork();
    return `cut ${cut.join(" and ")} connections; ${summary(300, total, took)}`;
  }],
  ["Tables locked for 10 s while 300 people order", async () => {
    // every second person gives up after 4 s and presses again, while their first press is still waiting in the server
    const bystander = await person();
    const run = crowd(300, (i) => (i % 2 ? 4000 : undefined));
    await until(() => placing, "the crowd"); // the first person is placing, others are still filling their carts
    // in the order placeOrder takes them, or this lock itself deadlocks with an order in progress
    const locked = sql("begin; lock table confirmations, cart_lines, orders in access exclusive mode; select pg_sleep(10); commit");
    await sleep(1000);
    const asked = Date.now();
    await tool(bases[0], bystander, "get_user_profile"); // needs none of the locked tables
    const waited = Date.now() - asked;
    await locked;
    const { everyone, took } = await run;
    must(lost.has("timeout"), "the lock held nobody up, so this proved nothing");
    const slow = p95(answers);
    // a press that was given up on can still add to the cart after the order; it is shown there and never ordered unapproved
    const { total, left } = await verify(everyone, 1, true);
    await bothWork();
    return `${summary(300, total, took)}; request p95 ${slow}; ${left} carts got a late extra "add"; someone who needed no locked table waited ${seconds(waited)}`;
  }],
  ["Database down for 10 s while 60 people order", async () => {
    const probe = await shopper();
    const run = crowd(60);
    await until(() => placing >= 15, "the crowd");
    await shell(DB_STOP);
    const seen = new Set<string>();
    let slowest = 0;
    try {
      for (const end = Date.now() + 10_000; Date.now() < end; await sleep(500)) {
        for (const base of bases) {
          const asked = Date.now();
          const replies = await Promise.all([
            http(base, "/api/orders", probe), http(base, "/api/eval/token", { body: { diet: "veg" } }),
            http(base, "/mcp", { ...probe, body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "view_cart", arguments: {} } } }),
          ]);
          slowest = Math.max(slowest, Date.now() - asked);
          for (const { status, text } of replies) {
            seen.add(`${status} ${text}`);
            must(status >= 500, `answered ${status} without a database`);
            must(!/ECONN|127\.0\.0\.1|localhost|postgres|password|select |insert |relation|terminat|starting up|\.[jt]s\b|\n/i.test(text), `leaks internals: ${text}`);
          }
        }
      }
    } finally {
      await shell(DB_START);
    }
    const back = Date.now();
    await until(() => bothWork().then(() => true, () => false), "recovery");
    const recovered = Date.now() - back;
    const { everyone, took } = await run;
    const { total } = await verify(everyone);
    return `users got ${[...seen].join(" | ")} within ${seconds(slowest)}; both servers took orders ${seconds(recovered)} after it came back; ${summary(60, total, took)}`;
  }],
  ["Cancelled 6 times at once, and cancelled while being placed", async () => {
    let refusedCancels = 0;
    const everyone = await times(40, async (i) => {
      const u = await shopper(i);
      const { confirmation_id } = await preview(u);
      const cancel = (order_id: string, at: number) => step(at, (base) => tool(base, u, "cancel_order", { order_id }));
      if (i % 2) {
        const { order_id } = await place(u, confirmation_id);
        const all = await times(6, (n) => cancel(order_id, n));
        must(all.some((r) => r.status === "CANCELLED") && all.every((r) => r.status === "CANCELLED" || r.refused), "a cancel got a wrong answer");
        refusedCancels += all.filter((r) => r.refused).length;
      } else { // cancelled the moment it exists, while the same approval is still being sent again and again
        let done = false;
        const presses = times(6, (n) => sleep(n * 5).then(() => place(u, confirmation_id, n)));
        await Promise.all([presses, until(async () => {
          const [o] = await orders(u);
          if (o) done = (await cancel(o.order_id, 1)).status === "CANCELLED";
          return done;
        }, "the order to cancel")]);
      }
      must((await place(u, confirmation_id)).refused, "a cancelled order was placed again");
      must((await orders(u))[0].status === "CANCELLED", "shown as not cancelled");
      return u;
    });
    const { found } = await verify(everyone);
    must(found.every((o) => o.cancelled_at >= o.placed_at), "an order is not cancelled in the database");
    return `40 people, ${found.length} orders, all cancelled once and for good; ${refusedCancels} of 120 repeated cancels were told it is already cancelled`;
  }],
  ["No approval, no order, while connections keep being cut", async () => {
    lost = new Map();
    const kinds = ["made-up", "expired", "someone else's", "already used"];
    const cases = await times(40, async (i) => {
      const u = await shopper(i), other = await shopper(i);
      const mine = (await preview(u)).confirmation_id, theirs = (await preview(other)).confirmation_id;
      const kind = kinds[i % 4];
      if (kind === "expired") await sql("update confirmations set expires_at = now() - interval '1 second' where id = $1", [mine]);
      if (kind === "already used") { await place(u, mine); await add(u); await preview(u); }
      const id = { "made-up": "cnf_0123456789ab", expired: mine, "someone else's": theirs, "already used": mine }[kind]!;
      return { u, other, theirs, kind, id };
    });
    let going = true, cuts = 0;
    const cutting = (async () => { for (; going; await sleep(20)) cuts += await cutConnections(); })();
    const tries = times(40, async (i) => {
      for (let n = 0; n < 20; n++) {
        const reply = await place(cases[i].u, cases[i].id, n);
        must((cases[i].kind === "already used" ? /BAD_CONFIRMATION|ALREADY_PLACED/ : /BAD_CONFIRMATION/).test(reply.refused ?? ""), `${cases[i].kind} id: ${JSON.stringify(reply)}`);
      }
    });
    await tries.finally(() => { going = false; });
    await cutting;
    must(lost.size, "the cuts hit nobody, so this proved nothing");
    for (const kind of kinds) await verify(cases.filter((c) => c.kind === kind).map((c) => c.u), kind === "already used" ? 1 : 0, true);
    // the owner of a borrowed id can still use it
    const owners = cases.filter((c) => c.kind === "someone else's");
    await Promise.all(owners.map(async (c) => must((await place(c.other, c.theirs)).order_id, "a stranger's try spent the owner's approval")));
    await verify(owners.map((c) => c.other));
    return `800 tries (${kinds.join(", ")}) all refused, 0 wrong orders; ${cuts} connections cut, lost calls retried: ${lostCalls()}`;
  }],
];

for (const base of bases) must(await fetch(base).then(() => false, () => true), `${base} is already in use`);
await times(2, startServer);
process.on("unhandledRejection", () => {}); // a crowd can fail a moment before its scenario awaits it, which is where it is reported
let failed = 0;
for (const [i, [name, run]] of scenarios.entries()) {
  try {
    crashes = 0;
    const numbers = await run();
    must(!crashes, `${crashes} server(s) stopped by themselves`);
    console.log(`PASS ${i + 1}. ${name}: ${numbers}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${i + 1}. ${name}: ${(error as Error).message}`);
  }
}
console.log(`\n${scenarios.length - failed}/${scenarios.length} failure scenarios passed`);
process.exit(failed ? 1 : 0);
