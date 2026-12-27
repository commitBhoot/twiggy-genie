"use client";
import { Gate } from "./components/Gate.tsx";
import { Landing } from "./components/Landing.tsx";
import { Shop } from "./components/Shop.tsx";

export default function Page() {
  return <Gate front={(enter) => <Landing enter={enter} />}>{(user, reload) => <Shop key={user.email} user={user} reload={reload} />}</Gate>;
}
