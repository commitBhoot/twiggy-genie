import { useCallback, useEffect, useRef, useState } from "react";
import { refocus } from "./Modal.tsx";
import { api, ApiError } from "./api.ts";
import type { Question } from "./Dialogs.tsx";
import { Icon } from "./icons.tsx";
import { rupees, STATUS_NAMES } from "./logic.ts";
import { MenuRow } from "./MenuRow.tsx";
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

/** Loads a group, then keeps it fresh for as long as there is one. */
export function useGroup(path: string | null) {
  const [group, show] = useState<Group | null>();
  const [error, setError] = useState<ApiError | null>(null);
  const changes = useRef(0);
  const setGroup = useCallback((g: Group | null) => { changes.current++; show(g); setError(null); }, []);
  const load = useCallback(() => {
    if (!path) return;
    const before = changes.current;
    // an answer asked for before a change is already out of date
    api<Group | null>(path).then((g) => { if (before === changes.current) setGroup(g); }, setError);
  }, [path, setGroup]);
  useEffect(() => { load(); }, [load]);
  const open = !!group;
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [open, load]);
  return { group, setGroup, error, load };
}

/** The host's screen. Approval stays on the ticket, the same as for any order. */
export function HostGroup({ hosted: { group, setGroup, error, load }, empty, friendsFood, onChange, onReview, onFood, fail, tell, ask }: {
  hosted: ReturnType<typeof useGroup>; empty: boolean; friendsFood: boolean; onChange: () => void; onReview: () => void; onFood: () => void; fail: (error: unknown) => void; tell: (text: string) => void; ask: (question: Question) => void;
}) {
  const [busy, setBusy] = useState(false);
  const end = (title: string, body: string) => ask({
    title, body, yes: friendsFood ? "Remove their dishes" : "End group order", no: "Keep it",
    run: () => { api("group", "DELETE").then(() => { setGroup(null); onChange(); }, fail); },
  });

  if (group === undefined && error) return <section className="group"><p role="alert">{error.message}</p><button className="btn" onClick={load}>Try again</button></section>;
  if (group === undefined) return <section className="group"><p role="status">Loading</p></section>;
  if (!group) {
    return (
      <section className="group group-start">
        <div className="food-table" aria-hidden="true"><Plate name="Veg Thali" large /><Plate name="Chicken Kathi Roll" large /><Plate name="Paneer Butter Masala" large /></div>
        <h2>Order with friends</h2>
        <p className="lede">Send a link, and everyone adds their own food to your ticket. Each dish is checked against the rules of the person eating it, and only you can approve the order.</p>
        {empty && <p>Add one dish first, so your friends know which restaurant it is.</p>}
        {empty ? <button className="btn primary" onClick={onFood}>Choose a dish</button> : <button className="btn primary" disabled={busy} onClick={() => {
          setBusy(true);
          api<Group>("group", "POST").then((g) => { setGroup(g); refocus(".group h2"); }, fail).finally(() => setBusy(false));
        }}>Start a group order</button>}
        {friendsFood && (
          <>
            <p>The last link has ended, but your friends’ dishes are still on your ticket. Start again to give them a new link.</p>
            <button className="btn" onClick={() => end("Remove your friends’ dishes?", "Only your own dishes stay on the ticket.")}>Remove friends’ dishes</button>
          </>
        )}
      </section>
    );
  }
  const link = `${location.origin}/group/${group.group_id}`;
  return (
    <section className="group">
      <h2 tabIndex={-1}>{group.people.length > 1 ? `Eating with ${group.people.slice(1).map((p) => p.name).join(", ")}` : "Invite your friends"}</h2>
      <p className="lede">From {group.restaurant ?? "a restaurant you have not picked yet"}. The link works for 6 hours.</p>
      <div className="invite">
        <input readOnly aria-label="Invite link" value={link} onFocus={(e) => e.currentTarget.select()} />
        <button className="btn" onClick={() => navigator.clipboard.writeText(link).then(() => tell("Invite link copied"), () => fail(new Error("Could not copy. Select the link and copy it yourself.")))}><Icon name="link" />Copy link</button>
      </div>
      <People group={group} />
      <button className="btn primary wide" disabled={!group.total} onClick={onReview}>Review group order</button>
      <p className="meta">Only you can approve it. Friends see their own share.</p>
      <button className="btn quiet" onClick={() => end("End the group order?", "Your friends’ dishes come off the ticket and the link stops working.")}>End group order</button>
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
            {group.menu.map((d) => (
              <MenuRow key={d.dish_id} dish={d} count={have(d.dish_id)} busy={saving} change={(by) => set(d.dish_id, have(d.dish_id) + by)} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
