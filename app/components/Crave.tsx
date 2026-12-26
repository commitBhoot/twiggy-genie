import { useEffect, useState } from "react";
import { api } from "./api.ts";
import type { DishActions } from "./DishCard.tsx";
import { DietMark, Icon } from "./icons.tsx";
import { allergenLine, CRAVINGS, rupees } from "./logic.ts";
import { Plate } from "./Plate.tsx";
import type { CraveDish } from "./types.ts";

/** The colour behind a plate, by cuisine. */
const FIELD: Record<string, string> = {
  "South Indian": "turmeric", Seafood: "turmeric", "Street Food": "chutney", Healthy: "chutney",
  "North Indian": "beet", Desserts: "beet", Chinese: "tamarind", Biryani: "tamarind",
};

/** One dish at a time, all of them safe for this user and ready to order. */
export function Crave({ add, open, inCart, fail }: DishActions & { fail: (error: unknown) => void }) {
  const [show, setShow] = useState("");
  const [dishes, setDishes] = useState<CraveDish[] | null>(null);

  useEffect(() => {
    let current = true;
    setDishes(null);
    api<{ dishes: CraveDish[] }>(`crave${show === "Saved" ? "?saved=true" : show && `?craving=${encodeURIComponent(show)}`}`)
      .then((r) => { if (current) setDishes(r.dishes); }, (e) => { if (current) { setDishes([]); fail(e); } });
    return () => { current = false; };
  }, [show]); // fail only sets state

  const vote = (dish: CraveDish, liked: boolean | null) => {
    const before = dishes;
    setDishes((list) => list && (liked === false ? list.filter((d) => d !== dish) : list.map((d) => (d === dish ? { ...d, saved: !!liked } : d))));
    api("crave/vote", "POST", { dish_id: dish.dish_id, liked }).catch((e) => { setDishes(before); fail(e); });
  };

  return (
    <section className="crave" aria-label="Crave">
      <h2 className="sr-only">Dishes you can order now</h2>
      <div className="chips" role="group" aria-label="What are you craving?">
        {["", ...CRAVINGS, "Saved"].map((c) => <button key={c} className="chip" aria-pressed={show === c} onClick={() => setShow(c)}>{c || "All"}</button>)}
      </div>
      {!dishes && <p className="crave-empty" role="status">Loading</p>}
      {dishes?.length === 0 && <p className="crave-empty">{show === "Saved" ? "Nothing saved that you can order now. Tap the heart on a dish to keep it here." : "No open restaurant has this for your rules right now. Try another craving."}</p>}
      {!!dishes?.length && (
        <ul className="reel" key={show} tabIndex={0} aria-label={`${dishes.length} dishes, scroll for the next`}>
          {dishes.map((d, i) => {
            const count = inCart(d.dish_id);
            return (
              <li key={d.dish_id} className={`crave-dish ${FIELD[d.cuisine] ?? "turmeric"}`}>
                <div className="crave-plate"><Plate name={d.name} /></div>
                <div className="crave-info">
                  <p className="crave-kind"><DietMark type={d.veg_type} jain={d.jain_friendly} /><span>{d.cuisine}, {i + 1} of {dishes.length}</span></p>
                  <h3><button className="link" onClick={() => open(d.dish_id)}>{d.name}</button></h3>
                  <p>{d.reasons.slice(0, 2).join(". ")}</p>
                  <p className="crave-facts">{d.restaurant_name}, {d.eta_minutes} min. {allergenLine(d.allergens)}</p>
                  <div className="crave-actions">
                    <button className="btn" aria-label={`Skip ${d.name}`} title="Skip" onClick={() => vote(d, false)}><Icon name="close" /></button>
                    <button className="btn crave-add" onClick={() => add(d)}>Add for {rupees(d.price)}{count > 0 && `, ${count} on ticket`}</button>
                    <button className="btn" aria-label={`Save ${d.name}`} title="Save" aria-pressed={d.saved} onClick={() => vote(d, d.saved ? null : true)}><Icon name="heart" /></button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
