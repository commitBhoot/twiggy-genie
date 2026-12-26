import { useCallback, useEffect, useRef, useState } from "react";
import { useVoice } from "../voice/useVoice";
import { api, ApiError } from "./api.ts";
import { Chat } from "./Chat.tsx";
import { Composer, EMPTY, withTranscript, type Draft } from "./Composer.tsx";
import { Ask, ConnectModal, MetricsModal, ProfileModal, type Question } from "./Dialogs.tsx";
import { DishModal, type DishActions } from "./DishCard.tsx";
import { Icon, Mark } from "./icons.tsx";
import { plain } from "./logic.ts";
import { Sidebar } from "./Sidebar.tsx";
import { TicketRail } from "./Ticket.tsx";
import type { Suggestions, User } from "./types.ts";
import { useChat } from "./useChat.ts";
import { useTicket } from "./useTicket.ts";

type View = "profile" | "metrics" | "connect" | null;

export function Shop({ user, reload }: { user: User; reload: () => void }) {
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [view, setView] = useState<View>(null);
  const [dishId, setDishId] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  const [live, setLive] = useState("");
  // on narrow screens the sidebar and the ticket are panels over the conversation
  const [panel, setPanel] = useState<"menu" | "ticket" | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  const chat = useChat();
  const fail = (e: unknown) => {
    if ((e as ApiError).status === 401) reload();
    setToast({ text: (e as Error).message, error: true });
  };
  const ticket = useTicket({
    fail, announce: setLive, ask: setQuestion,
    tell: (text) => setToast({ text, error: false }),
    note: (text) => { chat.note(text); setLive(text); },
  });
  const voice = useVoice(useCallback((heard: string) => {
    setDraft((d) => withTranscript(d, heard));
    setLive(`Heard: ${heard}. Edit it if needed, then send.`);
  }, []));
  // a reply can finish long after it was asked for, so speak with the settings of that moment
  const latestVoice = useRef(voice);
  useEffect(() => { latestVoice.current = voice; });

  useEffect(() => {
    api<{ title: string; picks: Suggestions["dishes"]; specials: Suggestions["dishes"] }>("recommendations").then(({ title, picks, specials }) => {
      // a dish in both lists keeps its place and its personal reasons
      const dishes = new Map([...picks, ...specials, ...picks].map((d) => [d.dish_id, d]));
      setSuggestions({ title, dishes: [...dishes.values()] });
    }).catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!toast || toast.error) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const closePanel = () => setPanel(null);
    const sizes = [matchMedia("(min-width: 768px)"), matchMedia("(min-width: 1200px)")];
    sizes.forEach((s) => s.addEventListener("change", closePanel));
    return () => sizes.forEach((s) => s.removeEventListener("change", closePanel));
  }, []);

  useEffect(() => {
    if (panel === "menu") document.querySelector<HTMLElement>(".sidebar-close")?.focus();
  }, [panel]);

  function closePanel() {
    setPanel(null);
    // what opened the panel takes focus back; the menu button is inert until the panel has closed
    if (panel) requestAnimationFrame(() => (panel === "menu" ? menuButton.current : document.querySelector<HTMLElement>(".ticket-bar"))?.focus());
  }

  function send(message: string, spoken?: { edited: boolean }) {
    if (chat.busy) return;
    voice.stopSpeaking();
    setLive("Genie is working");
    chat.send(message, spoken, {
      onTool: ticket.fromTool,
      onDone: (reply, error) => {
        setLive(error || `Genie: ${plain(reply)}`);
        if (reply && !error && latestVoice.current.voiceReplies) latestVoice.current.speak(reply);
        ticket.refresh();
      },
    });
  }

  const dishActions: DishActions = {
    add: ticket.add,
    open: setDishId,
    inCart: (id) => ticket.cart?.items.find((i) => i.dish_id === id)?.quantity ?? 0,
  };

  return (
    <div className="app" onKeyDown={(e) => { if (e.key === "Escape" && panel) closePanel(); }}>
      <Sidebar user={user} orders={ticket.orders} open={panel === "menu"} inert={panel === "ticket"} busy={chat.busy} onClose={closePanel}
        onNewChat={() => { closePanel(); voice.stopSpeaking(); chat.reset().then(() => { ticket.voidApproval(); setDraft(EMPTY); }, fail); }}
        onReorder={(order) => { closePanel(); ticket.reorder(order); }}
        onView={(next) => { closePanel(); setView(next); }}
        onLogout={() => { voice.stopSpeaking(); api("auth/logout", "POST").then(reload, fail); }} />

      <div className="center" inert={panel !== null}>
        <header className="topbar">
          <button ref={menuButton} className="btn icon-only" aria-label="Open menu" aria-expanded={panel === "menu"} aria-controls="sidebar" onClick={() => setPanel("menu")}><Icon name="menu" /></button>
          <p className="wordmark"><Mark />Twiggy Genie</p>
        </header>
        <main>
          <h1 className="sr-only">Twiggy Genie</h1>
          <Chat entries={chat.entries} user={user} suggestions={suggestions} actions={dishActions} send={send} />
          <Composer draft={draft} setDraft={setDraft} voice={voice} busy={chat.busy} awaiting={!!ticket.approval} onSend={send} />
        </main>
      </div>

      {panel && <div className="scrim" onClick={closePanel} />}
      <TicketRail {...ticket} orders={ticket.railOrders} budget={user.budget} open={setDishId}
        sheetOpen={panel === "ticket"} inert={panel === "menu"} onToggleSheet={() => setPanel(panel === "ticket" ? null : "ticket")} />

      {toast && (
        <div className={`toast ${toast.error ? "bad" : ""}`} role={toast.error ? "alert" : "status"}>
          <Icon name={toast.error ? "alert" : "check"} /><p>{toast.text}</p>
          <button className="btn icon-only" aria-label="Dismiss" onClick={() => setToast(null)}><Icon name="close" /></button>
        </div>
      )}
      <p className="sr-only" role="status">{live}</p>

      {dishId && <DishModal dishId={dishId} open={setDishId} add={ticket.add} onClose={() => setDishId(null)} />}
      {question && <Ask question={question} onClose={() => setQuestion(null)} />}
      {view === "profile" && <ProfileModal user={user} onClose={() => setView(null)} onSaved={() => { ticket.voidApproval(); reload(); ticket.refresh(); }} />}
      {view === "metrics" && <MetricsModal onClose={() => setView(null)} />}
      {view === "connect" && <ConnectModal onClose={() => setView(null)} />}
    </div>
  );
}
