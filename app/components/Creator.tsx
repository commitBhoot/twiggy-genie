import { useEffect, useState, type FormEvent } from "react";
import { api } from "./api.ts";
import { Icon } from "./icons.tsx";
import { rupees } from "./logic.ts";
import { Modal } from "./Modal.tsx";
import type { CreatorPage, CreatorPost, SearchResults } from "./types.ts";

const STATUS = { pending: "Waiting for review", approved: "Shown on the Food page", rejected: "Not accepted" };

const About = ({ post }: { post: CreatorPost }) => (
  <>
    <h3>{post.dish}</h3>
    <p className="meta">{post.restaurant}, {post.city}</p>
    <p>{post.line}</p>
    <p className="meta"><a href={post.url} target="_blank" rel="noopener noreferrer">Video by @{post.handle}</a>. {post.brand ? `Paid partnership with ${post.brand}` : "Not paid"}</p>
  </>
);

/** Link a video to a dish, see how your posts do, and, for a reviewer, decide what is shown. */
export function CreatorModal({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState<CreatorPage | null>(null);
  const [dishes, setDishes] = useState<{ dish_id: string; name: string; price: number; place: string }[] | null>(null);
  const [paid, setPaid] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const failed = (e: Error) => setError(e.message);
  const load = () => api<CreatorPage>("creator/posts").then(setPage);
  useEffect(() => { load().catch(failed); }, []);

  const act = (path: string, method: string, body?: object) => {
    setBusy(true);
    setError("");
    return api(path, method, body).then(load).then(() => true, (e) => { failed(e); return false; }).finally(() => setBusy(false));
  };
  const find = (query: string) => {
    if (!query.trim()) return;
    setError("");
    api<SearchResults>(`restaurants?limit=5&query=${encodeURIComponent(query)}`)
      .then((r) => setDishes(r.results.flatMap((s) => s.dishes.slice(0, 2).map((d) => ({ ...d, place: s.name }))).slice(0, 6)), failed);
  };
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget, data = new FormData(form);
    if (!data.get("dish_id")) return setError("Find the dish in your video and choose it");
    const done = await act("creator/posts", "POST", { url: data.get("url"), handle: data.get("handle"), dish_id: data.get("dish_id"), line: data.get("line"), paid, brand: data.get("brand") });
    setSent(done);
    if (done) { form.reset(); setDishes(null); setPaid(null); }
  }

  return (
    <Modal title="Creator posts" onClose={onClose}>
      <p>Link your own Instagram reel or YouTube Short to a dish. People see it on the Food page and can order the dish from there. Each post is checked by a person first.</p>
      <form className="fields" onSubmit={submit} onChange={() => setSent(false)}>
        <label>Link to your video<input name="url" type="url" required maxLength={300} placeholder="https://www.instagram.com/reel/..." /></label>
        <label>Your name there<input name="handle" required maxLength={31} placeholder="@name" /></label>
        <label>Dish in the video
          <span className="find"><input id="find-dish" maxLength={80} placeholder="Masala dosa" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); find(e.currentTarget.value); } }} />
            <button type="button" className="btn" onClick={() => find(document.querySelector<HTMLInputElement>("#find-dish")!.value)}>Find</button></span>
        </label>
        {dishes && (dishes.length ? (
          <fieldset className="choices"><legend>Choose the dish</legend>
            {dishes.map((d) => <label key={d.dish_id}><input type="radio" name="dish_id" value={d.dish_id} required />{d.name}, {d.place}, {rupees(d.price)}</label>)}
          </fieldset>
        ) : <p role="status">No dish like that in your city fits your food rules.</p>)}
        <label>One line about it<input name="line" required maxLength={140} /></label>
        <fieldset className="choices"><legend>Did a brand pay you or give you something for this?</legend>
          <label><input type="radio" name="paid" required checked={paid === true} onChange={() => setPaid(true)} />Yes</label>
          <label><input type="radio" name="paid" required checked={paid === false} onChange={() => setPaid(false)} />No</label>
        </fieldset>
        {paid && <label>Brand name<input name="brand" required maxLength={40} /><span className="hint">Your post will say “Paid partnership with” this brand</span></label>}
        {error && <p className="error" role="alert"><Icon name="alert" />{error}</p>}
        {sent && <p role="status">Sent for review. It is not on the Food page yet.</p>}
        <div className="actions"><button className="btn primary" disabled={busy}>Send for review</button></div>
      </form>

      {!!page?.review.length && (
        <section><h2>To review</h2>
          <ul className="posts">{page.review.map((p) => (
            <li key={p.id}><About post={p} />
              <div className="actions">
                <button className="btn" disabled={busy} onClick={() => act(`creator/posts/${p.id}/review`, "POST", { approve: false })}>{p.status === "approved" ? "Take down" : "Reject"}</button>
                {p.status === "pending" && <button className="btn primary" disabled={busy} onClick={() => act(`creator/posts/${p.id}/review`, "POST", { approve: true })}>Approve</button>}
              </div>
            </li>
          ))}</ul>
        </section>
      )}
      {!!page?.mine.length && (
        <section><h2>Your posts</h2>
          <ul className="posts">{page.mine.map((p) => (
            <li key={p.id}><About post={p} />
              <p>{STATUS[p.status]}{p.status === "approved" && `. Opened by ${p.opened} people, ordered by ${p.ordered}`}</p>
              <div className="actions"><button className="btn" disabled={busy} onClick={() => act(`creator/posts/${p.id}`, "DELETE")}>Delete</button></div>
            </li>
          ))}</ul>
          <p className="hint">These count different people, not taps. They go up in steps of 5, so nobody can be recognised.</p>
        </section>
      )}
    </Modal>
  );
}
