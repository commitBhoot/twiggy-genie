import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "./icons.tsx";
import { enter } from "./Modal.tsx";
import { Plate } from "./Plate.tsx";

/** A dish to search for, or a restaurant to open. `plate` is the dish on its picture. */
export type Hit = { name: string; note: string; plate: string; place?: string };

/** The search box with suggestions under it. A press or typing opens them, the arrow keys choose, Enter takes one, Escape closes. */
export function SearchBox({ id, text, setText, hits, visit, children }: { id: string; text: string; setText: (text: string) => void; hits: Hit[]; visit: (place: string) => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const list = useRef<HTMLUListElement>(null);
  const showing = open && hits.length > 0;
  const chosen = showing ? hits[at] : undefined;

  useEffect(() => { if (showing) enter(list.current!, { opacity: 0, transform: "translateY(-12px)" }); }, [showing]);
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: "nearest" }); }, [at]);

  const change = (value: string) => { setText(value); setAt(-1); setOpen(true); };
  const take = (hit: Hit) => {
    setOpen(false);
    setAt(-1);
    if (hit.place) visit(hit.place); else setText(hit.name);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!showing) return setOpen(true);
      // one step past either end is the text itself
      setAt((at + 1 + (e.key === "ArrowDown" ? 1 : hits.length)) % (hits.length + 1) - 1);
    } else if (e.key === "Escape" && showing) {
      e.preventDefault(); // or the browser empties the box
      setOpen(false);
      setAt(-1);
    }
  };

  return (
    <form className="food-search" role="search" onSubmit={(e) => { e.preventDefault(); if (chosen) take(chosen); else setOpen(false); }}>
      <Icon name="search" />
      <input id={id} type="search" role="combobox" aria-label="Search dishes and restaurants" aria-expanded={showing} aria-controls={`${id}-hits`} aria-autocomplete="list" aria-activedescendant={chosen && `${id}-${at}`}
        placeholder="Dish or restaurant" autoComplete="off" maxLength={80} value={text} onChange={(e) => change(e.target.value)} onClick={() => setOpen(true)} onBlur={() => { setOpen(false); setAt(-1); }} onKeyDown={onKeyDown} />
      {children}
      {showing && (
        <ul className="hits" id={`${id}-hits`} role="listbox" aria-label="Suggestions" ref={list} onMouseDown={(e) => e.preventDefault() /* the box keeps the keyboard */}>
          {hits.map((hit, i) => (
            <li key={`${hit.place ?? ""} ${hit.name}`} id={`${id}-${i}`} role="option" aria-selected={i === at} onClick={() => take(hit)}>
              <Plate name={hit.plate} /><b>{hit.name}</b><span className="meta">{hit.note}</span>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
