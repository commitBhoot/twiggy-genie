import { useCallback, useEffect, useRef, useState } from "react";
import { useVoice } from "../voice/useVoice";
import { api, ApiError } from "./api.ts";
import { Chat } from "./Chat.tsx";
import { CreatorModal } from "./Creator.tsx";
import { Composer, EMPTY, withTranscript, type Draft } from "./Composer.tsx";
import { Ask, ConnectModal, MetricsModal, ProfileModal, TasteModal, type Question } from "./Dialogs.tsx";
import { DishModal, type DishActions } from "./DishCard.tsx";
import { Food } from "./Food.tsx";
import { HostGroup, useGroup } from "./Group.tsx";
import { Plate } from "./Plate.tsx";
import { Icon, Mark } from "./icons.tsx";
import { plain } from "./logic.ts";
import { enter, refocus } from "./Modal.tsx";
import { Avatar, Sidebar } from "./Sidebar.tsx";
import { AllergyModal } from "./Allergy.tsx";
import { Served } from "./Served.tsx";
import { TicketRail } from "./Ticket.tsx";
import type { AllergyWarning, Place, Suggestions, User } from "./types.ts";
import { useChat } from "./useChat.ts";
import { useTicket } from "./useTicket.ts";

type View = "profile" | "taste" | "metrics" | "connect" | "creator" | null;
type Tab = keyof typeof TABS;
const dim = (scrim: HTMLElement | null) => { if (scrim) enter(scrim, { opacity: 0 }); };
const TABS = { food: "Food", genie: "Genie", group: "Group" };

export function Shop({ user, reload }: { user: User; reload: () => void }) {
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [tab, showTab] = useState<Tab>("food");
  const [place, setPlace] = useState<Place | null>(null);
  const [view, setView] = useState<View>(null);
  const [dishId, setDishId] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  const [live, setLive] = useState("");
  // the ticket and the account are panels over the page
  const [panel, setPanel] = useState<"menu" | "ticket" | null>(null);
  const [warning, setWarning] = useState<AllergyWarning | null>(null);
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
  const latest = useRef({ voice, tab });
  useEffect(() => { latest.current = { voice, tab }; });

  useEffect(() => {
    api<Suggestions>("recommendations").then(setSuggestions).catch(() => {});
  }, [user]);

  // an approval opens by itself, so it cannot be missed. Not over the chat on a wide screen: the answer can be typed there, and the bar shows it
  const confirmation = ticket.approval?.preview.confirmation_id;
  useEffect(() => { if (confirmation && (latest.current.tab !== "genie" || matchMedia("(max-width: 767px)").matches)) setPanel("ticket"); }, [confirmation]);
  // the last dish was removed: there is nothing left to show
  const nothing = !ticket.cart?.items.length && !ticket.railOrders.length;
  useEffect(() => { if (nothing && panel === "ticket") closePanel(); }, [nothing, panel]);

  // "nothing was ordered" from a try before must not stand beside the placed order
  useEffect(() => { if (ticket.served) setToast(null); }, [ticket.served]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.error ? 10_000 : 5000); // on a phone it covers what is under it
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

  // on the document: the focus is on neither panel nor page after a click on plain text
  useEffect(() => {
    if (!panel) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) closePanel(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [panel]);

  // the button that opened the dialog is in the account panel, which has closed since
  const closeView = () => { setView(null); refocus(".account"); };

  function closePanel() {
    setPanel(null);
    // what opened the panel takes focus back; the menu button is inert until the panel has closed
    if (panel) requestAnimationFrame(() => (panel === "menu" ? menuButton.current : document.querySelector<HTMLElement>(".ticket-bar") ?? document.querySelector<HTMLElement>(".tabs [aria-current]"))?.focus());
  }

  function send(message: string, spoken?: { edited: boolean }) {
    if (chat.busy) return;
    voice.stopSpeaking();
    setLive("Genie is working");
    chat.send(message, spoken, {
      onTool: ticket.fromTool,
      onAllergy: (w) => { setDishId(null); setWarning(w); }, // a message after the tick must not hide behind an open dish
      onDone: (reply, error) => {
        setLive(error || `Genie: ${plain(reply)}`);
        if (reply && !error && latest.current.voice.voiceReplies && latest.current.tab === "genie") latest.current.voice.speak(reply);
        ticket.refresh();
      },
    });
  }

  function setTab(next: Tab) {
    // the buttons that stop the microphone and the voice are on the Genie screen, so neither may outlive it
    if (next !== "genie") { voice.stop(); voice.stopSpeaking(); }
    showTab(next);
  }

  // an open restaurant is one step in the browser's history, so Back closes it and does not leave the site
  function visit(next: Place | null) {
    if (next && !place) history.pushState({ restaurant: true }, "");
    if (!next && history.state?.restaurant) history.back(); // popstate below closes it
    else setPlace(next);
  }
  useEffect(() => {
    const onBack = () => setPlace(null);
    addEventListener("popstate", onBack);
    return () => removeEventListener("popstate", onBack);
  }, []);

  /** The start: the Food page from the top, without a search or filters. */
  const [visits, setVisits] = useState(0);
  function home() {
    setPanel(null);
    visit(null);
    setTab("food");
    setVisits(visits + 1);
  }

  // friends change the host's cart, so the ticket follows on every screen
  const hosted = useGroup("group");
  const eating = JSON.stringify(hosted.group?.people);
  useEffect(() => { if (eating) ticket.refresh(); }, [eating]); // refresh only reads the cart again
  useEffect(() => { if (hosted.error?.status === 401) reload(); }, [hosted.error]);

  const dishActions: DishActions = {
    add: ticket.add,
    open: setDishId,
    inCart: (id) => ticket.cart?.items.find((i) => !i.for && i.dish_id === id)?.quantity ?? 0,
  };

  // the box moves from the welcome panel to the bottom of the screen with the first message
  const talking = chat.entries.some((e) => e.kind === "turn");
  const composer = (
    <Composer draft={draft} setDraft={setDraft} voice={voice} busy={chat.busy} awaiting={!!ticket.approval} onSend={send}
      onNewChat={talking ? () => { voice.stopSpeaking(); chat.reset().then(() => { ticket.voidApproval(); setDraft(EMPTY); refocus(".composer textarea"); }, fail); } : undefined} />
  );

  return (
    // Tab can stop on a chip that is half off the screen, and the browser does not bring it in by itself
    <div className="app" onFocus={(e) => { if (e.target.matches(":is(.chips, .prompts) :focus-visible")) e.target.scrollIntoView({ block: "nearest", inline: "nearest" }); }}>
      <div className="backdrop" aria-hidden="true">{["Veg Dum Biryani", "Masala Dosa", "Pani Puri", "Paneer Butter Masala"].map((name) => <Plate key={name} name={name} large />)}</div>
      <Sidebar user={user} orders={ticket.orders} open={panel === "menu"} inert={panel === "ticket"} onClose={closePanel}
        onReorder={(order) => { closePanel(); ticket.reorder(order); }}
        onView={(next) => { closePanel(); setView(next); }}
        onLogout={() => { voice.stopSpeaking(); api("auth/logout", "POST").then(reload, fail); }} />

      <div className="center" inert={panel !== null}>
        <header className="topbar">
          <button className="wordmark" aria-label="Twiggy Genie, back to the start" onClick={home}><Mark /><span>Twiggy Genie</span></button>
          <nav className="tabs" aria-label="Screens">
            {Object.entries(TABS).map(([key, name]) => <button key={key} aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key as Tab)}>{name}</button>)}
          </nav>
          <button ref={menuButton} className="account" aria-label="Your account" aria-expanded={panel === "menu"} aria-controls="sidebar" onClick={() => setPanel("menu")}><Avatar name={user.name} /></button>
        </header>
        <main>
          <h1 className="sr-only">Twiggy Genie</h1>
          {tab === "genie" && (
            <>
              <Chat entries={chat.entries} user={user} suggestions={suggestions} actions={dishActions} send={send} ask={!talking && composer} />
              {talking && composer}
            </>
          )}
          {tab === "food" && <Food key={visits} {...dishActions} user={user} picks={suggestions?.picks ?? []} place={place} visit={visit} fail={fail} less={(dish) => { ticket.setQuantity(dish, -1); }} onAddress={() => setView("profile")} askGenie={(text) => { setTab("genie"); if (chat.busy) setDraft({ text, spoken: null }); else send(text); }} />}
          {tab === "group" && <HostGroup hosted={hosted} friendsFood={!!ticket.cart?.items.some((i) => i.for)} empty={!ticket.cart?.items.length} onChange={ticket.refresh} onReview={ticket.review} onFood={() => { setTab("food"); refocus(".tabs [aria-current]"); }} fail={fail} tell={(text) => setToast({ text, error: false })} ask={setQuestion} />}
        </main>
      </div>

      {panel && <div className="scrim" ref={dim} onClick={closePanel} />}
      <TicketRail {...ticket} orders={ticket.railOrders} budget={user.budget} open={setDishId} withFriends={() => { closePanel(); setTab("group"); }}
        sheetOpen={panel === "ticket"} inert={panel === "menu"} onToggleSheet={() => setPanel(panel === "ticket" ? null : "ticket")} />

      {ticket.served && <Served key={ticket.served.order_id} order={ticket.served} onDone={ticket.clearServed} />}
      {toast && (
        <div className={`toast ${toast.error ? "bad" : ""}`} role={toast.error ? "alert" : "status"} onClick={() => setToast(null)}>
          <Icon name={toast.error ? "alert" : "check"} /><p>{toast.text}</p>
          <button className="btn icon-only" aria-label="Dismiss"><Icon name="close" /></button>
        </div>
      )}
      <p className="sr-only" role="status">{live}</p>

      {dishId && <DishModal dishId={dishId} open={setDishId} add={ticket.add} onClose={() => setDishId(null)} />}
      {warning && <AllergyModal key={warning.options.map((o) => o.dish_id).join()} warning={warning} add={ticket.add} release={ticket.release} onClose={() => setWarning(null)} />}
      {question && <Ask question={question} onClose={() => setQuestion(null)} />}
      {view === "profile" && <ProfileModal user={user} onClose={closeView} onSaved={() => { ticket.voidApproval(); reload(); ticket.refresh(); }} />}
      {view === "taste" && <TasteModal onClose={closeView} onForgotten={() => api<Suggestions>("recommendations").then(setSuggestions, fail)} />}
      {view === "metrics" && <MetricsModal onClose={closeView} />}
      {view === "creator" && <CreatorModal onClose={closeView} />}
      {view === "connect" && <ConnectModal onClose={closeView} />}
    </div>
  );
}
