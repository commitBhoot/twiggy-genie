"use client";
import { Gate } from "./components/Gate.tsx";
import { Shop } from "./components/Shop.tsx";

export default function Page() {
  return <Gate>{(user, reload) => <Shop user={user} reload={reload} />}</Gate>;
}
