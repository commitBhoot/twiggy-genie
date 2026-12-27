import assert from "node:assert/strict";
import { test } from "node:test";
import { Worker } from "node:worker_threads";

// A stand-in for Postgres that answers every query with n = 3000, and hangs up two seconds after the last one, as Neon does when it sleeps.
const FAKE = `
const { parentPort } = require("node:worker_threads");
const msg = (type, body = Buffer.alloc(0)) => { const head = Buffer.alloc(5); head.write(type); head.writeInt32BE(body.length + 4, 1); return Buffer.concat([head, body]); };
const int = (n, size) => { const b = Buffer.alloc(size); size === 2 ? b.writeInt16BE(n) : b.writeInt32BE(n); return b; };
const ready = msg("Z", Buffer.from("I"));
const column = msg("T", Buffer.concat([int(1, 2), Buffer.from("n\\0"), int(0, 4), int(0, 2), int(23, 4), int(4, 2), int(-1, 4), int(0, 2)]));
const answer = Buffer.concat([column, msg("D", Buffer.concat([int(1, 2), int(4, 4), Buffer.from("3000")])), msg("C", Buffer.from("SELECT 1\\0"))]);
const server = require("node:net").createServer((socket) => {
  let started = false, timer;
  socket.on("error", () => {});
  socket.on("data", (data) => {
    if (!started) { started = true; return socket.write(Buffer.concat([msg("R", int(0, 4)), ready])); }
    if (data[0] === 88) return socket.end();
    socket.write(data[0] === 81 ? Buffer.concat([answer, ready]) : Buffer.concat([msg("1"), msg("2"), answer, ready]));
    clearTimeout(timer);
    timer = setTimeout(() => socket.resetAndDestroy(), 2000);
  });
}).listen(0, "127.0.0.1", () => parentPort.postMessage(server.address().port));
`;

test("the first request after a quiet spell works, though the database hung up while the server was frozen", async () => {
  const database = new Worker(FAKE, { eval: true });
  const port = await new Promise((go) => database.once("message", go));
  process.env.DATABASE_URL = `postgres://u@127.0.0.1:${port}/d`;
  const { q } = await import("../lib/db.ts");
  await Promise.all([1, 2, 3].map(() => q("select 3000 n")));
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5500); // frozen: no timer and no socket is looked at
  const answers = await Promise.all([1, 2, 3].map(() => q("select 3000 n")));
  assert.deepEqual(answers.map((rows) => Number(rows[0].n)), [3000, 3000, 3000]);
  await database.terminate();
});
