import { Suspense } from "react";
import type { Metadata } from "next";
import { ImageModelTable } from "@/components/admin/image-model-table";
import { AdminHeader, AdminSkeleton, EmptyState } from "@/components/admin/ui";
import { POINT_NAME } from "@/lib/config";
import { IMAGE_ASPECT_LABELS } from "@/lib/images";
import { adminImageModels } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "이미지 모델 관리" };

export default function AdminImageModelsPage() {
  return (
    <>
      <AdminHeader
        title="이미지 모델"
        description={`AI 이미지 생성에 쓰는 모델의 노출·장당 차감(${POINT_NAME})·지원 비율을 관리해요. 기본 모델은 하나만 지정돼요.`}
      />
      <Suspense fallback={<AdminSkeleton rows={1} />}>
        <ImageModels />
      </Suspense>
    </>
  );
}

async function ImageModels() {
  await requireAdmin();
  const rows = await adminImageModels();
  if (rows.length === 0) {
    return (
      <EmptyState>
        등록된 이미지 모델이 없어요. <code className="rounded bg-muted px-1">pnpm db:seed</code>로 기본 모델을 넣어 주세요.
      </EmptyState>
    );
  }
  const ratios = Object.entries(IMAGE_ASPECT_LABELS).map(([value, label]) => ({ value, label }));
  return (
    <>
      <ImageModelTable
        ratios={ratios}
        models={rows.map((m) => ({
          id: m.id,
          name: m.name,
          description: m.description,
          cost: m.cost,
          enabled: m.enabled,
          isDefault: m.isDefault,
          allowsAdult: m.allowsAdult,
          aspectRatios: m.aspectRatios,
          sortOrder: m.sortOrder,
          sizing: m.sizing,
          version: m.updatedAt.getTime(),
        }))}
      />
      <p className="text-xs text-muted-foreground">
        성인 허용 모델은 성인 인증을 마치고 성인 콘텐츠 보기를 켠 사용자에게만 보여요. 대화 중 장면 이미지 모델은 설정 화면에서 고를 수 있어요.
      </p>
    </>
  );
}
