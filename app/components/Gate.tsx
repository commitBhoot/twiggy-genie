import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, ApiError } from "./api.ts";
import { Auth } from "./Auth.tsx";
import type { User } from "./types.ts";

type Enter = "login" | "account";

/** Shows its content to a signed-in user, and the sign-in screen to everyone else, after `front` if there is one. */
export function Gate({ children, front, invite }: { /** Why a visitor who followed a link has to sign in. */ invite?: string; children: (user: User, reload: () => void) => ReactNode; front?: (enter: (how: Enter) => void) => ReactNode }) {
  const [entering, setEntering] = useState<Enter | null>(null);
  const [user, setUser] = useState<User | null>();
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    // the same user stays the same object, so a look on every focus redraws nothing
    api<User>("me").then((now) => setUser((old) => (JSON.stringify(old) === JSON.stringify(now) ? old : now)), (e: ApiError) => (e.status === 401 ? setUser(null) : setError(e.message)));
  }, []);
  useEffect(() => { load(); }, [load]);
  // somebody else may have signed in from another tab
  useEffect(() => {
    addEventListener("focus", load);
    return () => removeEventListener("focus", load);
  }, [load]);

  if (user) return children(user, load);
  const enter = (how: Enter | null) => { setEntering(how); scrollTo(0, 0); };
  if (user === null && front && !entering) return front(enter);
  if (user === null) return <Auth start={entering ?? (invite ? "account" : "login")} invite={invite} onBack={front && (() => enter(null))} onDone={() => { setEntering(null); load(); }} />;
  return (
    <main className="splash">
      {error ? <><p role="alert">{error}</p><button className="btn primary" onClick={load}>Try again</button></> : <p role="status">Loading</p>}
    </main>
  );
}
