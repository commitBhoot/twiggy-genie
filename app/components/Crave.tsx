import { useEffect, useRef, useState } from "react";
import { api } from "./api.ts";
import type { DishActions } from "./DishCard.tsx";
import { DietMark, Icon } from "./icons.tsx";
import { allergenLine, CRAVINGS, rupees } from "./logic.ts";
import { fieldOf, Plate } from "./Plate.tsx";
import type { CraveDish, User } from "./types.ts";

/** What a card is, said before anything else on it. Paid posts always say so. */
function Label({ dish: { special, post, trend }, city }: { dish: CraveDish; city: string }) {
  const text = special ? `Today’s special in ${city}` : trend ? "Trending on YouTube this week" : post?.brand ? `Paid partnership with ${post.brand}` : post && "From a creator";
  return text ? <p><span className="crave-label">{text}</span>{trend?.paid && <span className="crave-label">Includes paid promotion</span>}</p> : null;
}

/** One dish at a time, all of them safe for this user and ready to order. */
export function Crave({ user, add, open, inCart, fail, onCreate }: DishActions & { user: User; fail: (error: unknown) => void; onCreate: () => void }) {
  const [show, setShow] = useState("");
  const [round, setRound] = useState(0);
  const [failed, setFailed] = useState(false);
  const [dishes, setDishes] = useState<CraveDish[] | null>(null);
  const reels = show === "Reels";
  const reel = useRef<HTMLUListElement>(null);
  /** Where the keyboard was when its dish was skipped. */
  const skippedAt = useRef<number | null>(null);
  const showing = useRef(show);

  useEffect(() => {
    let current = true;
    showing.current = show;
    setDishes(null);
    setFailed(false);
    api<{ dishes: CraveDish[] }>(`crave${show === "Saved" ? "?saved=true" : reels ? "?reels=true" : show && `?craving=${encodeURIComponent(show)}`}`)
      .then((r) => { if (current) setDishes(r.dishes); }, (e) => { if (current) { setFailed(true); fail(e); } });
    return () => { current = false; };
  }, [show, round, user]); // fail only sets state

  useEffect(() => {
    if (skippedAt.current !== null) reel.current?.children[Math.min(skippedAt.current, reel.current.children.length - 1)]?.querySelector<HTMLElement>(".crave-actions button")?.focus({ preventScroll: true });
    skippedAt.current = null;
  }, [dishes]);

  const vote = (dish: CraveDish, liked: boolean | null) => {
    const at = dishes!.indexOf(dish), last = liked === false && dishes!.length === 1;
    if (liked === false) skippedAt.current = at;
    setDishes((list) => list && (liked !== false ? list.map((d) => (d.dish_id === dish.dish_id ? { ...d, saved: !!liked } : d)) : last ? null : list.filter((d) => d.dish_id !== dish.dish_id)));
    api("crave/vote", "POST", { dish_id: dish.dish_id, liked })
      .catch((e) => {
        fail(e);
        // undo this vote only: others may have gone through since
        if (showing.current === show && !last) setDishes((list) => list && (liked === false ? list.toSpliced(at, 0, dish) : list.map((d) => (d.dish_id === dish.dish_id ? { ...d, saved: dish.saved } : d))));
      })
      .finally(() => { if (last) setRound((r) => r + 1); });
  };

  // only for the creator's own numbers, so a lost one is not worth an error
  const seen = (d: CraveDish, did: "open" | "add") => { if (d.post) api(`creator/posts/${d.post.id}/seen`, "POST", { did }).catch(() => {}); };

  return (
    <section className="crave" aria-label="Crave">
      <h2 className="sr-only">Dishes you can order now</h2>
      <div className="chips" role="group" aria-label="What are you craving?">
        {["", "Reels", ...CRAVINGS, "Saved"].map((c) => <button key={c} className="chip" aria-pressed={show === c} onClick={() => setShow(c)}>{c || "All"}</button>)}
        <button className="chip" onClick={onCreate}>Post your video</button>
      </div>
      {failed && <div className="crave-empty"><p>Could not load dishes.</p><button className="btn" onClick={() => setRound(round + 1)}>Try again</button></div>}
      {!dishes && !failed && <p className="crave-empty" role="status">Loading</p>}
      {dishes?.length === 0 && <p className="crave-empty">{show === "Saved" ? "Nothing saved that you can order now. Tap the heart on a dish to keep it here." : reels ? "No trending reels for your rules right now. Look again later." : "No open restaurant has this for your rules right now. Try another craving."}</p>}
      {!!dishes?.length && (
        <ul className="reel" ref={reel} key={show} tabIndex={0} aria-label={`${dishes.length} dishes, scroll for the next`}>
          {dishes.map((d, i) => {
            const count = inCart(d.dish_id);
            const actions = (
              <div className="crave-actions">
                <button className="btn" aria-label={`Skip ${d.name}`} title="Skip" onClick={() => vote(d, false)}><Icon name="close" /></button>
                <button className="btn crave-add" onClick={() => { seen(d, "add"); add(d); }}>Add for {rupees(d.price)}{count > 0 && `, ${count} on ticket`}</button>
                <button className="btn" aria-label={`Save ${d.name}`} title="Save" aria-pressed={d.saved} onClick={() => vote(d, d.saved ? null : true)}><Icon name="heart" /></button>
              </div>
            );
            const source = d.trend
              ? <a href={`https://www.youtube.com/shorts/${d.trend.id}`} target="_blank" rel="noopener noreferrer">{d.trend.channel} on YouTube</a>
              : d.post && <a href={d.post.url} target="_blank" rel="noopener noreferrer" onClick={() => seen(d, "open")}>@{d.post.handle} on {d.post.url.includes("youtube.com") ? "YouTube" : "Instagram"}</a>;
            const words = d.post?.line ?? d.trend?.said;
            if (reels) {
              const [dish, size] = d.name.split(/ \((.*)\)$/);
              return (
                <li key={d.dish_id} className={`crave-dish poster ${fieldOf(d.cuisine)}`}>
                  <Label dish={d} city={user.city} />
                  <h3><button className="link" onClick={() => open(d.dish_id)}>{dish}</button></h3>
                  <div className="poster-art">
                    <Plate name={d.name} large />
                    {d.trend && <p className="poster-views"><strong>{d.trend.views.toLocaleString("en-IN")}</strong> views</p>}
                  </div>
                  <figure className="poster-said">
                    {words && <blockquote>“{words}”</blockquote>}
                    <figcaption>{source}</figcaption>
                  </figure>
                  <p className="poster-place">Get it at {d.restaurant_name}</p>
                  <p className="crave-facts"><DietMark type={d.veg_type} jain={d.jain_friendly} /><span>{size && `${size}, `}{d.eta_minutes} min. {allergenLine(d.allergens)}</span></p>
                  {actions}
                </li>
              );
            }
            return (
              <li key={d.dish_id} className={`crave-dish ${fieldOf(d.cuisine)}`}>
                <div className="crave-plate"><Plate name={d.name} large /></div>
                <div className="crave-info">
                  <Label dish={d} city={user.city} />
                  <p className="crave-kind"><DietMark type={d.veg_type} jain={d.jain_friendly} /><span>{d.cuisine}, {i + 1} of {dishes.length}</span></p>
                  <h3><button className="link" onClick={() => open(d.dish_id)}>{d.name}</button></h3>
                  {source ? <p>{words && `“${words}” `}{source}{d.trend && `, ${d.trend.views.toLocaleString("en-IN")} views`}</p> : <p>{d.reasons.slice(0, 2).join(". ")}</p>}
                  <p className="crave-facts">{d.restaurant_name}, {d.eta_minutes} min. {allergenLine(d.allergens)}</p>
                  {actions}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
