import { Suspense } from "react";
import { hasBetaCreatorGrant } from "@/lib/beta-creator-crowns";
import { getCurrentUser } from "@/lib/session";
import { CreatorInvitation } from "./creator-invitation";

export const metadata = { title: "클로즈베타 제작자 지원금", robots: { index: false } };

export default function CreatorInvitationPage() {
  return (
    <section className="mx-auto flex w-full max-w-lg flex-col gap-5 px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-bold">클로즈베타 제작자 지원금</h1>
      <Suspense fallback={<p role="status">수령 정보를 확인하고 있어요.</p>}><Invitation /></Suspense>
    </section>
  );
}

async function Invitation() {
  const me = await getCurrentUser();
  return <CreatorInvitation accountEmail={me?.email ?? null} granted={me ? await hasBetaCreatorGrant(me.id) : false} />;
}
