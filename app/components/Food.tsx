import { useEffect, useRef, useState } from "react";
import { api } from "./api.ts";
import type { DishActions } from "./DishCard.tsx";
import { Icon } from "./icons.tsx";
import { rupees } from "./logic.ts";
import { MenuRow } from "./MenuRow.tsx";
import { fieldOf, Plate } from "./Plate.tsx";
import { Reels } from "./Reels.tsx";
import type { CraveDish, Dish, Place, Restaurant, SearchResults, User } from "./types.ts";

/** Each cuisine the dataset has, with a dish to stand for it. */
const CUISINES = {
  Biryani: "Veg Dum Biryani", "South Indian": "Masala Dosa", "North Indian": "Paneer Butter Masala", Chinese: "Veg Hakka Noodles",
  "Street Food": "Pav Bhaji", Healthy: "Quinoa Salad", Seafood: "Prawn Curry", Desserts: "Gulab Jamun",
};
const FILTERS = { "Rated 4.5 or more": "min_rating=4.5", "Under 30 min": "max_eta_minutes=30", "Under ₹200": "max_price=200", "Veg only": "veg_only=true" };
/** No city has more than 20 restaurants open. */
const EVERYTHING = "limit=20";
type Filter = keyof typeof FILTERS;

type Props = DishActions & { user: User; place: Place | null; visit: (place: Place | null) => void; fail: (error: unknown) => void; less: (dish: Dish) => void; askGenie: (text: string) => void; onAddress: () => void };

/** The storefront: open restaurants that deliver here and have something this user can eat. */
export function Food({ user, place, visit, fail, less, askGenie, onAddress, ...actions }: Props) {
  const [text, setText] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [on, setOn] = useState<Filter[]>([]);
  const [served, setServed] = useState<string[]>([]);
  const [found, setFound] = useState<SearchResults["results"] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [reels, setReels] = useState<CraveDish[]>([]);
  const cameFrom = useRef<string | null>(null);
  const query = text.trim();
  const search = [EVERYTHING, query && `query=${encodeURIComponent(query)}`, cuisine && `cuisine=${encodeURIComponent(cuisine)}`, ...on.map((f) => FILTERS[f])].filter(Boolean).join("&");

  useEffect(() => {
    let current = true;
    // wait for a pause in typing, and ignore answers to older searches
    const timer = setTimeout(() => {
      api<SearchResults>(`restaurants?${search}`).then(({ results }) => {
        if (!current) return;
        setFound(results);
        setFailed(false);
        if (search === EVERYTHING) setServed(results.map((r) => r.cuisine));
      }, (e) => { if (current) { setFailed(true); fail(e); } });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [search, user, tries]); // fail only sets state

  // an extra: without it the page is still complete, so a failure is not worth an error
  useEffect(() => {
    let current = true;
    api<{ dishes: CraveDish[] }>("crave?reels=true").then(({ dishes }) => { if (current) setReels(dishes.filter((d) => d.trend)); }, () => { if (current) setReels([]); });
    return () => { current = false; };
  }, [user]);

  /** Opens a menu. `from` is the id of the button that did. */
  const go = (next: Place, from: string) => { cameFrom.current = from; visit(next); };
  // coming back from a menu, the keyboard returns to where it left from
  useEffect(() => { if (!place && cameFrom.current) document.getElementById(cameFrom.current)?.focus(); }, [place]);

  if (place) return <Menu key={place.id} {...place} user={user} fail={fail} less={less} back={() => visit(null)} {...actions} />;
  return (
    <section className="food">
      <div className="food-hero">
        <Plate name="Pav Bhaji" large />
        <div>
          <h2>Order food in <span>{user.city}</span></h2>
          <p className="lede">To {user.address}. <button className="link" onClick={onAddress}>Change</button></p>
        </div>
        <form className="food-search" role="search" onSubmit={(e) => e.preventDefault()}>
          <Icon name="search" />
          <input type="search" aria-label="Search dishes and restaurants" placeholder="Search dishes or restaurants" maxLength={80} value={text} onChange={(e) => setText(e.target.value)} />
          {query && <button type="button" className="btn" onClick={() => askGenie(query)}>Ask Genie</button>}
        </form>
      </div>
      {!query && reels.length > 0 && (
        <div className="food-reels">
          <h3>Trending reels</h3>
          <Reels dishes={reels} user={user} seen={() => {}} visit={go} less={less} {...actions} />
        </div>
      )}
      <ul className="cuisines" aria-label="Cuisines">
        {Object.entries(CUISINES).filter(([c]) => served.includes(c)).map(([c, dish]) => (
          <li key={c}><button aria-pressed={cuisine === c} onClick={() => setCuisine(cuisine === c ? "" : c)}><Plate name={dish} />{c}</button></li>
        ))}
      </ul>
      <div className="chips" role="group" aria-label="Filters">
        {(Object.keys(FILTERS) as Filter[]).filter((f) => f !== "Veg only" || !["veg", "jain"].includes(user.diet)).map((f) => (
          <button key={f} className="chip" aria-pressed={on.includes(f)} onClick={() => setOn(on.includes(f) ? on.filter((x) => x !== f) : [...on, f])}>{f}</button>
        ))}
      </div>
      <h3 role="status">{failed ? "Could not load restaurants" : !found ? "Finding open restaurants" : found.length ? `${found.length} open now with food you can eat` : "Nothing open matches"}</h3>
      {failed && <button className="btn back" onClick={() => setTries(tries + 1)}>Try again</button>}
      {!failed && found?.length === 0 && <p>Remove a filter or try another word. Dishes that break your diet or allergy rules are never shown.</p>}
      <ul className="places">
        {!failed && found?.map((r, i) => {
          // the best match when searching; otherwise one of the top three, so neighbours do not all show the same dish
          const dish = r.dishes[query ? 0 : i % Math.min(3, r.dishes.length)];
          return (
            <li key={r.restaurant_id}>
              <button id={r.restaurant_id} onClick={() => go({ id: r.restaurant_id }, r.restaurant_id)}>
                <span className={`place-top ${fieldOf(r.cuisine)}`}><Plate name={dish.name} large /></span>
                <span className="place-name"><b>{r.name}</b><span className="num">Rated {r.rating}</span></span>
                <span className="meta">{r.cuisine}</span>
                <span className="meta">{dish.name}, {rupees(dish.price)}, {dish.eta_minutes} min</span>
              </button>
            </li>
          );
        })}
      </ul>
      <PhotoNote />
    </section>
  );
}

const PhotoNote = () => <p className="meta">Photos show the dish, not this restaurant’s own plate. <a className="link" href="/credits">Photo credits</a></p>;

type MenuData = { restaurant: Restaurant; dishes: Dish[]; hidden_for_your_diet_or_allergies: number };

function Menu({ id, dish, user, back, fail, less, add, open, inCart }: DishActions & Place & { user: User; back: () => void; fail: (error: unknown) => void; less: (dish: Dish) => void }) {
  const [menu, setMenu] = useState<MenuData | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { api<MenuData>(`restaurants/${id}/menu`).then(setMenu, (e) => { fail(e); back(); }); }, [id, user]);
  useEffect(() => { heading.current?.focus(); }, [menu]);
  const hidden = menu?.hidden_for_your_diet_or_allergies ?? 0;
  return (
    <section className="food">
      <button className="btn quiet back" onClick={back}><Icon name="left" />All restaurants</button>
      {!menu ? <p role="status">Loading</p> : (
        <>
          <div>
            <h2 ref={heading} tabIndex={-1}>{menu.restaurant.name}</h2>
            <p className="lede">{menu.restaurant.cuisine}, rated {menu.restaurant.rating}</p>
          </div>
          {!menu.restaurant.is_open && <p className="warn"><Icon name="alert" />Closed right now</p>}
          <p>{menu.dishes.length} dishes you can eat{hidden > 0 && `. ${hidden} more are hidden because they do not fit your diet or allergies`}</p>
          <PhotoNote />
          <ul className="group-menu">
            {[...menu.dishes].sort((a, b) => Number(b.dish_id === dish) - Number(a.dish_id === dish) || b.rating - a.rating).map((d) => (
              <MenuRow key={d.dish_id} dish={d} count={inCart(d.dish_id)} open={() => open(d.dish_id)} change={(by) => (by > 0 ? add(d) : less(d))} />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
