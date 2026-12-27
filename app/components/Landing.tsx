import { SampleTicket } from "./Auth.tsx";
import { Icon, Mark } from "./icons.tsx";
import { Plate } from "./Plate.tsx";

const ROWS = [
  ["Pav Bhaji", "Chicken Kathi Roll", "Rasmalai", "Veg Hakka Noodles", "Masala Dosa", "Butter Chicken", "Pani Puri", "Quinoa Salad"],
  ["Chole Bhature", "Prawn Curry", "Gulab Jamun", "Veg Thali", "Vada Pav", "Hyderabadi Chicken Biryani", "Chilli Paneer", "Chocolate Brownie"],
];
const STEPS = [
  ["Ask", "“Something spicy and veg under ₹300, no peanuts.” Type it or say it, in English or Hinglish."],
  ["Check", "Twiggy’s own rules, not the AI, check the price, your diet, declared allergens and whether the restaurant is open."],
  ["Approve", "You get one ticket with everything on it. Nothing is ordered until you approve, and above ₹2,000 you are asked twice."],
];
const MORE = [
  ["heart", "From reel to meal", "Five of this week’s most viewed food Shorts, each with restaurants in your city that have the dish."],
  ["user", "One order, many friends", "Send a link. Everyone adds their own food, and each dish is checked against the rules of the person eating it."],
  ["plug", "Your own AI assistant", "Connect any assistant that supports MCP. It gets the same checks, and you keep the last word."],
] as const;
const QUESTIONS = [
  ["Will food really arrive?", "No. Twiggy is a working demo built for the India AI Open. The restaurants come from the competition’s dataset, orders are simulated and no money is taken."],
  ["Can I rely on it for an allergy?", "It hides every dish that declares something you avoid. It cannot know about undeclared ingredients or shared kitchens, and it says so. Always ask the restaurant too."],
  ["Can the AI order without me?", "No. An order needs a confirmation that only exists after the ticket has been checked, and it stops working if the ticket changes."],
  ["What does it remember?", "Your diet, allergies, address and past orders, to suggest food you like. You can see what it learned and make it forget."],
];

/** What a visitor sees before signing in. */
export function Landing({ enter }: { enter: (how: "login" | "account") => void }) {
  return (
    <div className="landing">
      <header>
        <a className="wordmark" href="/"><Mark />Twiggy Genie</a>
        <nav aria-label="On this page"><a href="#how">How it works</a><a href="#more">What you can do</a><a href="#questions">Questions</a></nav>
        <button className="link" onClick={() => enter("login")}>Log in</button>
        <button className="btn primary" onClick={() => enter("account")}>Create account</button>
      </header>
      <main>
        <section className="hero">
          <div>
            <h1 tabIndex={-1}>Genie finds the food. <span>You approve the order.</span></h1>
            <p>Ask in your own words. Every dish is checked against your diet, declared allergens and budget before it reaches your ticket.</p>
            <div className="hero-actions">
              <button className="btn primary" onClick={() => enter("account")}>Order food</button>
              <button className="btn" onClick={() => enter("login")}>Log in</button>
            </div>
            <dl>
              <div><dt>restaurants</dt><dd>120</dd></div>
              <div><dt>dishes</dt><dd>3,000</dd></div>
              <div><dt>cities</dt><dd>6</dd></div>
            </dl>
          </div>
          <div className="hero-scene"><Plate name="Mysore Masala Dosa" large /><SampleTicket /></div>
        </section>
        <div className="spread" aria-hidden="true">{ROWS.map((row) => <div key={row[0]}>{row.map((name) => <Plate key={name} name={name} large />)}</div>)}</div>
        <section className="steps" id="how">
          <h2>How an order happens</h2>
          <ol>{STEPS.map(([name, text]) => <li key={name}><h3>{name}</h3><p>{text}</p></li>)}</ol>
        </section>
        <section className="more" id="more">
          <Plate name="Veg Thali" large />
          <div>
            <h2>More ways to choose</h2>
            <ul>{MORE.map(([icon, name, text]) => <li key={name}><Icon name={icon} /><div><h3>{name}</h3><p>{text}</p></div></li>)}</ul>
          </div>
        </section>
        <section className="questions" id="questions">
          <h2>Good to know</h2>
          <div>{QUESTIONS.map(([question, answer]) => <details key={question}><summary>{question}<Icon name="plus" /></summary><p>{answer}</p></details>)}</div>
        </section>
        <section className="closing">
          <h2>What are you eating today?</h2>
          <button className="btn" onClick={() => enter("account")}>Order food</button>
        </section>
      </main>
      <footer>
        <p>Built for the India AI Open. Restaurants and orders are simulated.</p>
        <nav aria-label="More"><a href="/credits">Photo and video credits</a><a href="https://github.com/commitBhoot/twiggy-genie">Code on GitHub</a></nav>
      </footer>
    </div>
  );
}
