import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./icons.tsx";
import { fieldOf, Plate } from "./Plate.tsx";
import type { CraveDish, Place, User } from "./types.ts";

export type Seen = (dish: CraveDish, did: "open" | "add") => void;

/** What a card is, said before anything else on it. Paid posts always say so. */
export function Label({ dish: { special, post, trend }, city }: { dish: CraveDish; city: string }) {
  const text = special ? `Today’s special in ${city}` : trend ? "Trending on YouTube" : post?.brand ? `Paid partnership with ${post.brand}` : post && "From a creator";
  return text ? <p><span className="crave-label">{text}</span>{trend?.paid && <span className="crave-label">Includes paid promotion</span>}</p> : null;
}

/** Who made the video, with a link to it. */
export function Source({ dish, seen, skip }: { dish: CraveDish; seen: Seen; skip?: boolean }) {
  const { trend, post } = dish, tabIndex = skip ? -1 : undefined;
  if (trend) return <a tabIndex={tabIndex} href={`https://www.youtube.com/shorts/${trend.id}`} target="_blank" rel="noopener noreferrer">{trend.channel} on YouTube</a>;
  return post ? <a tabIndex={tabIndex} href={post.url} target="_blank" rel="noopener noreferrer" onClick={() => seen(dish, "open")}>@{post.handle} on {post.url.includes("youtube.com") ? "YouTube" : "Instagram"}</a> : null;
}

/** What the creator wrote about the dish, without the emoji. */
export const quote = ({ post, trend }: CraveDish) => (post?.line ?? trend?.said)?.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]/gu, "").trim();

export const plain = (name: string) => name.replace(/ \(.*\)$/, "");

const gliding = new WeakMap<HTMLElement, number>();
/** Slides a list sideways, slower and softer than the browser's own smooth scrolling, which is switched off along with animations in Windows.
    This one runs even then: it is short, it only moves sideways, and only a press starts it. */
function glide(list: HTMLElement, by: number, done: () => void) {
  cancelAnimationFrame(gliding.get(list) ?? 0);
  const from = list.scrollLeft, to = Math.max(0, Math.min(from + by, list.scrollWidth - list.clientWidth)), start = performance.now();
  list.style.scrollSnapType = "none"; // snapping would jump to the end on the first frame
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, now - start) / 650);
    list.scrollLeft = from + (to - from) * (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
    if (t < 1) gliding.set(list, requestAnimationFrame(step)); else { list.style.scrollSnapType = ""; done(); }
  };
  gliding.set(list, requestAnimationFrame(step));
}

/** Posters to slide through. Pressing one opens the restaurant that has the dish. */
export function Reels({ dishes: ranked, user, seen, visit }: { dishes: CraveDish[]; user: User; seen: Seen; visit: (place: Place, from: string) => void }) {
  const slider = useRef<HTMLUListElement>(null);
  const [front, setFront] = useState(0);
  // the most viewed in the middle and the others around it, so there are posters on both sides from the start
  const dishes = ranked.reduce<CraveDish[]>((all, d, i) => (i % 2 ? [d, ...all] : [...all, d]), []);

  const place = (item: Element) => { const box = item.getBoundingClientRect(), frame = slider.current!.getBoundingClientRect(); return box.left + box.width / 2 - frame.left - frame.width / 2; };
  // The reels go round without an end: the row holds them three times, and once it rests it moves back to the middle three, which look the same.
  const n = dishes.length, rounds = n > 1 ? [0, 1, 2] : [1];
  const aim = useRef<number | null>(null); // the poster it is sliding to
  const nearest = () => { const away = [...slider.current!.children].map((item) => Math.abs(place(item))); return away.indexOf(Math.min(...away)); };
  /** Moves the row back by whole rounds, so that poster `at` is in the middle one, and says where it is now. */
  const recentre = (at: number) => {
    const list = slider.current!, off = n > 1 ? Math.floor(at / n) - 1 : 0;
    if (off) list.scrollLeft -= off * ((list.children[n] as HTMLElement).offsetLeft - (list.children[0] as HTMLElement).offsetLeft);
    return at - off * n;
  };
  const rest = () => { aim.current = null; if (slider.current) recentre(nearest()); };
  const go = (by: number) => {
    aim.current = recentre(aim.current ?? nearest()) + by;
    glide(slider.current!, place(slider.current!.children[aim.current]), rest);
  };

  useLayoutEffect(() => { slider.current!.scrollLeft += place(slider.current!.children[(n > 1 ? n : 0) + Math.floor(n / 2)]); }, [ranked]);
  return (
    <div className="reels">
      <div className="slide-box">
        <ul className="slider" ref={slider} onScroll={() => setFront(nearest() % n)} onScrollEnd={() => { if (aim.current === null) rest(); }} tabIndex={0} aria-label={`${dishes.length} reels, slide sideways for the next`}>
          {rounds.flatMap((round) => dishes.map((d, i) => {
            const words = quote(d);
            const copy = round !== 1; // for the eye and the mouse only
            return (
              <li key={`${round} ${d.dish_id}`} className={`poster ${i % 2 ? "dots" : ""} ${fieldOf(d.cuisine)}`} aria-current={i === front} aria-hidden={copy || undefined}>
                <Label dish={d} city={user.city} />
                <h3>{plain(d.name)}</h3>
                <div className="poster-art">
                  <Plate name={d.name} large />
                  {d.trend && <p className="poster-views"><strong>{d.trend.views.toLocaleString("en-IN", { notation: "compact", maximumFractionDigits: 1 })}</strong> views</p>}
                </div>
                <figure className="poster-said">
                  {words && <blockquote>“{words}”</blockquote>}
                  <figcaption><Source dish={d} seen={seen} skip={copy} /></figcaption>
                </figure>
                <button className="poster-place" tabIndex={copy ? -1 : undefined} id={copy ? undefined : `reel-${d.dish_id}`} onClick={() => visit({ id: d.restaurant_id, dish: d.dish_id }, `reel-${d.dish_id}`)}>Get it at {d.restaurant_name}</button>
              </li>
            );
          }))}
        </ul>
        {dishes.length > 1 && (
          <>
            <button className="side back-one" aria-label="Previous reel" onClick={() => go(-1)}><Icon name="left" /></button>
            <button className="side" aria-label="Next reel" onClick={() => go(1)}><Icon name="left" /></button>
          </>
        )}
      </div>
      {dishes.length > 1 && (
        <div className="slider-steps" role="group" aria-label="Choose a reel">
          {dishes.map((d, i) => <button key={d.dish_id} className="dot" aria-label={`Reel ${i + 1}, ${plain(d.name)}`} aria-pressed={i === front} onClick={() => go(i - (aim.current ?? nearest()) % n)} />)}
        </div>
      )}
      <p className="sr-only" aria-live="polite">{plain((dishes[front] ?? dishes[0]).name)}</p>
    </div>
  );
}
