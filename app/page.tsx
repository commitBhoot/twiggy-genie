"use client";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "./components/api.ts";
import { Auth } from "./components/Auth.tsx";
import { Shop } from "./components/Shop.tsx";
import type { User } from "./components/types.ts";

export default function Page() {
  const [user, setUser] = useState<User | null>();
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    api<User>("me").then(setUser, (e: ApiError) => (e.status === 401 ? setUser(null) : setError(e.message)));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (user) return <Shop user={user} reload={load} />;
  if (user === null) return <Auth onDone={load} />;
  return (
    <main className="splash">
      {error ? <><p role="alert">{error}</p><button className="btn primary" onClick={load}>Try again</button></> : <p role="status">Loading</p>}
    </main>
  );
}
