"use client";
import { useParams } from "next/navigation";
import { Gate } from "../../components/Gate.tsx";
import { FriendGroup } from "../../components/Group.tsx";
import { Mark } from "../../components/icons.tsx";

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return (
    <Gate>{() => (
      <main className="friend">
        <a className="wordmark" href="/"><Mark />Twiggy Genie</a>
        <FriendGroup id={id} />
      </main>
    )}</Gate>
  );
}
