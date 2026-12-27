import { useEffect, useRef, useState } from "react";
import { api, ApiError, request } from "./api.ts";
import { turnsFrom } from "./logic.ts";
import type { AllergyWarning, Entry, Turn } from "./types.ts";

type Hooks = {
  onTool: (name: string, ok: boolean, data: any) => void;
  onAllergy: (warning: AllergyWarning) => void;
  /** The whole reply once a turn is over; empty when it failed. */
  onDone: (reply: string, error: string) => void;
};

export function useChat() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const lastId = useRef(0);
  const nextId = () => ++lastId.current;

  useEffect(() => {
    let current = true;
    api<{ role: string; content: string }[]>("chat")
      .then((history) => { if (current) setEntries((now) => [...turnsFrom(history, nextId), ...now]); })
      .catch(() => {});
    return () => { current = false; };
  }, []);

  function note(text: string) {
    const id = nextId();
    setEntries((list) => [...list, { id, kind: "note", text }]);
  }

  async function send(message: string, spoken: { edited: boolean } | undefined, { onTool, onAllergy, onDone }: Hooks) {
    if (busy) return;
    setBusy(true);
    const id = nextId();
    const change = (edit: (turn: Turn) => Partial<Turn>) =>
      setEntries((list) => list.map((e) => (e.id === id && e.kind === "turn" ? { ...e, ...edit(e) } : e)));
    setEntries((list) => [...list, { id, kind: "turn", user: message, spoken: !!spoken, steps: [], reply: "", error: "", done: false }]);

    let reply = "";
    let error = "";
    let finished = false;
    function onEvent(event: any) {
      if (event.type === "delta") {
        reply += event.text;
        const text = reply;
        change(() => ({ reply: text, writing: true }));
      } else if (event.type === "tool") {
        if (reply && !reply.endsWith("\n")) reply += "\n\n";
        change((t) => ({ writing: false, steps: [...t.steps, { name: event.name, args: event.args ?? {} }] }));
      } else if (event.type === "tool_result") {
        const { name, ok, result, data } = event;
        change((t) => {
          const i = t.steps.findLastIndex((s) => s.name === name && s.ok === undefined);
          return { steps: t.steps.map((s, j) => (j === i ? { ...s, ok, result, data } : s)) };
        });
        onTool(name, ok, data);
      } else if (event.type === "allergy") {
        onAllergy(event);
      } else if (event.type === "error") {
        error = event.message;
      } else if (event.type === "done") {
        finished = true;
      }
    }

    try {
      const response = await request("chat", "POST", { message, ...(spoken && { via: "voice", edited: spoken.edited }) });
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const parts = (buffer + value).split("\n\n");
        buffer = parts.pop()!;
        for (const part of parts) if (part.startsWith("data:")) onEvent(JSON.parse(part.slice(5)));
      }
      if (!finished && !error) error = "Genie stopped before finishing.";
      else if (!error && !reply.trim()) error = "Genie sent an empty answer.";
    } catch (e) {
      error = e instanceof ApiError ? e.message : "The connection was lost. Check it and try again.";
    }
    change(() => ({ error, done: true, writing: false }));
    setBusy(false);
    onDone(reply, error);
  }

  async function reset() {
    await api("chat", "DELETE");
    setEntries([]);
  }

  return { entries, busy, send, reset, note };
}
