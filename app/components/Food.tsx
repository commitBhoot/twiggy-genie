import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "./api.ts";
import { CraveCards, seen, useCrave } from "./Crave.tsx";
import type { DishActions } from "./DishCard.tsx";
import { Icon } from "./icons.tsx";
import { CRAVINGS, fullAddress, rupees, words } from "./logic.ts";
import { MenuRow } from "./MenuRow.tsx";
import { enter } from "./Modal.tsx";
import { fieldOf, Plate } from "./Plate.tsx";
import { plain, Reels } from "./Reels.tsx";
import { SearchBox, type Hit } from "./SearchBox.tsx";
import type { CraveDish, Dish, Place, Restaurant, SearchResults, Suggestions, User } from "./types.ts";

/** Each cuisine the dataset has, with a dish to stand for it. */
const CUISINES = {
  Biryani: "Veg Dum Biryani", "South Indian": "Masala Dosa", "North Indian": "Paneer Butter Masala", Chinese: "Veg Hakka Noodles",
  "Street Food": "Pav Bhaji", Healthy: "Quinoa Salad", Seafood: "Prawn Curry", Desserts: "Gulab Jamun",
};
const FILTERS = {
  "Rated 4.5 or more": "min_rating=4.5",
  "Under 30 min": "max_eta_minutes=30",
  "Under ₹200": "max_price=200",
  "Veg only": "veg_only=true",
};
/** No city has more than 20 restaurants open. */
const EVERYTHING = "limit=20";
type Filter = keyof typeof FILTERS;

/** What the search box offers: before typing, what is trending, what suits this person and what is open; then what matches. The server has checked all of it against their rules. */
function hitsFor(query: string, answered: boolean, found: SearchResults["results"], reels: CraveDish[], picks: Suggestions["picks"]): Hit[] {
  const dish = (d: { name: string }, note: string): Hit => ({ name: plain(d.name), note, plate: d.name });
  const once = (hits: Hit[]) => hits.filter((h, i) => hits.findIndex((other) => other.name === h.name) === i);
  if (!query) {
    return once([...reels.filter((d) => d.trend).slice(0, 3).map((d) => dish(d, "Trending on YouTube")), ...picks.map((d) => dish(d, "Picked for you")), ...found.map((r) => dish(r.dishes[0], r.cuisine))]).slice(0, 6);
  }
  // names with these letters, and once the server answers also what it knows by another word; a restaurant found by its own name says nothing about its dishes
  const has = (name: string) => name.toLowerCase().includes(query.toLowerCase());
  return [
    ...once(found.flatMap((r) => r.dishes.filter((d) => has(d.name) || (answered && !has(r.name))).map((d) => dish(d, r.cuisine)))).filter((h) => h.name.toLowerCase() !== query.toLowerCase()).slice(0, 5),
    ...found.filter((r) => has(r.name)).slice(0, 3).map((r) => ({ name: r.name, note: `${r.cuisine} restaurant`, plate: r.dishes[0].name, place: r.restaurant_id })),
  ];
}

type Props = DishActions & { user: User; picks: Suggestions["picks"]; place: Place | null; visit: (place: Place | null) => void; fail: (error: unknown) => void; less: (dish: Dish) => void; askGenie: (text: string) => void; onAddress: () => void };

/** The storefront: open restaurants that deliver here and have something this user can eat. */
export function Food({ user, picks, place, visit, fail, less, askGenie, onAddress, ...actions }: Props) {
  const [text, setText] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [on, setOn] = useState<Filter[]>([]);
  const [served, setServed] = useState<string[]>([]);
  const [found, setFound] = useState<SearchResults["results"] | null>(null);
  const [answered, setAnswered] = useState("");
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [reels, setReels] = useState<CraveDish[]>([]);
  const [craving, setCraving] = useState("");
  const cameFrom = useRef<string | null>(null);
  const query = text.trim();
  const search = [EVERYTHING, query && `query=${encodeURIComponent(query)}`, cuisine && `cuisine=${encodeURIComponent(cuisine)}`, ...on.map((f) => FILTERS[f])].filter(Boolean).join("&");
  const [settled, settle] = useState(search);
  const { dishes: wanted, ...feed } = useCrave(craving, settled, user, fail);

  useEffect(() => {
    let current = true;
    // wait for a pause in typing, and ignore answers to older searches
    const timer = setTimeout(() => {
      settle(search);
      api<SearchResults>(`restaurants?${search}`).then(({ results }) => {
        if (!current) return;
        setFound(results);
        setAnswered(search);
        setFailed(false);
        if (search === EVERYTHING) setServed(results.map((r) => r.cuisine));
      }, (e) => { if (current) { setFailed(true); fail(e); } });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [search, user, tries]); // fail only sets state

  // an extra: without it the page is still complete, so a failure is not worth an error
  useEffect(() => {
    let current = true;
    api<{ dishes: CraveDish[] }>("crave?reels=true").then(({ dishes }) => { if (current) setReels(dishes); }, () => { if (current) setReels([]); });
    return () => { current = false; };
  }, [user]);

  // A filter that was pressed: its row glides to where it now belongs, and the results rise one after the other. Typing does neither.
  const head = useRef<HTMLDivElement>(null);
  const pressedAt = useRef<number | null>(null);
  const press = (button: Element, change: () => void) => {
    enter(button, { transform: "scale(0.9)" });
    pressedAt.current = head.current!.getBoundingClientRect().top;
    change();
  };
  useLayoutEffect(() => {
    if (pressedAt.current === null || !head.current) return;
    const moved = pressedAt.current - head.current.getBoundingClientRect().top;
    if (Math.abs(moved) > 1) enter(head.current, { transform: `translateY(${moved}px)` }, { duration: 420 });
  }, [cuisine, on, craving]);
  const ready = craving ? !!wanted && settled === search : answered === search;
  useLayoutEffect(() => {
    if (pressedAt.current === null || !ready || !head.current) return;
    pressedAt.current = null;
    head.current.parentElement!.querySelectorAll(".places > li, .dishes > li").forEach((card, i) => enter(card, { opacity: 0, transform: "translateY(32px)" }, { duration: 420, delay: Math.min(i, 11) * 40 }));
  }, [ready, wanted, found, craving]);

  /** Opens a menu. `from` is the id of the button that did. */
  const go = (next: Place, from: string) => { cameFrom.current = from; visit(next); };
  // coming back from a menu, the keyboard returns to where it left from
  useEffect(() => { if (!place && cameFrom.current) document.getElementById(cameFrom.current)?.focus(); }, [place]);

  if (place) {
    // for the creator's own numbers: the dish of the reel that led here
    const reel = reels.find((r) => r.dish_id === place.dish);
    const add = (dish: Dish) => { if (reel && dish.dish_id === reel.dish_id) seen(reel, "add"); actions.add(dish); };
    return <Menu key={place.id} {...place} user={user} fail={fail} less={less} back={() => visit(null)} {...actions} add={add} />;
  }
  const shown = new Map<string, number>();
  const address = fullAddress(user);
  return (
    <section className="food">
      <div className="food-hero">
        <div className="food-table" aria-hidden="true"><Plate name="Pav Bhaji" large /><Plate name="Veg Hakka Noodles" large /></div>
        <div>
          <button className="location" aria-label={`Delivering to ${address}. Change address`} onClick={onAddress}><Icon name="pin" /><span>{address}</span><Icon name="left" /></button>
          <h2>“I’ll have what she’s having”</h2>
          <p className="film">When Harry Met Sally, 1989</p>
        </div>
        <SearchBox id="food-search" text={text} setText={setText} hits={hitsFor(query, answered === search, found ?? [], reels, picks)} visit={(id) => go({ id }, "food-search")}>
          {query && <button type="button" className="btn" onClick={() => askGenie(query)}>Ask Genie</button>}
        </SearchBox>
        {user.allergens.length > 0 && <p className="food-rule"><Icon name="shield" />Dishes with {user.allergens.map(words).join(", ")} are hidden</p>}
      </div>
      <ul className="cuisines" aria-label="Cuisines">
        {Object.entries(CUISINES).filter(([c]) => served.includes(c)).map(([c, dish]) => (
          <li key={c}><button aria-pressed={cuisine === c} onClick={(e) => press(e.currentTarget, () => setCuisine(cuisine === c ? "" : c))}><Plate name={dish} />{c}</button></li>
        ))}
      </ul>
      {!query && !cuisine && !on.length && !craving && reels.length > 0 && (
        <div className="food-reels">
          <h3>From reel to meal</h3>
          <Reels dishes={reels} user={user} seen={seen} visit={go} />
        </div>
      )}
      <div className="places-head" ref={head}>
        <h3 role="status">{craving
          ? feed.failed ? "Could not load dishes" : !wanted ? "Finding dishes" : wanted.length ? `${wanted.length} ${wanted.length === 1 ? "dish" : "dishes"} you can order now` : craving === "Saved" ? "Nothing saved here" : "No dish matches"
          : failed ? "Could not load restaurants" : !found ? "Finding open restaurants" : found.length ? `${found.length} open now with food you can eat` : "Nothing open matches"}</h3>
        <div className="chips" role="group" aria-label="Filters">
          {(Object.keys(FILTERS) as Filter[]).filter((f) => f !== "Veg only" || !["veg", "jain"].includes(user.diet)).map((f) => (
            <button key={f} className="chip" aria-pressed={on.includes(f)} onClick={(e) => press(e.currentTarget, () => setOn(on.includes(f) ? on.filter((x) => x !== f) : [...on, f]))}>{f}</button>
          ))}
        </div>
        <div className="chips cravings" role="group" aria-label="What are you craving?">
          {["For you", ...CRAVINGS, "Saved"].map((c) => <button key={c} className="chip" aria-pressed={craving === c} onClick={(e) => press(e.currentTarget, () => setCraving(craving === c ? "" : c))}>{c}</button>)}
        </div>
      </div>
      {craving && feed.failed && <button className="btn back" onClick={feed.retry}>Try again</button>}
      {craving && wanted?.length === 0 && <p>{craving === "Saved" ? "Press the heart on a dish to keep it here. Only dishes you can order now are shown." : "Remove a filter or try another craving."}</p>}
      {craving && !!wanted?.length && <CraveCards dishes={wanted} city={user.city} vote={feed.vote} {...actions} />}
      {!craving && <>
      {failed && <button className="btn back" onClick={() => setTries(tries + 1)}>Try again</button>}
      {!failed && found?.length === 0 && <p>Remove a filter or try another word. Dishes that break your diet or allergy rules are never shown.</p>}
      <ul className="places">
        {!failed && found?.map((r) => {
          // the best match when searching; otherwise the dish shown least so far, so neighbours do not all show the same photo
          const times = (d: { name: string }) => shown.get(plain(d.name)) ?? 0;
          const dish = query ? r.dishes[0] : r.dishes.reduce((best, d) => (times(d) < times(best) ? d : best));
          shown.set(plain(dish.name), times(dish) + 1);
          return (
            <li key={r.restaurant_id}>
              <button id={r.restaurant_id} onClick={() => go({ id: r.restaurant_id }, r.restaurant_id)}>
                <span className={`place-top ${fieldOf(r.cuisine)}`}><Plate name={dish.name} large /></span>
                <span className="place-name"><b>{r.name}</b><span className="rating"><span className="sr-only">Rated </span><Icon name="star" />{r.rating.toFixed(1)}</span></span>
                <span className="meta">{r.cuisine}</span>
                <span className="meta">{dish.name}, {rupees(dish.price)}, {dish.eta_minutes} min</span>
              </button>
            </li>
          );
        })}
      </ul>
      </>}
      <PhotoNote />
    </section>
  );
}

const PhotoNote = () => <p className="meta">Photos and descriptions show the usual dish, not this restaurant’s own plate. <a className="link" href="/credits">Photo credits</a></p>;

type MenuData = { restaurant: Restaurant; dishes: Dish[]; hidden_for_your_diet_or_allergies: number };

function Menu({ id, dish, user, back, fail, less, add, open, inCart }: DishActions & Place & { user: User; back: () => void; fail: (error: unknown) => void; less: (dish: Dish) => void }) {
  const [menu, setMenu] = useState<MenuData | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let current = true;
    api<MenuData>(`restaurants/${id}/menu`).then((m) => { if (current) setMenu(m); }, (e) => { if (current) { fail(e); back(); } });
    return () => { current = false; };
  }, [id, user]);
  useEffect(() => { heading.current?.focus(); }, [menu]);
  const hidden = menu?.hidden_for_your_diet_or_allergies ?? 0;
  return (
    <section className="food">
      <button className="btn quiet back" onClick={back}><Icon name="left" />All restaurants</button>
      {!menu ? <p role="status">Loading</p> : (
        <>
          <div>
            <h2 className="place-title" ref={heading} tabIndex={-1}>{menu.restaurant.name}</h2>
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
