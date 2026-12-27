import { useEffect, useRef, useState, type FormEvent } from "react";
import { refocus } from "./Modal.tsx";
import { api, ApiError } from "./api.ts";
import { Icon, Mark } from "./icons.tsx";
import { Plate } from "./Plate.tsx";
import { FoodFields, PersonFields, readProfile } from "./ProfileFields.tsx";

/** A still of the product's one rule, so a visitor sees it before signing up. */
export const SampleTicket = () => (
  <figure>
    <div className="ticket-shadow">
      <div className="ticket awaiting">
        <div className="band"><p className="state">Awaiting your approval</p><span className="count">4:32</span></div>
        <div className="ticket-body">
          <p className="place">Chaat Hub 1</p>
          <ul className="lines">
            <li><Plate name="Mysore Masala Dosa" /><span>1 × Mysore Masala Dosa</span><span className="num">₹343</span></li>
            <li><Plate name="Idli Sambar" /><span>2 × Idli Sambar</span><span className="num">₹572</span></li>
          </ul>
          <ul className="checks">
            {["No peanut declared", "Vegetarian", "Restaurant is open"].map((c) => <li key={c}><Icon name="check" />{c}</li>)}
          </ul>
        </div>
      </div>
    </div>
    <figcaption>Example ticket</figcaption>
  </figure>
);

export function Auth({ start, invite, onBack, onDone }: { invite?: string; start: "login" | "account"; onBack?: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<"login" | "account" | "food">(start);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(!!onBack);

  useEffect(() => { if (moved.current) heading.current?.focus(); }, [mode]);

  function go(next: typeof mode, message = "") {
    moved.current = true;
    setMode(next);
    setError(message);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "account") return go("food");
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api(mode === "login" ? "auth/login" : "auth/signup", "POST", {
        email: form.get("email"), password: form.get("password"), profile: mode === "food" ? readProfile(form) : undefined,
      });
      onDone();
    } catch (e) {
      const { message, code } = e as ApiError;
      if (code === "EMAIL_TAKEN") go("account", message);
      else setError(message);
      setBusy(false);
    }
  }

  const title = { login: "Log in", account: "Create your account", food: "What can you eat?" }[mode];
  return (
    <div className="auth">
      <section className="auth-story">
        <a className="wordmark" href="/"><Mark />Twiggy Genie</a>
        {onBack && <button className="link" onClick={() => { onBack(); refocus(".landing h1"); }}>Back to the home page</button>}
        <h1>Genie finds the food. You approve the order.</h1>
        <p>Ask in your own words. Every dish is checked against your diet, declared allergens and budget, and nothing is ordered until you approve the ticket.</p>
        <SampleTicket />
      </section>
      <main className="auth-form">
        <form onSubmit={submit}>
          {mode !== "login" && <p className="hint">Step {mode === "account" ? 1 : 2} of 2</p>}
          <h2 ref={heading} tabIndex={-1}>{title}</h2>
          {invite && mode !== "food" && <p>{invite}</p>}
          {/* both steps stay mounted so going back keeps what was typed */}
          <div className="fields" hidden={mode === "food"}>
            <label>Email<input name="email" type="email" required maxLength={200} autoComplete="email" /></label>
            <label>
              Password
              <input name="password" type="password" required minLength={8} maxLength={200}
                autoComplete={mode === "login" ? "current-password" : "new-password"} aria-describedby={mode === "login" ? undefined : "pw-hint"} />
              {mode !== "login" && <span className="hint" id="pw-hint">At least 8 characters</span>}
            </label>
            {mode !== "login" && <PersonFields />}
          </div>
          {mode !== "login" && <div className="fields" hidden={mode !== "food"}><FoodFields required={mode === "food"} /></div>}
          {error && <p className="error" role="alert"><Icon name="alert" />{error}</p>}
          <div className="actions">
            {mode === "food" && <button type="button" className="btn" onClick={() => go("account")}>Back</button>}
            <button className="btn primary" disabled={busy}>{{ login: "Log in", account: "Next: food preferences", food: "Create account" }[mode]}</button>
          </div>
          <p>
            {mode === "login" ? "New here? " : "Already have an account? "}
            <button type="button" className="link" onClick={() => go(mode === "login" ? "account" : "login")}>
              {mode === "login" ? "Create an account" : "Log in"}
            </button>
          </p>
        </form>
      </main>
    </div>
  );
}
