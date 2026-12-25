import { useEffect, useState, type FormEvent } from "react";
import { api } from "./api.ts";
import { Icon } from "./icons.tsx";
import { closeModal, Modal } from "./Modal.tsx";
import { FoodFields, PersonFields, readProfile } from "./ProfileFields.tsx";
import type { User } from "./types.ts";

export type Question = { title: string; body: string; yes: string; no: string; run: () => void };

export const Ask = ({ question, onClose }: { question: Question; onClose: () => void }) => (
  <Modal title={question.title} onClose={onClose}>
    <p>{question.body}</p>
    <div className="actions">
      <button className="btn" onClick={(e) => closeModal(e.currentTarget)}>{question.no}</button>
      <button className="btn primary" onClick={(e) => { closeModal(e.currentTarget); question.run(); }}>{question.yes}</button>
    </div>
  </Modal>
);

export function ProfileModal({ user, onClose, onSaved }: { user: User; onClose: () => void; onSaved: () => void }) {
  const [error, setError] = useState("");
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await api("me", "PUT", readProfile(new FormData(form)));
      onSaved();
      closeModal(form);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Modal title="Edit profile" onClose={onClose}>
      <form className="fields" onSubmit={save}>
        <PersonFields user={user} />
        <FoodFields user={user} />
        {error && <p className="error" role="alert"><Icon name="alert" />{error}</p>}
        <div className="actions"><button className="btn primary">Save profile</button></div>
      </form>
    </Modal>
  );
}

export function MetricsModal({ onClose }: { onClose: () => void }) {
  const [metrics, setMetrics] = useState<Record<string, number> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<Record<string, number>>("metrics").then(setMetrics, (e: Error) => setError(e.message)); }, []);
  return (
    <Modal title="Safety record" onClose={onClose}>
      <p>What Genie did, and what the safety rules stopped, counted by the server across all accounts.</p>
      {error && <p className="error" role="alert"><Icon name="alert" />{error}</p>}
      {!metrics && !error && <p role="status">Loading</p>}
      {metrics && (
        <dl className="metrics">
          {Object.entries(metrics).map(([label, n]) => <div key={label}><dt>{label.replaceAll("_", " ")}</dt><dd>{n.toLocaleString("en-IN")}</dd></div>)}
        </dl>
      )}
    </Modal>
  );
}

export function ConnectModal({ onClose }: { onClose: () => void }) {
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const create = () => api<{ token: string }>("me/token", "POST").then((r) => { setToken(r.token); setMessage(""); }, (e: Error) => setMessage(e.message));
  const copy = () => navigator.clipboard.writeText(token).then(() => setMessage("Copied"), () => setMessage("Could not copy. Select the token instead."));
  return (
    <Modal title="Connect an AI client" onClose={onClose}>
      <p>Use Twiggy Genie from any MCP client. The same diet, allergen and approval rules apply there.</p>
      <p>Server address <code>{window.location.origin}/mcp</code></p>
      {token ? (
        <>
          <p>Send this token as the Bearer token. It acts as you, so keep it private. It is shown only once.</p>
          <code className="token">{token}</code>
          <button className="btn primary" onClick={copy}>Copy token</button>
        </>
      ) : <button className="btn primary" onClick={create}>Create MCP token</button>}
      <p role="status">{message}</p>
    </Modal>
  );
}
