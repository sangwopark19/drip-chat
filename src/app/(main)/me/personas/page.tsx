import { Suspense } from "react";
import type { Metadata } from "next";
import { ChevronDown } from "lucide-react";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { PersonaManager } from "@/components/me/persona-manager";
import { Skeleton } from "@/components/ui/skeleton";
import { listPersonas } from "@/lib/queries/chats";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "페르소나 관리" };

export default function PersonasPage() {
  return (
    <PageFrame width="read">
      <PageHeader title="페르소나 관리" back={{ href: "/me", label: "마이" }} description="페르소나는 캐릭터가 바라보는 ‘나’의 모습이에요." />
      <details className="group/fold -mt-2">
        <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-lg text-sub font-semibold text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          대화에 어떻게 쓰이나요?
          <ChevronDown aria-hidden className="size-4 group-open/fold:rotate-180" />
        </summary>
        <div className="flex flex-col gap-1.5 pb-2 text-sub break-keep text-muted-foreground">
          <p>
            대화를 시작할 때 고른 페르소나의 이름·성별·나이·설정이 캐릭터에게 전달돼요. 같은 캐릭터라도 페르소나에 따라 전혀 다른
            이야기가 펼쳐질 수 있어요.
          </p>
          <p>
            BL용 남성 페르소나와 HL용 여성 페르소나를 하나씩 만들어 두면, BL 캐릭터는 남성으로·HL 캐릭터는 여성으로 대화를 시작해요.
          </p>
        </div>
      </details>

      <Suspense fallback={<PersonasSkeleton />}>
        <PersonaList />
      </Suspense>
    </PageFrame>
  );
}

async function PersonaList() {
  const me = await requireUser("/me/personas");
  const rows = await listPersonas(me.id);
  return (
    <PersonaManager
      personas={rows.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        gender: p.gender,
        age: p.age,
        isDefault: p.isDefault,
      }))}
    />
  );
}

function PersonasSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-11 w-full rounded-full" />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Skeleton className="h-40 rounded-card" />
        <Skeleton className="h-40 rounded-card" />
      </div>
    </div>
  );
}
