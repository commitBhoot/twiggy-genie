import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api.ts";
import type { Question } from "./Dialogs.tsx";
import { isActive, listed, mergeOrders, rupees, sameCart, STATUS_NAMES } from "./logic.ts";
import type { Approval, Cart, CartItem, Order, Preview } from "./types.ts";

type Tell = {
  /** Short confirmation, shown and read out. */
  tell: (text: string) => void;
  fail: (error: unknown) => void;
  /** Read out only. */
  announce: (text: string) => void;
  /** A line in the conversation, also read out. */
  note: (text: string) => void;
  ask: (question: Question) => void;
};

/** The cart, its approval and the orders. Works without the chat; the chat feeds its tool results in through `fromTool`. */
export function useTicket({ tell, fail, announce, note, ask }: Tell) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  /** Orders that were on the way at some point while this page was open; they keep a ticket until put away. */
  const [onRail, setOnRail] = useState<string[]>([]);
  /** The order approved a moment ago, while its animation plays. */
  const [served, setServed] = useState<Order | null>(null);
  const latest = useRef<Cart | null>(null);
  const statuses = useRef(new Map<string, string>());
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  // cart calls run one at a time, so a slow reply can never overwrite a newer cart
  function inOrder<T>(job: () => Promise<T>) {
    const result = queue.current.then(job);
    queue.current = result.catch(() => {});
    return result;
  }

  /** Shows a cart. An approval survives only while it still describes exactly this cart. */
  function showCart(next: Cart) {
    latest.current = next;
    setCart(next);
    setApproval((a) => (a && sameCart(a.preview, next) ? a : null));
  }

  function showPreview(preview: Preview) {
    latest.current = preview;
    setCart(preview);
    setApproval({ preview, expiresAt: Date.now() + preview.expires_in_seconds * 1000, step: 1 });
    announce(`Awaiting your approval: ${rupees(preview.total)} at ${preview.restaurant?.name}. ${preview.checks.join(", ")}. ${preview.warnings.join(" ")} Expires in ${Math.round(preview.expires_in_seconds / 60)} minutes.`);
  }

  const refresh = () => inOrder(() => api<Cart>("cart")).then(showCart).catch(() => {});

  function showOrders(incoming: Order[]) {
    for (const o of incoming) {
      const before = statuses.current.get(o.order_id);
      if (before && before !== o.status) note(`Your ${o.restaurant} order: ${STATUS_NAMES[o.status].toLowerCase()}`);
      statuses.current.set(o.order_id, o.status);
    }
    setOrders((known) => mergeOrders(known, incoming));
    const active = incoming.filter(isActive).map((o) => o.order_id);
    setOnRail((ids) => [...new Set([...ids, ...active])]);
  }

  function placed(order: Order) {
    showOrders([order]);
    setServed(order);
    latest.current = null;
    setApproval(null);
    setCart(null);
    refresh();
  }

  useEffect(() => {
    refresh();
    api<Order[]>("orders").then(showOrders).catch(() => {});
    let source: EventSource, again: ReturnType<typeof setTimeout>;
    const listen = () => {
      source = new EventSource("/api/orders/stream");
      source.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (Array.isArray(data)) showOrders(data);
      };
      // the browser reconnects by itself, except after an error page
      source.onerror = () => { if (source.readyState === EventSource.CLOSED) again = setTimeout(listen, 5000); };
    };
    listen();
    return () => { source.close(); clearTimeout(again); };
  }, []); // everything used above only touches refs and state setters

  useEffect(() => {
    if (!approval) return;
    const timer = setTimeout(() => announce("Approval expired. Nothing was ordered."), approval.expiresAt - Date.now());
    return () => clearTimeout(timer);
  }, [approval?.expiresAt]);

  /** Runs a change that may meet another restaurant's dishes on the ticket, and asks before replacing them. */
  async function change<T extends Cart>(run: (replace_cart?: boolean) => Promise<T>, done: (cart: T) => void, replace_cart?: boolean) {
    try {
      const next = await inOrder(() => run(replace_cart));
      showCart(next);
      done(next);
    } catch (e) {
      if ((e as ApiError).code !== "OTHER_RESTAURANT") return fail(e);
      ask({
        title: "Replace your ticket?",
        body: `Your ticket already has dishes from ${latest.current?.restaurant?.name ?? "another restaurant"}, and this would replace them.`,
        yes: "Replace ticket", no: "Keep current ticket",
        run: () => { change(run, done, true); },
      });
    }
  }

  const add = ({ dish_id, name }: { dish_id: string; name: string }) => change(
    (replace_cart) => api<Cart>("cart", "POST", { dish_id, quantity: 1, mode: "add", replace_cart }), () => announce(`Added ${name} to your cart`)); // the bar at the bottom shows it

  /** Only the tick in the allergy warning leads here. */
  const release = ({ dish_id, name }: { dish_id: string; name: string }, allergens: string[]) => change(
    (replace_cart) => api<Cart>("cart/release", "POST", { dish_id, allergens, replace_cart }),
    () => note(`You released ${listed(allergens)} for ${name}. It is in your cart, and your allergy stays on for everything else`));

  /** A past order as it can be ordered today. What changed stays on screen until it is dismissed. */
  const reorder = (order: Order) => change(
    (replace_cart) => api<Cart & { changes: { name: string; change: string }[] }>(`orders/${order.order_id}/repeat`, "POST", { replace_cart }),
    ({ changes }) => (changes.length ? fail(new Error(changes.map((c) => `${c.name}. ${c.change}`).join(". "))) : tell("Your past order is on the ticket")));

  async function setQuantity(item: { dish_id: string; name: string }, change: number) {
    try {
      const next = await inOrder(() => {
        // read when the call runs, so quick repeated clicks each count
        const have = latest.current?.items.find((i) => !i.for && i.dish_id === item.dish_id)?.quantity ?? 0;
        return api<Cart>("cart", "POST", { dish_id: item.dish_id, quantity: Math.max(0, have + change), mode: "set" }).then((c) => { showCart(c); return c; });
      });
      const now = next.items.find((i) => !i.for && i.dish_id === item.dish_id)?.quantity;
      announce(`${now ? `${now} × ${item.name}` : `${item.name} removed`}. Total ${rupees(next.total)}. Draft.`);
    } catch (e) {
      fail(e);
    }
  }

  async function review() {
    try {
      showPreview(await inOrder(() => api<Preview>("orders/preview", "POST")));
    } catch (e) {
      fail(e);
      refresh();
      api<Order[]>("orders").then(showOrders).catch(() => {}); // it may have been ordered from another tab
    }
  }

  async function approve() {
    if (!approval) return;
    const { step, second, preview: { confirmation_id, total } } = approval;
    try {
      const result = await inOrder(() => api<{ status: string; confirmation_id?: string; order?: Order }>("orders/approve", "POST", { confirmation_id: second ?? confirmation_id, step }));
      if (result.order) {
        note(`You approved ${rupees(total)}. Order placed with ${result.order.restaurant}`);
        placed(result.order);
      } else {
        setApproval((a) => (a?.preview.confirmation_id === confirmation_id ? { ...a, step: 2, second: result.confirmation_id } : a));
        announce(`First approval given. ${rupees(total)} is above ₹2,000, so approve a second time to order.`);
      }
    } catch (e) {
      const { status, code } = e as ApiError;
      // a refusal voids the approval; after a lost reply the order may exist, so look before asking again
      if (status >= 400 && status < 500) setApproval(null);
      // the server words this one for an AI client
      fail(code === "BAD_CONFIRMATION" ? new Error("The ticket changed or the approval ran out, so nothing was ordered. Review it again.") : e);
      refresh();
      api<Order[]>("orders").then(showOrders).catch(() => {});
    }
  }

  const cancel = (order: Order) => ask({
    title: "Cancel this order?",
    body: `${order.restaurant}, ${rupees(order.total)}. This cannot be undone.`,
    yes: "Cancel order", no: "Keep order",
    run: () => { api<Order>(`orders/${order.order_id}/cancel`, "POST").then((o) => showOrders([o]), fail); },
  });

  /** A finished tool call from the chat. */
  function fromTool(name: string, ok: boolean, data: any) {
    if (name === "preview_order") {
      if (ok && data?.confirmation_id) showPreview(data);
      else setApproval(null);
    } else if (ok && data?.order_id) {
      if (name === "place_order") placed(data);
      else showOrders([data]);
    } else if (ok && Array.isArray(data?.items)) showCart(data);
  }

  return {
    cart, approval, orders, railOrders: orders.filter((o) => onRail.includes(o.order_id)),
    served, clearServed: () => setServed(null),
    add, release, reorder,
    putAway: (order: Order) => setOnRail((ids) => ids.filter((id) => id !== order.order_id)),
    voidApproval: useCallback(() => setApproval(null), []),
    setQuantity, review, approve, cancel, refresh, fromTool,
  };
}
