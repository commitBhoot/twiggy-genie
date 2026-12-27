import { useEffect, useRef, useState } from "react";
import { DietMark, Icon } from "./icons.tsx";
import { Plate } from "./Plate.tsx";
import { allergenLine, clock, isActive, listed, rupees, STATUS_NAMES } from "./logic.ts";
import { enter } from "./Modal.tsx";
import { OrderTicket } from "./OrderTicket.tsx";
import type { Approval, Cart, CartItem, Order } from "./types.ts";

export type TicketActions = {
  setQuantity: (item: CartItem, change: number) => Promise<void>;
  review: () => Promise<void>;
  approve: () => Promise<void>;
  cancel: (order: Order) => void;
  putAway: (order: Order) => void;
  open: (dishId: string) => void;
  withFriends: () => void;
};

/** Seconds left on the approval, ticking once a second. */
function useSecondsLeft(expiresAt: number | undefined) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  return expiresAt ? Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)) : 0;
}

const PRICE_LINES = [["Dishes", "subtotal"], ["Delivery", "delivery_fee"], ["Packaging", "packaging_fee"], ["Taxes", "taxes"]] as const;

type State = "draft" | "awaiting" | "second" | "expired";
const HEADINGS: Record<State, string> = {
  draft: "Draft", awaiting: "Awaiting your approval", second: "Second approval needed", expired: "Approval expired",
};

function CartTicket({ cart, approval, left, state, budget, setQuantity, review, approve, open, withFriends, toTop }: {
  cart: Cart; approval: Approval | null; left: number; state: State; budget: number | null; toTop: () => void;
} & Pick<TicketActions, "setQuantity" | "review" | "approve" | "open" | "withFriends">) {
  const [working, setWorking] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const preview = approval?.preview;

  // the second approval always starts unticked, so a double click on Approve can never spend it
  useEffect(() => setAgreed(false), [preview?.confirmation_id, state]);

  async function run(action: () => Promise<void>) {
    if (working) return;
    setWorking(true);
    await action();
    setWorking(false);
    toTop();
  }

  return (
    <div className="ticket-shadow">
      <article className={`ticket ${state}`} aria-label={`${HEADINGS[state]}: ${cart.restaurant!.name}`}>
        <div className="band">
          <h2 className="state">{HEADINGS[state]}</h2>
          {(state === "awaiting" || state === "second") && (
            <span className="count" role="timer" aria-label={`${Math.ceil(left / 60)} minutes left to approve`}>{clock(left)}</span>
          )}
          {state === "draft" && <span>Not ordered</span>}
        </div>
        {(state === "awaiting" || state === "second") && (
          <div className="fuse" aria-hidden="true"><i style={{ transform: `scaleX(${left / preview!.expires_in_seconds})` }} /></div>
        )}
        <div className="ticket-body">
          <p className="place">{cart.restaurant!.name}</p>
          <p className="meta">{cart.restaurant!.cuisine}{cart.eta_minutes !== null && `, about ${cart.eta_minutes} min`}</p>

          <ul className="lines">
            {cart.items.map((item) => (
              <li key={`${item.eater ?? ""}${item.dish_id}`}>
                <Plate name={item.name} />
                <div>
                  <button className="link" onClick={() => open(item.dish_id)}>{item.quantity} × {item.name}</button>
                  <p className="meta"><DietMark type={item.veg_type} /><span>{allergenLine(item.allergens)}</span></p>
                  {item.accepted_allergens && <p className="warn"><Icon name="alert" />Contains {listed(item.accepted_allergens)}, released by you</p>}
                  {item.for ? <p className="meta">For {item.for}, checked against their rules</p> : <div className="stepper" role="group" aria-label={`Quantity of ${item.name}: ${item.quantity}`}>
                    <button aria-label={`One less ${item.name}`} onClick={() => { if (item.quantity === 1) toTop(); setQuantity(item, -1); }}><Icon name="minus" /></button>
                    <button aria-label={`One more ${item.name}`} onClick={() => setQuantity(item, 1)}><Icon name="plus" /></button>
                    <button className="remove" aria-label={`Remove ${item.name}`} onClick={() => { toTop(); setQuantity(item, -item.quantity); }}>Remove</button>
                  </div>}
                </div>
                <span className="num">{rupees(item.line_total)}</span>
              </li>
            ))}
          </ul>

          <dl className="prices">
            {PRICE_LINES.map(([label, key]) => cart[key] !== 0 && <div key={key}><dt>{label}</dt><dd>{rupees(cart[key])}</dd></div>)}
            <div className="total"><dt>Total</dt><dd>{rupees(cart.total)}</dd></div>
          </dl>

          {state === "draft" && cart.over_budget && <p className="warn"><Icon name="alert" />Over your usual budget{budget !== null && ` of ${rupees(budget)}`}</p>}
          {state === "draft" && cart.above_2000 && <p className="warn"><Icon name="alert" />Above ₹2,000, so it will need two approvals</p>}

          {preview && state !== "expired" && (
            <>
              <p className="deliver"><span className="meta">Deliver to</span>{preview.address}</p>
              <h3>What was checked</h3>
              <ul className="checks">{preview.checks.map((c) => <li key={c}><Icon name="check" />{c}</li>)}</ul>
              {preview.warnings.map((w) => <p className="warn" key={w}><Icon name="alert" />{w}</p>)}
            </>
          )}
        </div>

        <div className="stub">
          {state === "draft" && (
            <>
              <button className="btn primary wide" aria-disabled={working} onClick={() => run(review)}>Review order</button>
              <p className="meta">Checks price, diet and allergens. Does not order anything yet.</p>
              <button className="btn quiet" onClick={withFriends}>Order with friends</button>
            </>
          )}
          {state === "expired" && (
            <>
              <button className="btn primary wide" aria-disabled={working} onClick={() => run(review)}>Review again</button>
              <p className="meta">Nothing was ordered. Approvals last 5 minutes so the price stays right.</p>
            </>
          )}
          {state === "awaiting" && (
            <>
              <button className="btn approve wide" aria-disabled={working} onClick={() => run(approve)}>
                {preview!.approvals_needed === 2 ? `Approve ${rupees(cart.total)}, 1 of 2` : `Approve and order for ${rupees(cart.total)}`}
              </button>
              <p className="meta">Changing the ticket sends it back to draft.</p>
            </>
          )}
          {state === "second" && (
            <>
              <p className="done"><Icon name="check" />First approval given</p>
              <label className="agree">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                <span>I want to spend {rupees(cart.total)} on this order</span>
              </label>
              <button className="btn approve wide" disabled={!agreed} aria-disabled={working} onClick={() => run(approve)}>Approve again and order</button>
              <p className="meta">Orders above ₹2,000 need two approvals. Nothing is ordered yet.</p>
            </>
          )}
        </div>
      </article>
    </div>
  );
}

export function TicketRail({ cart, approval, orders, budget, sheetOpen, inert, onToggleSheet, ...actions }: {
  cart: Cart | null; approval: Approval | null; orders: Order[]; budget: number | null;
  sheetOpen: boolean; inert: boolean; onToggleSheet: () => void;
} & TicketActions) {
  const rail = useRef<HTMLDivElement>(null);
  const left = useSecondsLeft(approval?.expiresAt);
  const filled = !!cart?.items.length;
  const state: State = !approval ? "draft" : left === 0 ? "expired" : approval.step === 2 ? "second" : "awaiting";
  useEffect(() => { if (sheetOpen) enter(rail.current!.parentElement!, { opacity: 0, transform: "translateX(100%)" }); }, [sheetOpen]);
  // controls that vanish with a state change hand focus to the rail instead of losing it
  const toTop = () => {
    rail.current?.focus({ preventScroll: true });
    rail.current?.scrollTo(0, 0);
  };

  // the same when an order is cancelled or put away
  useEffect(() => { if (sheetOpen && document.activeElement === document.body) rail.current?.focus({ preventScroll: true }); }, [orders, sheetOpen]);

  const active = orders.find(isActive) ?? orders[0];
  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  const waiting = state === "awaiting" || state === "second";
  const [tone, summary, figure] = filled
    ? [state, waiting ? "Needs your approval" : state === "expired" ? HEADINGS.expired : `${count} ${count === 1 ? "item" : "items"} added to your cart`, `${rupees(cart!.total)}${waiting ? `, ${clock(left)}` : ""}`]
    : active ? ["placed", active.status === "PLACED" ? "Order placed" : STATUS_NAMES[active.status], rupees(active.total)] : [];
  if (!tone) return null;

  return (
    <aside className={`rail ${sheetOpen ? "open" : ""}`} aria-label="Order ticket" inert={inert}>
      <button className={`ticket-bar ${tone}`} aria-expanded={sheetOpen} aria-controls="ticket-rail" onClick={onToggleSheet}>
        {sheetOpen ? <span>Your order</span> : <><span key={summary}>{summary}</span><span className="num">{figure}</span></>}<b>{sheetOpen ? "Close" : waiting ? "Review" : filled ? "View cart" : "Track order"}</b><Icon name="up" />
      </button>
      <div className="rail-scroll" id="ticket-rail" ref={rail} tabIndex={-1}>
        {filled && <CartTicket cart={cart!} approval={approval} left={left} state={state} budget={budget} toTop={toTop} {...actions} />}
        {orders.map((o) => <OrderTicket key={o.order_id} order={o} cancel={actions.cancel} putAway={actions.putAway} />)}
      </div>
    </aside>
  );
}
