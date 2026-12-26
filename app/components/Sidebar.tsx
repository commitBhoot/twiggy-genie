import { Icon, Mark } from "./icons.tsx";
import { DIET_NAMES, isActive, rupees, STATUS_NAMES, words } from "./logic.ts";
import type { Order, User } from "./types.ts";

export function Sidebar({ user, orders, open, inert, busy, onClose, onNewChat, onReorder, onView, onLogout }: {
  user: User; orders: Order[]; open: boolean; inert: boolean; busy: boolean; onClose: () => void; onNewChat: () => void;
  onReorder: (order: Order) => void; onView: (view: "profile" | "taste" | "metrics" | "connect" | "creator") => void; onLogout: () => void;
}) {
  return (
    <aside className={`sidebar ${open ? "open" : ""}`} aria-label="Profile and orders" inert={inert} id="sidebar">
      <div className="sidebar-head">
        <p className="wordmark"><Mark />Twiggy Genie</p>
        <button className="btn icon-only sidebar-close" aria-label="Close menu" onClick={onClose}><Icon name="close" /></button>
      </div>
      <button className="btn new-chat" disabled={busy} onClick={onNewChat}><Icon name="plus" />New chat</button>

      <section>
        <div className="section-head"><h2>Your rules</h2><button className="link" onClick={() => onView("profile")} aria-label="Edit profile">Edit</button></div>
        <dl className="rules">
          <div><dt>Deliver to</dt><dd>{user.address}, {user.city}</dd></div>
          <div><dt>Diet</dt><dd>{DIET_NAMES[user.diet]}</dd></div>
          <div><dt>Never order</dt><dd>{user.allergens.map(words).join(", ") || "No allergies set"}</dd></div>
          <div><dt>Usual budget</dt><dd>{user.budget ? rupees(user.budget) : "Not set"}</dd></div>
        </dl>
      </section>

      <section className="past">
        <h2>Past orders</h2>
        {orders.length === 0 && <p>Your orders will be listed here</p>}
        <ul>
          {orders.map((o) => {
            const date = new Date(o.placed_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
            return (
              <li key={o.order_id}>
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

      <nav aria-label="Account">
        <button onClick={() => onView("profile")}><Icon name="user" />{user.name}</button>
        <button onClick={() => onView("taste")}><Icon name="heart" />Your taste</button>
        <button onClick={() => onView("creator")}><Icon name="link" />Creator posts</button>
        <button onClick={() => onView("metrics")}><Icon name="shield" />Safety record</button>
        <button onClick={() => onView("connect")}><Icon name="plug" />Connect an AI client</button>
        <a href="/credits"><Icon name="image" />Photo and video credits</a>
        <button onClick={onLogout}><Icon name="exit" />Log out</button>
      </nav>
    </aside>
  );
}
