import { useState } from "react";
import { DietMark, Icon } from "./icons.tsx";
import { listed as list, rupees } from "./logic.ts";
import { closeModal, Modal } from "./Modal.tsx";
import { Plate } from "./Plate.tsx";
import type { AllergyWarning, ListedDish } from "./types.ts";

/** Shown when a wish in the chat needs an allergen of the user: safe dishes first, then the tick that lets one dish through. */
export function AllergyModal({ warning, add, release, onClose }: {
  warning: AllergyWarning; add: (dish: ListedDish) => void; release: (dish: ListedDish, allergens: string[]) => void; onClose: () => void;
}) {
  const { allergens, in_profile, options, alternatives } = warning;
  const [chosen, setChosen] = useState(options[0]);
  const [agreed, setAgreed] = useState(false);
  return (
    <Modal title={in_profile ? `Oh no, you're allergic to ${list(allergens)}` : `Oh no, you told Genie no ${list(allergens)}`} onClose={onClose}>
      <p className="allergy-note"><Icon name="alert" /><span>{options.length === 1 ? `${options[0].name} contains` : "What you asked for contains"} {list(allergens)}, so Genie won't order it.</span></p>
      {alternatives.length > 0 && (
        <section>
          <h3>Similar, with no {list(allergens)} declared</h3>
          <ul className="alternatives">
            {alternatives.map((d) => (
              <li key={d.dish_id}>
                <Plate name={d.name} />
                <div>
                  <b>{d.name}</b>
                  <p className="meta"><DietMark type={d.veg_type} jain={d.jain_friendly} /><span>{d.restaurant_name}, {d.eta_minutes} min</span></p>
                </div>
                <span className="num">{rupees(d.price)}</span>
                <button className="btn primary" aria-label={`Add ${d.name}`} onClick={(e) => { closeModal(e.currentTarget); add(d); }}>Add</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="allergy-anyway">
        <h3>Still want it?</h3>
        {options.length > 1 && (
          <fieldset>
            <legend className="sr-only">Which dish</legend>
            {options.map((d) => (
              <label key={d.dish_id}>
                <input type="radio" name="risky" checked={d === chosen} onChange={() => { setChosen(d); setAgreed(false); }} />
                <span>{d.name}, {rupees(d.price)}<span className="meta">{d.restaurant_name}, contains {list(d.clash)}</span></span>
              </label>
            ))}
          </fieldset>
        )}
        <label className="agree">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>I know {chosen.name} contains {list(chosen.clash)}. Release my allergy for this dish.</span>
        </label>
        <p className="meta">It counts for this one dish only, and your allergy stays on for everything else. If you have ever had a serious reaction, please don't order it.</p>
        <button className="btn wide" disabled={!agreed} onClick={(e) => { closeModal(e.currentTarget); release(chosen, chosen.clash); }}>Add {chosen.name} anyway</button>
      </section>
    </Modal>
  );
}
