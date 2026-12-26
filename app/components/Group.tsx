import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "./api.ts";
import type { Question } from "./Dialogs.tsx";
import { DietMark, Icon } from "./icons.tsx";
import { allergenLine, rupees, STATUS_NAMES } from "./logic.ts";
import { Plate } from "./Plate.tsx";
import type { Group } from "./types.ts";

const REFRESH_MS = 4000;

/** Who is eating what, and each person's share. Nobody's diet or allergies are shown to the others. */
function People({ group }: { group: Group }) {
  return (
    <>
      <ul className="people">
        {group.people.map((p, i) => (
          <li key={i}>
            <div className="row"><h3>{p.you ? "You" : p.name}</h3>{p.pays > 0 && <b className="num">{rupees(p.pays)}</b>}</div>
            <p className="meta">{p.you ? "Checked against your rules" : `Checked against ${p.name}’s rules`}</p>
            <p>{p.items.length ? p.items.map((d) => `${d.quantity} × ${d.name}`).join(", ") : "Still choosing"}</p>
          </li>
        ))}
      </ul>
      <p className="row together"><span>Together</span><b className="num">{rupees(group.total)}</b></p>
    </>
  );
}

/** Loads a group and keeps it fresh while it is on screen. */
function useGroup(path: string | null) {
  const [group, setGroup] = useState<Group | null>();
  const [error, setError] = useState<ApiError | null>(null);
  const load = useCallback(() => path && api<Group | null>(path).then((g) => { setGroup(g); setError(null); }, setError), [path]);
  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);
  return { group, setGroup, error };
}

/** The host's screen. Approval stays on the ticket, the same as for any order. */
export function HostGroup({ empty, onChange, onReview, fail, tell, ask }: {
  empty: boolean; onChange: () => void; onReview: () => void; fail: (error: unknown) => void; tell: (text: string) => void; ask: (question: Question) => void;
}) {
  const { group, setGroup } = useGroup("group");
  const [busy, setBusy] = useState(false);
  // friends change the host's cart, so the ticket has to follow
  const shape = JSON.stringify(group?.people);
  useEffect(() => { if (shape) onChange(); }, [shape]); // onChange only reads the cart again

  if (group === undefined) return <section className="group"><p role="status">Loading</p></section>;
  if (!group) {
    return (
      <section className="group">
        <h2>Order with friends</h2>
        <p className="lede">Send a link, and everyone adds their own food to your ticket. Each dish is checked against the rules of the person eating it, and only you can approve the order.</p>
        {empty && <p>Add one dish first, so your friends know which restaurant it is.</p>}
        <button className="btn primary" disabled={empty || busy} onClick={() => {
          setBusy(true);
          api<Group>("group", "POST").then(setGroup, fail).finally(() => setBusy(false));
        }}>Start a group order</button>
      </section>
    );
  }
  const link = `${location.origin}/group/${group.group_id}`;
  return (
    <section className="group">
      <h2>{group.people.length > 1 ? `Eating with ${group.people.slice(1).map((p) => p.name).join(", ")}` : "Invite your friends"}</h2>
      <p className="lede">From {group.restaurant ?? "a restaurant you have not picked yet"}. The link works for 6 hours.</p>
      <div className="invite">
        <input readOnly aria-label="Invite link" value={link} onFocus={(e) => e.currentTarget.select()} />
        <button className="btn" onClick={() => navigator.clipboard.writeText(link).then(() => tell("Invite link copied"), () => fail(new Error("Could not copy. Select the link and copy it yourself.")))}><Icon name="link" />Copy link</button>
      </div>
      <People group={group} />
      <button className="btn primary wide" disabled={!group.total} onClick={onReview}>Review group order</button>
      <p className="meta">Only you can approve it. Friends see their own share.</p>
      <button className="btn quiet" onClick={() => ask({
        title: "End the group order?", body: "Your friends’ dishes come off the ticket and the link stops working.", yes: "End group order", no: "Keep it open",
        run: () => { api("group", "DELETE").then(() => { setGroup(null); onChange(); }, fail); },
      })}>End group order</button>
    </section>
  );
}

/** What a friend sees after opening the link. */
export function FriendGroup({ id }: { id: string }) {
  const [joined, setJoined] = useState(false);
  const [problem, setProblem] = useState("");
  const { group, setGroup, error } = useGroup(joined ? `groups/${id}` : null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { api<Group>(`groups/${id}/join`, "POST").then((g) => { setGroup(g); setJoined(true); }, (e: Error) => setProblem(e.message)); }, [id]);

  const ended = error && error.status >= 400 && error.status < 500;
  if (ended || (problem && !group)) return <section className="group"><h1>Group order</h1><p role="alert">{ended ? error.message : problem}</p><a className="btn" href="/">Go to Twiggy</a></section>;
  if (!group) return <section className="group"><p role="status">Joining the group order</p></section>;

  const me = group.people.find((p) => p.you)!;
  const have = (dish_id: string) => me.items.find((i) => i.dish_id === dish_id)?.quantity ?? 0;
  const set = (dish_id: string, quantity: number) => {
    setSaving(true);
    setProblem("");
    api<Group>(`groups/${id}/dishes`, "POST", { dish_id, quantity }).then(setGroup, (e: Error) => setProblem(e.message)).finally(() => setSaving(false));
  };
  return (
    <section className="group">
      <h1>{me.host ? "Your group order" : `${group.host}’s group order`}</h1>
      <p className="lede">{group.restaurant ?? `${group.host} is still choosing a restaurant`}{group.order_status && `. ${STATUS_NAMES[group.order_status]}`}</p>
      <People group={group} />
      {problem && <p className="error" role="alert"><Icon name="alert" />{problem}</p>}
      {group.over_your_budget && <p className="warn"><Icon name="alert" />Your share is over your usual budget</p>}
      {me.host ? <a className="btn primary" href="/">Go to your ticket</a> : !group.order_status && (
        <>
          <h2>Pick your food</h2>
          <p className="meta">{group.hidden_for_you > 0 ? `${group.hidden_for_you} dishes are hidden because they do not fit your diet or allergies. ` : ""}{group.host} approves and pays, then you settle up.</p>
          <ul className="group-menu">
            {group.menu.map((d) => {
              const n = have(d.dish_id);
              return (
                <li key={d.dish_id}>
                  <Plate name={d.name} />
                  <div><h3>{d.name}</h3><p className="meta"><DietMark type={d.veg_type} jain={d.jain_friendly} /></p><p className="meta">{allergenLine(d.allergens)}</p></div>
                  <div className="pick">
                    <span className="num">{rupees(d.price)}</span>
                    {n === 0 ? <button className="btn" aria-label={`Add ${d.name}`} aria-disabled={saving} onClick={() => !saving && set(d.dish_id, 1)}>Add</button> : (
                      <div className="stepper" role="group" aria-label={`Quantity of ${d.name}: ${n}`}>
                        <button aria-label={`One less ${d.name}`} aria-disabled={saving} onClick={() => !saving && set(d.dish_id, n - 1)}><Icon name="minus" /></button>
                        <span className="num">{n}</span>
                        <button aria-label={`One more ${d.name}`} aria-disabled={saving} onClick={() => !saving && set(d.dish_id, n + 1)}><Icon name="plus" /></button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
