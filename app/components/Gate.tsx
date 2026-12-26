import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, ApiError } from "./api.ts";
import { Auth } from "./Auth.tsx";
import type { User } from "./types.ts";

/** Shows its content to a signed-in user, and the sign-in screen to everyone else. */
export function Gate({ children }: { children: (user: User, reload: () => void) => ReactNode }) {
  const [user, setUser] = useState<User | null>();
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    api<User>("me").then(setUser, (e: ApiError) => (e.status === 401 ? setUser(null) : setError(e.message)));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (user) return children(user, load);
  if (user === null) return <Auth onDone={load} />;
  return (
    <main className="splash">
      {error ? <><p role="alert">{error}</p><button className="btn primary" onClick={load}>Try again</button></> : <p role="status">Loading</p>}
    </main>
  );
}
