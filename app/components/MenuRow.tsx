import { useEffect, useRef } from "react";
import { about } from "./about.ts";
import { DietMark, Icon } from "./icons.tsx";
import { allergenLine, rupees } from "./logic.ts";
import { Plate } from "./Plate.tsx";
import type { Dish } from "./types.ts";

/** One dish on a menu, with a stepper once some are chosen. `change` gets +1 or -1. */
export function MenuRow({ dish, count, busy, change, open }: { dish: Dish; count: number; busy?: boolean; change: (by: 1 | -1) => void; open?: () => void }) {
  const controls = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const press = (by: 1 | -1) => () => { if (!busy) { pressed.current = true; change(by); } };
  // Add and the stepper replace each other, which would drop a keyboard user back to the top of the page
  useEffect(() => {
    if (pressed.current && document.activeElement === document.body) controls.current?.querySelector<HTMLElement>("button:last-of-type")?.focus();
    pressed.current = false;
  }, [count]);
  return (
    <li>
      <Plate name={dish.name} />
      <div>
        <h3>{open ? <button className="link" onClick={open}>{dish.name}</button> : dish.name}</h3>
        <p className="about">{about(dish.name)}</p>
        <p className="meta"><DietMark type={dish.veg_type} jain={dish.jain_friendly} /></p>
        <p className="meta">Rated {dish.rating}, {dish.eta_minutes} min</p>
        <p className="meta">{allergenLine(dish.allergens)}</p>
      </div>
      <div className="pick" ref={controls}>
        <span className="num">{rupees(dish.price)}</span>
        {count === 0 ? <button className="btn" aria-label={`Add ${dish.name}`} aria-disabled={busy} onClick={press(1)}>Add</button> : (
          <div className="stepper" role="group" aria-label={`Quantity of ${dish.name}: ${count}`}>
            <button aria-label={`One less ${dish.name}`} aria-disabled={busy} onClick={press(-1)}><Icon name="minus" /></button>
            <span className="num">{count}</span>
            <button aria-label={`One more ${dish.name}`} aria-disabled={busy} onClick={press(1)}><Icon name="plus" /></button>
          </div>
        )}
      </div>
    </li>
  );
}
