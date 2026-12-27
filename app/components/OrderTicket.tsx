import { isActive, rupees, STATUS_NAMES } from "./logic.ts";
import { Plate } from "./Plate.tsx";
import type { Order, OrderStatus } from "./types.ts";

const STOPS: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const POINTS = [[12, 52], [82, 22], [152, 50], [222, 18], [292, 44]];

/** The delivery drawn as a road with five stops, filled in as far as the order has come. */
function Route({ status }: { status: OrderStatus }) {
  const at = STOPS.indexOf(status);
  return (
    <>
      <svg className="route" viewBox="0 0 304 68" aria-hidden="true">
        {POINTS.slice(1).map(([x, y], i) => {
          const [px, py] = POINTS[i];
          const mid = (px + x) / 2;
          return <path key={x} className={i < at ? "on" : ""} d={`M${px} ${py}C${mid} ${py} ${mid} ${y} ${x} ${y}`} />;
        })}
        {POINTS.map(([x, y], i) => <circle key={x} cx={x} cy={y} r={i === at ? 8 : 5} className={i === at ? "here" : i < at ? "on" : ""} />)}
      </svg>
      <ol className="stops">
        {STOPS.map((s, i) => (
          <li key={s} className={i < at ? "on" : ""} aria-current={i === at ? "step" : undefined}>{STATUS_NAMES[s]}</li>
        ))}
      </ol>
    </>
  );
}

export function OrderTicket({ order, cancel, putAway }: { order: Order; cancel: (o: Order) => void; putAway: (o: Order) => void }) {
  const cancelled = order.status === "CANCELLED";
  const time = new Date(order.placed_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  return (
    <div className="ticket-shadow">
      <article className={`ticket ${cancelled ? "cancelled" : "placed"}`} aria-label={`Order from ${order.restaurant}: ${STATUS_NAMES[order.status]}`}>
        <div className="band">
          <h2 className="state">{cancelled ? "Order cancelled" : order.status === "DELIVERED" ? "Delivered" : "Order placed"}</h2>
          <span className="num">{order.order_id.slice(-6)}</span>
        </div>
        <div className="ticket-body">
          <p className="place">{order.restaurant}</p>
          <p className="meta">Approved by you at {time}{isActive(order) && `, about ${order.eta_minutes} min`}</p>
          {!cancelled && <Route status={order.status} />}
          <ul className="lines">
            {order.items.map((i) => (
              <li key={`${i.eater ?? ""}${i.dish_id}`}><Plate name={i.name} /><span>{i.quantity} × {i.name}{i.for && <span className="meta">For {i.for}</span>}</span><span className="num">{rupees(i.price * i.quantity)}</span></li>
            ))}
          </ul>
          <dl className="prices"><div className="total"><dt>Total</dt><dd>{rupees(order.total)}</dd></div></dl>
          <p className="deliver"><span className="meta">Deliver to</span>{order.address}</p>
        </div>
        {(order.status === "PLACED" || order.status === "ACCEPTED") && (
          <div className="stub">
            <button className="btn wide" onClick={() => cancel(order)}>Cancel order</button>
            <p className="meta">You can cancel until the kitchen starts cooking.</p>
          </div>
        )}
        {!isActive(order) && <div className="stub"><button className="btn wide" onClick={() => putAway(order)}>Put ticket away</button></div>}
      </article>
    </div>
  );
}
