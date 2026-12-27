import { useEffect, useRef, useState, type RefObject } from "react";
import type { DishActions } from "./DishCard.tsx";
import { Icon } from "./icons.tsx";
import { MenuRow } from "./MenuRow.tsx";
import { fieldOf, Plate } from "./Plate.tsx";
import type { CraveDish, Dish, Place, User } from "./types.ts";

export type Seen = (dish: CraveDish, did: "open" | "add") => void;

/** What a card is, said before anything else on it. Paid posts always say so. */
export function Label({ dish: { special, post, trend }, city }: { dish: CraveDish; city: string }) {
  const text = special ? `Today’s special in ${city}` : trend ? "Trending on YouTube this week" : post?.brand ? `Paid partnership with ${post.brand}` : post && "From a creator";
  return text ? <p><span className="crave-label">{text}</span>{trend?.paid && <span className="crave-label">Includes paid promotion</span>}</p> : null;
}

/** Who made the video, with a link to it. */
export function Source({ dish, seen }: { dish: CraveDish; seen: Seen }) {
  const { trend, post } = dish;
  if (trend) return <a href={`https://www.youtube.com/shorts/${trend.id}`} target="_blank" rel="noopener noreferrer">{trend.channel} on YouTube</a>;
  return post ? <a href={post.url} target="_blank" rel="noopener noreferrer" onClick={() => seen(dish, "open")}>@{post.handle} on {post.url.includes("youtube.com") ? "YouTube" : "Instagram"}</a> : null;
}

const plain = (name: string) => name.replace(/ \(.*\)$/, "");

const calm = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** The mouse wheel moves a sideways list one item at a time, and at either end scrolls the page again. React cannot stop the page from scrolling, so the listener is our own. */
function useWheel(ref: RefObject<HTMLUListElement | null>) {
  const turned = useRef(0);
  useEffect(() => {
    const list = ref.current!;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; // zooming, or already sideways
      const resting = e.timeStamp - turned.current > 400;
      const [first, second] = list.children as unknown as HTMLElement[];
      const room = e.deltaY > 0 ? list.scrollWidth - list.clientWidth - list.scrollLeft : list.scrollLeft;
      if (resting && (!second || room < 2)) return;
      e.preventDefault();
      if (resting) { turned.current = e.timeStamp; list.scrollBy({ left: Math.sign(e.deltaY) * (second.offsetLeft - first.offsetLeft), behavior: calm() }); }
    };
    list.addEventListener("wheel", wheel, { passive: false });
    return () => list.removeEventListener("wheel", wheel);
  });
}

/** Posters to slide through, and under them where to order the dish on the one in front. */
export function Reels({ dishes, user, seen, visit, add, less, open, inCart }: DishActions & { dishes: CraveDish[]; user: User; seen: Seen; visit: (place: Place, from: string) => void; less: (dish: Dish) => void }) {
  const slider = useRef<HTMLUListElement>(null);
  const row = useRef<HTMLUListElement>(null);
  const [front, setFront] = useState(0);
  const current = dishes[front] ?? dishes[0];

  const place = (item: Element) => { const box = item.getBoundingClientRect(), frame = slider.current!.getBoundingClientRect(); return box.left + box.width / 2 - frame.left - frame.width / 2; };
  const slid = () => {
    const away = [...slider.current!.children].map((item) => Math.abs(place(item)));
    setFront(away.indexOf(Math.min(...away)));
  };
  const go = (i: number) => slider.current!.scrollBy({ left: place(slider.current!.children[i]), behavior: calm() });

  useWheel(slider);
  useWheel(row);

  return (
    <div className="reels">
      <ul className="slider" ref={slider} onScroll={slid} tabIndex={0} aria-label={`${dishes.length} reels, slide sideways for the next`}>
        {dishes.map((d, i) => {
          const words = d.post?.line ?? d.trend?.said;
          return (
            <li key={d.dish_id} className={`poster ${fieldOf(d.cuisine)}`} aria-current={i === front}>
              <Label dish={d} city={user.city} />
              <h3>{plain(d.name)}</h3>
              <div className="poster-art">
                <Plate name={d.name} large />
                {d.trend && <p className="poster-views"><strong>{d.trend.views.toLocaleString("en-IN")}</strong> views</p>}
              </div>
              <figure className="poster-said">
                {words && <blockquote>“{words}”</blockquote>}
                <figcaption><Source dish={d} seen={seen} /></figcaption>
              </figure>
              <button className="poster-place" id={`reel-${d.dish_id}`} onClick={() => visit({ id: d.restaurant_id, dish: d.dish_id }, `reel-${d.dish_id}`)}>Get it at {d.restaurant_name}</button>
            </li>
          );
        })}
      </ul>
      {dishes.length > 1 && (
        <div className="slider-steps" role="group" aria-label="Choose a reel">
          <button className="btn" aria-label="Previous reel" aria-disabled={front === 0} onClick={() => { if (front > 0) go(front - 1); }}><Icon name="left" /></button>
          {dishes.map((d, i) => <button key={d.dish_id} className="dot" aria-label={`Reel ${i + 1}, ${plain(d.name)}`} aria-pressed={i === front} onClick={() => go(i)} />)}
          <button className="btn next" aria-label="Next reel" aria-disabled={front === dishes.length - 1} onClick={() => { if (front < dishes.length - 1) go(front + 1); }}><Icon name="left" /></button>
        </div>
      )}
      <section className="reel-options">
        <h2 aria-live="polite">Pick your {plain(current.name)}, {current.options?.length} {current.options?.length === 1 ? "restaurant" : "restaurants"}</h2>
        <ul className="group-menu" ref={row} key={current.dish_id}>
          {current.options?.map((o) => (
            <MenuRow key={o.dish_id} dish={o} from={<button className="link" onClick={() => visit({ id: o.restaurant_id, dish: o.dish_id }, `reel-${current.dish_id}`)}>{o.restaurant_name}</button>} count={inCart(o.dish_id)} open={() => open(o.dish_id)}
              change={(by) => { if (by < 0) return less(o); if (o.dish_id === current.dish_id) seen(current, "add"); add(o); }} />
          ))}
        </ul>
      </section>
    </div>
  );
}
