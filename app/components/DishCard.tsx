import { useEffect, useState } from "react";
import { about } from "./about.ts";
import { api, ApiError } from "./api.ts";
import { DietMark, Icon, Spice } from "./icons.tsx";
import { Plate } from "./Plate.tsx";
import { allergenLine, rupees } from "./logic.ts";
import { closeModal, Modal } from "./Modal.tsx";
import type { Dish, DishDetails, ListedDish } from "./types.ts";

export type DishActions = {
  add: (dish: Dish) => void;
  open: (dishId: string) => void;
  inCart: (dishId: string) => number;
};

export function DishCard({ dish, add, open, inCart }: { dish: ListedDish } & DishActions) {
  const count = inCart(dish.dish_id);
  return (
    <li className="pick-stub">
      <Plate name={dish.name} large />
      <div className="pick-text">
        <h3><button className="link" onClick={() => open(dish.dish_id)}>{dish.name}</button></h3>
        <p className="about">{about(dish.name)}</p>
        <p className="meta">{dish.restaurant_name && `${dish.restaurant_name}, `}{dish.eta_minutes} min, rated {dish.rating}</p>
        {dish.reasons.length > 0 && <ul className="reasons">{dish.reasons.slice(0, 2).map((r) => <li key={r}><Icon name="check" />{r}</li>)}</ul>}
        <p className="meta facts"><DietMark type={dish.veg_type} jain={dish.jain_friendly} /><Spice level={dish.spice_level} /><span>{allergenLine(dish.allergens)}</span></p>
      </div>
      <div className="tear">
        <span className="num">{rupees(dish.price)}</span>
        {count > 0 && <span className="meta">{count} added</span>}
        <button className="btn primary" onClick={() => add(dish)} aria-label={`Add ${dish.name}`}>Add</button>
      </div>
    </li>
  );
}

const FIRST = 3;

export function DishGrid({ dishes, ...actions }: { dishes: ListedDish[] } & DishActions) {
  const [all, setAll] = useState(false);
  return (
    <div>
      <ul className="dishes">{(all ? dishes : dishes.slice(0, FIRST)).map((d) => <DishCard key={d.dish_id} dish={d} {...actions} />)}</ul>
      {dishes.length > FIRST && (
        <button className="btn quiet" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${dishes.length - FIRST} more dishes`}</button>
      )}
    </div>
  );
}

export function DishModal({ dishId, onClose, open, add }: { dishId: string; onClose: () => void } & Pick<DishActions, "open" | "add">) {
  const [details, setDetails] = useState<DishDetails | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    setError("");
    api<DishDetails>(`dishes/${encodeURIComponent(dishId)}`)
      .then((d) => { if (current) setDetails(d); })
      .catch((e: ApiError) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [dishId]);

  if (!details) {
    return (
      <Modal title="Dish details" onClose={onClose}>
        {error ? <p className="error" role="alert"><Icon name="alert" />{error}</p> : <p role="status">Loading</p>}
      </Modal>
    );
  }
  const { dish, restaurant, allowed, blocked_reasons, alternatives } = details;
  return (
    <Modal title={dish.name} name onClose={onClose}>
      <Plate name={dish.name} large />
      <p className="about">{about(dish.name)}</p>
      <p className="meta">{restaurant.name}, {restaurant.cuisine}{!restaurant.is_open && ", closed now"}</p>
      {error && <p className="error" role="alert"><Icon name="alert" />{error}</p>}
      {!allowed && (
        <div className="blocked">
          <p><Icon name="alert" />Genie will not order this for you</p>
          <ul>{blocked_reasons.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      )}
      <dl className="facts-table">
        <div><dt>Price</dt><dd className="num">{rupees(dish.price)}</dd></div>
        <div><dt>Delivery</dt><dd>{dish.eta_minutes} min</dd></div>
        <div><dt>Diet</dt><dd><DietMark type={dish.veg_type} jain={dish.jain_friendly} /></dd></div>
        <div><dt>Spice</dt><dd><Spice level={dish.spice_level} /></dd></div>
        <div><dt>Allergens</dt><dd>{allergenLine(dish.allergens)}</dd></div>
        <div><dt>Ingredients</dt><dd>Not provided by the restaurant</dd></div>
      </dl>
      {allowed && (
        <button className="btn primary wide" onClick={(e) => { closeModal(e.currentTarget); add(dish); }}>Add to cart</button>
      )}
      {alternatives.length > 0 && (
        <>
          <h3>{allowed ? "Similar dishes" : "What you can have instead"}</h3>
          <ul className="alternatives">
            {alternatives.map((d) => (
              <li key={d.dish_id}>
                <div>
                  <button className="link" onClick={() => open(d.dish_id)}>{d.name}</button>
                  <p className="meta"><DietMark type={d.veg_type} jain={d.jain_friendly} /><span>{d.eta_minutes} min</span><span>{allergenLine(d.allergens)}</span></p>
                </div>
                <span className="num">{rupees(d.price)}</span>
                <button className="btn" aria-label={`Add ${d.name}`} onClick={(e) => { closeModal(e.currentTarget); add(d); }}>Add</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
