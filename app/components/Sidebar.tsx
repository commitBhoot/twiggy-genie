import { useEffect, useRef } from "react";
import { Icon } from "./icons.tsx";
import { DIET_NAMES, fullAddress, isActive, rupees, STATUS_NAMES, words } from "./logic.ts";
import { enter } from "./Modal.tsx";
import { Plate } from "./Plate.tsx";
import type { Order, User } from "./types.ts";

export const Avatar = ({ name }: { name: string }) => <span className="avatar" aria-hidden="true">{name[0].toUpperCase()}</span>;

const MORE = [
  ["taste", "heart", "Your taste", "What you order and like most"],
  ["creator", "link", "Creator posts", "Show a dish you filmed on the Food page"],
  ["metrics", "shield", "Safety record", "What Twiggy checked and refused"],
  ["connect", "plug", "Connect an AI client", "Order from another assistant"],
] as const;

/** The account panel: who is ordering, their rules, and what they ordered before. */
export function Sidebar({ user, orders, open, inert, onClose, onReorder, onView, onLogout }: {
  user: User; orders: Order[]; open: boolean; inert: boolean; onClose: () => void;
  onReorder: (order: Order) => void; onView: (view: "profile" | "taste" | "metrics" | "connect" | "creator") => void; onLogout: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const was = useRef(open);
  useEffect(() => {
    if (open) panel.current!.scrollTop = 0;
    // visible until it is out of sight again
    if (was.current !== open) enter(panel.current!, { transform: open ? "translateX(100%)" : "none", visibility: "visible" });
    was.current = open;
  }, [open]);
  return (
    <aside className={`sidebar ${open ? "open" : ""}`} aria-label="Your account" inert={inert || !open} id="sidebar" ref={panel}>
      <div className="sidebar-head">
        <Avatar name={user.name} />
        <div><h2>{user.name}</h2><p>{user.email}</p></div>
        <button className="btn icon-only sidebar-close" aria-label="Close account" onClick={onClose}><Icon name="close" /></button>
      </div>

      <section className="rules">
        <div className="section-head"><h3>Your rules</h3><button className="btn quiet" onClick={() => onView("profile")} aria-label="Edit your rules">Edit</button></div>
        <dl>
          <div className="to"><dt><Icon name="pin" />Deliver to</dt><dd>{fullAddress(user)}</dd></div>
          <div className="eats"><dt>Diet</dt><dd>{DIET_NAMES[user.diet]}</dd></div>
          <div className="never"><dt>Never order</dt><dd>{user.allergens.map(words).join(", ") || "No allergies set"}</dd></div>
          <div className="budget"><dt>Usual budget</dt><dd>{user.budget ? rupees(user.budget) : "Not set"}</dd></div>
        </dl>
      </section>

      <section className="past">
        <h3>Past orders</h3>
        {orders.length === 0 && <p>Your orders will be listed here</p>}
        <ul>
          {orders.map((o) => {
            const date = new Date(o.placed_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
            return (
              <li key={o.order_id}>
                <Plate name={o.items[0].name} />
                <div>
                  <p>{o.restaurant}</p>
                  <p className="meta">{o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
                  <p className="meta">{rupees(o.total)}, {isActive(o) || o.status === "CANCELLED" ? STATUS_NAMES[o.status].toLowerCase() : date}</p>
                </div>
                <button className="btn" onClick={() => onReorder(o)} aria-label={`Reorder from ${o.restaurant}, ${date}`}>Reorder</button>
              </li>
            );
          })}
        </ul>
      </section>

      <nav aria-label="More">
        {MORE.map(([view, icon, title, about]) => (
          <button key={view} onClick={() => onView(view)}><Icon name={icon} /><span>{title}<small>{about}</small></span></button>
        ))}
      </nav>
      <p className="sidebar-foot"><a className="btn quiet" href="/credits">Photo and video credits</a><button className="btn quiet" onClick={onLogout}><Icon name="exit" />Log out</button></p>
    </aside>
  );
}
