import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, Info } from "lucide-react";
import { PersonaManager } from "@/components/me/persona-manager";
import { Skeleton } from "@/components/ui/skeleton";
import { listPersonas } from "@/lib/queries/chats";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "페르소나 관리" };

export default function PersonasPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-col gap-1">
        <Link href="/me" className="flex w-fit items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-3.5" /> 마이페이지
        </Link>
        <h1 className="text-xl font-bold lg:text-2xl">페르소나 관리</h1>
      </div>

      <div className="flex gap-3 rounded-2xl border border-primary/25 bg-primary/[0.07] p-4 text-sm leading-relaxed">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="flex flex-col gap-1">
          <p className="font-medium">페르소나는 캐릭터가 바라보는 &lsquo;나&rsquo;의 모습이에요.</p>
          <p className="text-muted-foreground">
            대화를 시작할 때 고른 페르소나의 이름·성별·나이·설정이 캐릭터에게 전달돼요. 같은 캐릭터라도 페르소나에 따라 전혀 다른
            이야기가 펼쳐질 수 있어요.
          </p>
          <p className="text-muted-foreground">
            BL용 남성 페르소나와 HL용 여성 페르소나를 하나씩 만들어 두면, BL 캐릭터는 남성으로·HL 캐릭터는 여성으로 대화를 시작해요.
          </p>
        </div>
      </div>

      <Suspense fallback={<PersonasSkeleton />}>
        <PersonaList />
      </Suspense>
    </div>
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
      <Skeleton className="h-9 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    </div>
  );
}
