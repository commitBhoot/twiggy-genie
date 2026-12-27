import { DIET_NAMES, words } from "./logic.ts";
import type { User } from "./types.ts";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

export function PersonFields({ user }: { user?: User }) {
  return (
    <>
      <label>Name<input name="name" defaultValue={user?.name} required pattern=".*\S.*" title="Enter your name" maxLength={80} autoComplete="name" /></label>
      <label>City<select name="city" defaultValue={user?.city}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label>
        Delivery address
        <input name="address" defaultValue={user?.address} maxLength={200} placeholder="Flat, street, area" autoComplete="street-address" />
      </label>
    </>
  );
}

export function FoodFields({ user, required = true }: { user?: User; required?: boolean }) {
  return (
    <>
      <fieldset className="choices">
        <legend>Diet</legend>
        {Object.entries(DIET_NAMES).map(([value, label]) => (
          <label key={value}><input type="radio" name="diet" value={value} defaultChecked={user?.diet === value} required={required} />{label}</label>
        ))}
      </fieldset>
      <fieldset className="choices">
        <legend>Allergies</legend>
        {ALLERGENS.map((a) => (
          <label key={a}><input type="checkbox" name="allergens" value={a} defaultChecked={user?.allergens.includes(a)} />{words(a)[0].toUpperCase() + words(a).slice(1)}</label>
        ))}
      </fieldset>
      <p className="hint">Dishes that declare these are never offered or ordered. Restaurants do not list full ingredients, so ask them about severe allergies.</p>
      <label>
        Usual budget per order (₹), optional
        <input name="budget" type="number" inputMode="numeric" min={1} max={100000} defaultValue={user?.budget ?? ""} />
      </label>
    </>
  );
}

export const readProfile = (form: FormData) => ({
  name: form.get("name"), city: form.get("city"), address: form.get("address"), diet: form.get("diet"),
  allergens: form.getAll("allergens"), budget: form.get("budget") ? Number(form.get("budget")) : null,
});
