import { together } from "./cache.ts";
import { q } from "./db.ts";
import { AppError } from "./errors.ts";

const write = together((lines: object[]) => q(`insert into audit_log(user_id, action, code, ms)
  select * from jsonb_to_recordset($1::jsonb) as line(user_id int, action text, code text, ms int)`, [JSON.stringify(lines)]));

/** Records what was attempted, by whom, and why it was refused. Never holds message text or secrets. */
export async function audit(userId: number, action: string, code: string, ms = 0) {
  // a lost log line must never turn a placed order into an error
  await write({ user_id: userId, action, code, ms: Math.round(ms) })
    .catch((error) => console.error("audit log failed", error));
}

export async function audited<T>(userId: number, action: string, run: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const result = await run();
    const waiting = (result as { status?: string } | null)?.status === "AWAITING_SECOND_APPROVAL";
    await audit(userId, action, waiting ? "FIRST_APPROVAL" : "OK", Date.now() - started);
    return result;
  } catch (error) {
    await audit(userId, action, error instanceof AppError ? error.code : "INTERNAL", Date.now() - started);
    throw error;
  }
}

const percent = (part: number, whole: number) => (whole ? Math.round((100 * part) / whole) : 0);

export async function metrics() {
  const [m] = await q(`select
    count(*) filter (where action in ('place_order','approve') and code='OK')::int as placed,
    count(*) filter (where action='preview_order' and code='OK')::int as previews,
    count(*) filter (where code='UNSAFE_DISH')::int as unsafe,
    count(*) filter (where code in ('OVER_BUDGET','TOO_SLOW'))::int as limits,
    count(*) filter (where code in ('APPROVAL_REQUIRED','SECOND_APPROVAL_REQUIRED','BAD_CONFIRMATION'))::int as unapproved,
    count(*) filter (where action not in ('chat','voice_message','voice_corrected'))::int as calls,
    count(*) filter (where code='INTERNAL')::int as failures,
    count(*) filter (where action='chat')::int as replies,
    coalesce(avg(ms) filter (where action='chat' and code='OK'), 0)::int as reply_ms,
    count(*) filter (where action='voice_message')::int as voice,
    count(*) filter (where action='voice_corrected')::int as corrected
    from audit_log`);
  return {
    "Orders placed": m.placed,
    "Previews approved (%)": percent(m.placed, m.previews),
    "Unsafe dishes blocked": m.unsafe,
    "Over-limit carts blocked": m.limits,
    "Unapproved orders blocked": m.unapproved,
    "Actions run": m.calls,
    "Actions failed (%)": percent(m.failures, m.calls),
    "Genie replies": m.replies,
    "Average reply (ms)": m.reply_ms,
    "Voice messages": m.voice,
    "Voice transcripts corrected (%)": percent(m.corrected, m.voice),
  };
}
