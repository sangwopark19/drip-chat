import { Suspense } from "react";
import type { Metadata } from "next";
import { TriangleAlert } from "lucide-react";
import { ModelTable } from "@/components/admin/model-table";
import { SyncModelsButton } from "@/components/admin/sync-models-button";
import { AdminHeader, AdminSkeleton } from "@/components/admin/ui";
import { isMockMode } from "@/lib/ai/provider";
import { POINT_NAME } from "@/lib/config";
import { adminAiModels } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "모델 관리" };

export default function AdminModelsPage() {
  return (
    <>
      <AdminHeader title="AI 모델" description="대화 모델의 노출·차감·배지를 관리해요." />
      <Suspense fallback={<AdminSkeleton rows={1} />}>
        <AdminModels />
      </Suspense>
    </>
  );
}

async function AdminModels() {
  await requireAdmin();
  const rows = await adminAiModels();
  const models = rows.map((m) => ({
    id: m.id,
    name: m.name,
    description: m.description,
    tier: m.tier,
    cost: m.cost,
    enabled: m.enabled,
    isDefault: m.isDefault,
    sortOrder: m.sortOrder,
    badge: m.badge,
    listCost: m.listCost,
    supportsReasoning: m.supportsReasoning,
    contextTokens: m.contextTokens,
    maxOutputTokens: m.maxOutputTokens,
    version: m.updatedAt.getTime(),
  }));
  const enabledCount = models.filter((m) => m.enabled).length;

  return (
    <>
      {isMockMode() && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-400" />
          <div className="flex flex-col gap-0.5">
            <p className="font-semibold">VENICE_API_KEY가 없어 모의 모델로 응답 중이에요.</p>
            <p className="text-amber-100/75">
              <code>.env.local</code>에 키를 설정하고 서버를 다시 시작하면 아래 모델이 실제로 응답해요. 모델 동기화는 키 없이도 동작해요.
            </p>
          </div>
        </div>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">
              AI 모델 <span className="text-sm font-medium text-muted-foreground">활성 {enabledCount} / 전체 {models.length}</span>
            </h2>
            <p className="text-sm text-muted-foreground">
              차감은 메시지 1회당 {POINT_NAME}이에요. 기본 모델은 하나만 지정할 수 있고, 지정하면 기존 기본 모델은 해제돼요. SALE 배지에
              할인 전 차감을 넣으면 모델 선택 화면에 취소선으로 보여요.
            </p>
          </div>
          <SyncModelsButton />
        </div>
        <ModelTable models={models} />
        <p className="text-xs text-muted-foreground">
          동기화는 기존 모델의 컨텍스트·최대 출력·추론 지원 여부·생각 수준 목록만 Venice 값으로 갱신해요. 생각 수준 목록에 끄기(none)가 없는 모델은 생각 끄기 대신 가장 낮은 수준으로 요청해요. 새로 추가된 모델은 비활성 상태이며 Venice 가격으로
          계산한 추천 차감값이 들어가요.
        </p>
      </section>
    </>
  );
}
