import { useEffect, useRef } from "react";
import { enter } from "./Modal.tsx";
import { Plate } from "./Plate.tsx";
import type { Order } from "./types.ts";

/** An approved order is served: the cover lifts off its first dish. Leaves by itself, or on a press. The ticket and the spoken status say the same, so a screen reader skips it. */
export function Served({ order, onDone }: { order: Order; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const part = (name: string) => el.querySelector(name)!;
    const text = { opacity: 0, transform: "translateY(16px)" };
    const moves = [
      enter(el, { opacity: 0 }, { duration: 200 }),
      enter(part(".served-dish"), { opacity: 0, transform: "translateY(40px)" }, { duration: 400 }),
      part(".cover").animate([{}, { opacity: 1, offset: 0.55 }, { transform: "translateY(-170px) rotate(-14deg)", opacity: 0 }], { duration: 800, delay: 650, easing: "cubic-bezier(0.6, 0, 0.3, 1)", fill: "forwards" }),
      enter(part(".served-plate"), { opacity: 0, transform: "scale(0.7)" }, { duration: 600, delay: 760 }),
      ...[...el.querySelectorAll(".rays path")].map((p, i) => p.animate([{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, offset: 0.4 }, { opacity: 0, transform: "translateY(-8px)" }], { duration: 900, delay: 1250 + i * 80, fill: "both" })),
      enter(part("h2"), text, { delay: 900 }),
      enter(part("p"), text, { delay: 1000 }),
      el.animate([{}, { opacity: 0 }], { duration: 300, delay: 2900, fill: "forwards" }),
    ];
    const timer = setTimeout(onDone, 3200);
    return () => { clearTimeout(timer); for (const m of moves) m.cancel(); };
  }, []);
  return (
    <div className="served" ref={ref} aria-hidden="true" onClick={onDone}>
      <div className="served-dish">
        <svg className="rays" viewBox="0 0 120 60"><path d="M26 54 16 30" /><path d="M60 46V18" /><path d="M94 54l10-24" /></svg>
        <div className="served-plate"><Plate name={order.items[0].name} large /></div>
        <svg className="cover" viewBox="0 0 280 180">
          <circle cx="140" cy="16" r="11" fill="#eef1ea" /><path d="M18 158a122 128 0 0 1 244 0z" fill="#d9ded4" />
          <path d="M52 132c6-44 34-76 72-84" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" /><rect x="4" y="156" width="272" height="16" rx="8" fill="#b9c1b3" />
        </svg>
      </div>
      <h2>Order placed</h2>
      <p>{order.restaurant}, about {order.eta_minutes} min</p>
    </div>
  );
}
