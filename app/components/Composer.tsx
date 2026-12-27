import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from "react";
import type { useVoice } from "../voice/useVoice";
import { Icon } from "./icons.tsx";

/** `spoken` is what voice recognition heard, or null when the message was typed. */
export type Draft = { text: string; spoken: string | null };
export const EMPTY: Draft = { text: "", spoken: null };

/** Adds a transcript to the draft. Text typed around it makes the result count as edited. */
export function withTranscript({ text, spoken }: Draft, heard: string): Draft {
  const next = [text.trim(), heard].filter(Boolean).join(" ");
  return { text: next, spoken: !text.trim() || text === spoken ? next : heard };
}

/** The last few seconds of the user's own voice: new sound comes in at the right, and a pause is flat. */
function Waveform({ level }: { level: number }) {
  const [levels, setLevels] = useState<number[]>(() => Array(40).fill(0));
  const now = useRef(level);
  now.current = level;
  useEffect(() => {
    const timer = setInterval(() => setLevels((past) => [...past.slice(1), now.current]), 60);
    return () => clearInterval(timer);
  }, []);
  return <span className="wave" aria-hidden="true">{levels.map((l, i) => <i key={i} style={{ transform: `scaleY(${Math.max(0.08, l)})` }} />)}</span>;
}

const VOICE_STATES = { idle: "", listening: "Listening", processing: "Writing down what you said", speaking: "Genie is speaking" };

export function Composer({ draft, setDraft, voice, busy, awaiting, onSend, onNewChat }: {
  draft: Draft; setDraft: (d: Draft) => void; voice: ReturnType<typeof useVoice>; busy: boolean; awaiting: boolean;
  onSend: (text: string, spoken?: { edited: boolean }) => void; onNewChat?: () => void;
}) {
  const listening = voice.state === "listening";
  const message = draft.text.trim();

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!message || busy) return;
    onSend(message, draft.spoken === null ? undefined : { edited: message !== draft.spoken.trim() });
    setDraft(EMPTY);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
  }

  function toggleMic() {
    if (voice.state === "processing") return;
    if (listening) return voice.stop();
    voice.stopSpeaking();
    voice.start();
  }

  return (
    <form className="composer" onSubmit={submit}>
      <div className="composer-inner">
        {voice.state !== "idle" && (
          <div className={`voice-state ${voice.state}`}>
            <span>{VOICE_STATES[voice.state]}</span>
            {voice.state === "speaking" && <button type="button" className="btn quiet" onClick={voice.stopSpeaking}><Icon name="stop" />Stop speaking</button>}
          </div>
        )}
        {voice.error && <p className="error" role="alert"><Icon name="alert" />{voice.error}</p>}
        <div className="composer-row">
          <button type="button" className={`mic ${voice.state}`} style={{ "--level": listening ? voice.level : 0 } as CSSProperties} onClick={toggleMic} disabled={!voice.canListen} aria-disabled={voice.state === "processing"}
            aria-label={listening ? "Stop listening" : "Speak your order"}>
            <Icon name={listening ? "stop" : "mic"} />
          </button>
          {listening && <Waveform level={voice.level} />}
          <textarea rows={1} autoFocus={busy} aria-label="Message Genie" placeholder="Dish, mood or budget" maxLength={1000} value={draft.text}
            aria-describedby="composer-hint" onKeyDown={onKeyDown}
            onChange={(e) => setDraft(e.target.value.trim() ? { ...draft, text: e.target.value } : { ...EMPTY, text: e.target.value })} />
          <button className="btn icon-only send" aria-disabled={busy || !message} aria-label="Send"><Icon name="send" /></button>
        </div>
        <div className="composer-foot">
          <p className="meta" id="composer-hint">
            {draft.spoken !== null
              ? awaiting ? "Heard by voice. A spoken yes does not place an order, so press Approve on the ticket" : "Heard by voice. Check it, edit if needed, then send"
              : voice.canListen ? "Speak or type. Nothing is sent until you press send" : "Voice input is not available in this browser"}
          </p>
          {(onNewChat || voice.canSpeak) && (
            <div className="voice-tools">
              {onNewChat && <button type="button" className="btn quiet" disabled={busy} onClick={onNewChat}><Icon name="plus" />New chat</button>}
              {voice.canSpeak && <>
              <button type="button" className="btn quiet" aria-pressed={voice.voiceReplies}
                onClick={() => { if (voice.voiceReplies) voice.stopSpeaking(); voice.setVoiceReplies(!voice.voiceReplies); }}>
                <Icon name={voice.voiceReplies ? "speaker" : "muted"} />Voice replies
              </button>
              {onNewChat && <button type="button" className="btn quiet" onClick={voice.replay}><Icon name="replay" />Replay</button>}
              </>}
            </div>
          )}
        </div>
      </div>
    </form>
  );
}
