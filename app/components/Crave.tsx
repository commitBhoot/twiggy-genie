import { useEffect, useRef, useState } from "react";
import { about } from "./about.ts";
import { api } from "./api.ts";
import type { DishActions } from "./DishCard.tsx";
import { DietMark, Icon } from "./icons.tsx";
import { allergenLine, rupees } from "./logic.ts";
import { refocus } from "./Modal.tsx";
import { Plate } from "./Plate.tsx";
import { Label, quote, Source, type Seen } from "./Reels.tsx";
import type { CraveDish, User } from "./types.ts";

// only for the creator's own numbers, so a lost one is not worth an error
export const seen: Seen = (d, did) => { if (d.post) api(`creator/posts/${d.post.id}/seen`, "POST", { did }).catch(() => {}); };

/** The dishes behind a craving that match `filters`, all of them safe for this user and ready to order. Nothing is loaded while `show` is empty. */
export function useCrave(show: string, filters: string, user: User, fail: (error: unknown) => void) {
  const [round, setRound] = useState(0);
  const [failed, setFailed] = useState(false);
  const [dishes, setDishes] = useState<CraveDish[] | null>(null);
  const asked = `${show} ${filters}`;
  const showing = useRef(asked);

  useEffect(() => {
    let current = true;
    showing.current = asked;
    setDishes(null);
    setFailed(false);
    if (show) {
      api<{ dishes: CraveDish[] }>(`crave?${filters}${show === "Saved" ? "&saved=true" : show === "For you" ? "" : `&craving=${encodeURIComponent(show)}`}`)
        .then((r) => { if (current) setDishes(r.dishes); }, (e) => { if (current) { setFailed(true); fail(e); } });
    }
    return () => { current = false; };
  }, [asked, round, user]); // fail only sets state

  const vote = (dish: CraveDish, liked: boolean | null) => {
    const at = dishes!.indexOf(dish), last = liked === false && dishes!.length === 1;
    if (last) refocus('.cravings [aria-pressed="true"]');
    setDishes((list) => list && (liked !== false ? list.map((d) => (d.dish_id === dish.dish_id ? { ...d, saved: !!liked } : d)) : last ? null : list.filter((d) => d.dish_id !== dish.dish_id)));
    api("crave/vote", "POST", { dish_id: dish.dish_id, liked })
      .catch((e) => {
        fail(e);
        // undo this vote only: others may have gone through since
        if (showing.current === asked && !last) setDishes((list) => list && (liked === false ? list.toSpliced(at, 0, dish) : list.map((d) => (d.dish_id === dish.dish_id ? { ...d, saved: dish.saved } : d))));
      })
      .finally(() => { if (last) setRound((r) => r + 1); });
  };
  // never the dishes of the craving before, not even for one frame
  return { dishes: showing.current === asked ? dishes : null, failed, vote, retry: () => setRound((r) => r + 1) };
}

export function CraveCards({ dishes, city, vote, add, open, inCart }: DishActions & { dishes: CraveDish[]; city: string; vote: (dish: CraveDish, liked: boolean | null) => void }) {
  const list = useRef<HTMLUListElement>(null);
  /** Where the keyboard was when its dish was hidden. */
  const hidAt = useRef<number | null>(null);
  useEffect(() => {
    if (hidAt.current !== null) list.current?.children[Math.min(hidAt.current, dishes.length - 1)]?.querySelector<HTMLElement>(".pick-votes button")?.focus({ preventScroll: true });
    hidAt.current = null;
  }, [dishes]);

  return (
    <ul className="dishes" ref={list}>
      {dishes.map((d, i) => {
        const count = inCart(d.dish_id), words = quote(d);
        return (
          <li key={d.dish_id} className="pick-stub">
            <Plate name={d.name} large />
            <Label dish={d} city={city} />
            <div className="pick-votes">
              <button aria-label={`Hide ${d.name}`} title="Not for me" onClick={() => { hidAt.current = i; vote(d, false); }}><Icon name="close" /></button>
              <button aria-label={`Save ${d.name}`} title="Save" aria-pressed={d.saved} onClick={() => vote(d, d.saved ? null : true)}><Icon name="heart" /></button>
            </div>
            <div className="pick-text">
              <h3><button className="link" onClick={() => open(d.dish_id)}>{d.name}</button></h3>
              <p className="about">{about(d.name)}</p>
              <p className="meta">{d.restaurant_name}, {d.eta_minutes} min, rated {d.rating.toFixed(1)}</p>
              {d.trend || d.post ? <p>{words && `“${words}” `}<Source dish={d} seen={seen} /></p> : <p>{d.reasons.slice(0, 2).join(". ")}</p>}
              <p className="meta facts"><DietMark type={d.veg_type} jain={d.jain_friendly} /><span>{allergenLine(d.allergens)}</span></p>
            </div>
            <div className="tear">
              <span className="num">{rupees(d.price)}</span>
              {count > 0 && <span className="meta">{count} added</span>}
              <button className="btn primary" aria-label={`Add ${d.name}`} onClick={() => { seen(d, "add"); add(d); }}>Add</button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
