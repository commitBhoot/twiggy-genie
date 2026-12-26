/** Shares one answer for some seconds, also between callers that ask while it is still being worked out. A failure is not kept. */
export function remember<T>(seconds: () => number) {
  const known = new Map<string, { until: number; answer: Promise<T> }>();
  return (key: string, work: () => Promise<T>): Promise<T> => {
    const hit = known.get(key);
    if (hit && hit.until > Date.now()) return hit.answer;
    const answer = work();
    known.set(key, { until: Date.now() + seconds() * 1000, answer });
    answer.catch(() => { if (known.get(key)?.answer === answer) known.delete(key); });
    return answer;
  };
}

const settledOr = (ms: number, trip: Promise<unknown>) => new Promise<void>((go) => {
  const timer = setTimeout(go, ms);
  const done = () => { clearTimeout(timer); go(); };
  trip.then(done, done);
});

/**
 * One database trip for everyone who asks at the same time. The first goes at once; those who arrive while it is out share the next trip.
 * Nothing is remembered: every answer was read after it was asked for. A stuck trip holds up the next one for half a second at most.
 */
export function together<Item, Answer>(run: (items: Item[]) => Promise<Answer>) {
  let last: Promise<Answer> | null = null;
  let boarding: { items: Item[]; answer: Promise<Answer> } | null = null;
  return (item: Item): Promise<Answer> => {
    if (boarding) {
      boarding.items.push(item);
      return boarding.answer;
    }
    const items = [item];
    const go = () => {
      boarding = null;
      return run(items);
    };
    const answer = last ? settledOr(500, last).then(go) : run(items);
    if (last) boarding = { items, answer };
    last = answer;
    const done = () => { if (last === answer) last = null; };
    answer.then(done, done);
    return answer;
  };
}
