import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { DishGrid, type DishActions } from "./DishCard.tsx";
import { Icon, Mark } from "./icons.tsx";
import { Plate } from "./Plate.tsx";
import { plain } from "./Reels.tsx";
import { DIET_NAMES, describeStep, foundDishes, rupees, words } from "./logic.ts";
import type { Entry, Step, Suggestions, Turn, User } from "./types.ts";

const bold = (line: string): ReactNode[] => line.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

/** The words arrive in lumps, so they are typed out evenly, faster when much is waiting. What had already arrived when this appears is there at once. */
function useTyped(text: string) {
  const [count, setCount] = useState(text.length);
  useEffect(() => {
    if (count >= text.length) return;
    const frame = requestAnimationFrame(() => setCount(count + Math.ceil((text.length - count) / 60)));
    return () => cancelAnimationFrame(frame);
  }, [count, text]);
  return text.slice(0, count).replace(/[\uD800-\uDBFF]$/, ""); // never half an emoji
}

/** Genie writes light markdown: paragraphs, bold and lists. Everything else stays as text. */
function Reply({ typed, live }: { typed: string; live: boolean }) {
  // stars at the end wait while Genie types, and bold is closed on every line, so they never show
  const shown = live ? typed.replace(/\*+$/, "") : typed;
  return (
    <div className={`reply ${live ? "live" : ""}`}>
      {shown.split("\n").filter((l) => l.trim()).map((text, i) => {
        const line = text.split("**").length % 2 ? text : text.endsWith("**") ? text.slice(0, -2) : `${text}**`;
        const item = line.match(/^\s*(?:[*-]|(\d+)\.)\s+(.*)/);
        return item ? <p className="item" key={i}><span aria-hidden="true">{item[1] ? `${item[1]}.` : "–"}</span><span>{bold(item[2])}</span></p> : <p key={i}>{bold(line)}</p>;
      })}
    </div>
  );
}

/** What Genie did. Shown while it works; folded away once it writes the answer, unless a rule stopped something. */
function Activity({ steps, done, writing }: { steps: Step[]; done: boolean; writing?: boolean }) {
  return (
    <details className="activity" key={String(done || writing)} open={!(done || writing) || steps.some((s) => s.ok === false)}>
      <summary>{done || writing ? "How Genie checked this" : "Genie is checking"}</summary>
      <ol>
        {steps.map((s, i) => (
          <li key={i} className={s.ok === undefined ? "" : s.ok ? "ok" : "stopped"}>
            <span className="node">{s.ok !== undefined && <Icon name={s.ok ? "check" : "alert"} />}</span>
            {describeStep(s, done)}
          </li>
        ))}
      </ol>
      <details>
        <summary>Technical details</summary>
        {steps.map((s, i) => <pre key={i} tabIndex={0}>{`${s.name} ${JSON.stringify(s.args)}\n${s.result ?? "no result"}`}</pre>)}
      </details>
    </details>
  );
}

function TurnView({ turn, latest, actions, retry }: { turn: Turn; latest: boolean; actions: DishActions; retry: (text: string) => void }) {
  const soFar = useTyped(turn.reply);
  // an older answer is finished at once, or it would push the new question down
  const typed = latest ? soFar : turn.reply;
  const typing = typed.length < turn.reply.length;
  // the dishes the answer talks about come first
  const named = (d: { name: string }) => Number(turn.reply.includes(plain(d.name)));
  const dishes = foundDishes(turn.steps).sort((a, b) => named(b) - named(a));
  return (
    <article className="turn">
      {turn.user && <p className="said"><span className="sr-only">You said: </span>{turn.user}{turn.spoken && <span className="meta"><Icon name="mic" />Spoken</span>}</p>}
      <div className="answer">
        <span className="genie-face"><Mark /></span>
        <div>
          {turn.steps.length > 0 && <Activity steps={turn.steps} done={turn.done} writing={turn.writing} />}
          {turn.reply && <><span className="sr-only">Genie:</span><Reply typed={typed} live={typing || !!turn.writing} /></>}
          {!turn.done && !turn.writing && <p className="working">{!turn.steps.length ? "Reading your request" : turn.steps.some((s) => s.ok === undefined) ? "Checking" : "Thinking"}<span aria-hidden="true"><i /><i /><i /></span></p>}
          {turn.error && (
            <p className="error"><Icon name="alert" />{turn.error}<button className="link" onClick={() => retry(turn.user)}>Try again</button></p>
          )}
        </div>
      </div>
      {turn.done && !typing && dishes.length > 0 && <DishGrid dishes={dishes} {...actions} />}
    </article>
  );
}

const PROMPTS = ["Something spicy under ₹300 in 30 minutes", "A light dinner for two", "Biryani that is not too spicy"];

/** Today's picks as ticket stubs. Tearing one off adds it. */
const Stubs = ({ picks, add, open, inCart }: { picks: Suggestions["picks"] } & DishActions) => (
  <ul className="stubs">
    {picks.map((d) => {
      const count = inCart(d.dish_id);
      return (
        <li key={d.dish_id} className="pick-stub">
          <Plate name={d.name} large />
          <p className="pick-kind">{d.kind}</p>
          <div className="pick-text">
            <h3><button className="link" onClick={() => open(d.dish_id)}>{d.name}</button></h3>
            <p className="meta">{d.restaurant_name}, {d.eta_minutes} min</p>
            <p>{d.reasons.slice(0, 2).join(". ")}</p>
          </div>
          <div className="tear">
            <span className="num">{rupees(d.price)}</span>
            {count > 0 && <span className="meta">{count} added</span>}
            <button className="btn primary" aria-label={`Add ${d.name}`} onClick={() => add(d)}>Add</button>
          </div>
        </li>
      );
    })}
  </ul>
);

function Welcome({ user, suggestions, actions, send, ask }: {
  user: User; suggestions: Suggestions | null; actions: DishActions; send: (text: string) => void; ask: ReactNode;
}) {
  const rules = [DIET_NAMES[user.diet], ...user.allergens.map((a) => `no ${words(a)}`), user.budget && `usually up to ${rupees(user.budget)}`].filter(Boolean);
  return (
    <section className="welcome">
      <div className="ask-hero turmeric">
        <div className="food-table" aria-hidden="true"><Plate name="Veg Dum Biryani" large /><Plate name="Mysore Masala Dosa" large /></div>
        <div>
          <h2>“Please, sir, I want some more”</h2>
          <p className="film">Oliver!, 1968</p>
        </div>
        <p>Tell Genie what you feel like eating. It checks the price, your diet and your allergies on every dish. You approve the order.</p>
        {ask}
        <ul className="prompts" aria-label="Examples">{PROMPTS.map((p) => <li key={p}><button className="btn" onClick={() => send(p)}>{p}</button></li>)}</ul>
      </div>
      <div className="picks-head"><h3>{suggestions?.title ?? `Food in ${user.city}`}</h3><p>Picked for your rules: {rules.join(", ")}</p></div>
      {suggestions && suggestions.picks.length > 0 && <Stubs picks={suggestions.picks} {...actions} />}
      {suggestions?.picks.length === 0 && <p>No open restaurant matches these rules right now. Ask Genie for something specific.</p>}
    </section>
  );
}

export function Chat({ entries, user, suggestions, actions, send, ask }: {
  entries: Entry[]; user: User; suggestions: Suggestions | null; actions: DishActions; send: (text: string) => void;
  /** The message box, which sits in the welcome panel until the conversation starts. */
  ask: ReactNode;
}) {
  const log = useRef<HTMLDivElement>(null);
  const last = entries.findLast((e) => e.kind === "turn");
  // order updates alone are not a conversation, so the picks stay
  const talking = !!last;

  // what was said last goes to the top of the screen, so the answer is read from its start. Order updates do not move it
  useLayoutEffect(() => { if (talking) log.current!.querySelector(".log-inner > article:last-of-type")!.scrollIntoView({ block: "start" }); }, [last?.id, talking]);

  return (
    <div className="log" ref={log}>
      <div className={`log-inner ${talking ? "talk" : ""}`}>
        {talking && <h2 className="sr-only">Conversation</h2>}
        {entries.map((e) => e.kind === "note"
          ? <p className="note" key={e.id}>{e.text}</p>
          : <TurnView key={e.id} turn={e} latest={e === last} actions={actions} retry={send} />)}
        {!talking && <Welcome user={user} suggestions={suggestions} actions={actions} send={send} ask={ask} />}
      </div>
    </div>
  );
}
