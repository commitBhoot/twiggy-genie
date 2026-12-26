import assert from "node:assert/strict";
import { test } from "node:test";
import { remember, together } from "../lib/cache.ts";

const tick = () => new Promise((go) => setTimeout(go, 5));

test("requests that arrive together share a trip, and each is read after it was asked for", async () => {
  const trips: number[][] = [];
  const ask = together(async (items: number[]) => {
    trips.push([...items]);
    await tick();
    if (items.includes(3)) throw new Error("trip failed");
    return new Map(items.map((i) => [i, i * 10]));
  });
  const first = ask(1);
  const second = Promise.all([ask(2), ask(4)]);
  assert.equal((await first).get(1), 10);
  assert.deepEqual((await second).map((m) => m.size), [2, 2]);
  assert.deepEqual(trips, [[1], [2, 4]]);

  const failed = ask(3);
  const after = ask(5);
  await assert.rejects(failed);
  assert.equal((await after).get(5), 50, "a failed trip does not hold up the next one");
  await tick();
  assert.equal((await ask(6)).get(6), 60);
});

test("an answer is remembered for its time, and a failure is not", async () => {
  let runs = 0;
  let seconds = 60;
  const get = remember<number>(() => seconds);
  const work = async () => ++runs;
  assert.deepEqual(await Promise.all([get("a", work), get("a", work), get("b", work)]), [1, 1, 2]);
  seconds = 0;
  await get("c", work);
  await tick();
  assert.equal(await get("c", work), 4);
  seconds = 60;
  await assert.rejects(get("d", async () => { throw new Error("down"); }));
  assert.equal(await get("d", work), 5);
});

test("a stuck trip does not hold up the people behind it for long", async () => {
  let trips = 0;
  const ask = together((_: number[]) => (++trips === 1 ? new Promise<string>(() => {}) : Promise.resolve("ok")));
  void ask(1);
  const started = Date.now();
  assert.equal(await ask(2), "ok");
  assert.ok(Date.now() - started < 2000);
});
