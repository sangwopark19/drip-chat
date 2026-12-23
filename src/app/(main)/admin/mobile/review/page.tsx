import Image from "next/image";
import { coverId } from "@/lib/access/covers";
import { connection } from "next/server";
import { Suspense } from "react";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { notFound } from "next/navigation";
import Link from "next/link";
import { GameReview } from "@/components/admin/game-review";
import { ActionButton } from "@/components/admin/action-button";
import { formatDateTime } from "@/components/admin/format";
import { AdminHeader, AdminSkeleton, EmptyState, Pill } from "@/components/admin/ui";
import { db } from "@/db";
import { characters, workVersions, type StatusWindowConfig } from "@/db/schema";
import { internalConfig } from "@/lib/mobile/environment";
import { isSuspended } from "@/lib/moderation-options";
import { requireAdmin } from "@/lib/session";
import { activeStatusWindow } from "@/lib/status-window";
import { legacyCounts } from "@/lib/access/backfill";
import { decideVersion, stageExisting } from "./actions";

export const metadata = { title: "앱 작품 검토" };

export default function ReviewPage() {
  return (
    <Suspense fallback={<AdminSkeleton rows={2} />}>
      <ReviewList />
    </Suspense>
  );
}

function StatusReview({ config }: { config?: StatusWindowConfig }) {
  const panel = activeStatusWindow(config);
  if (!panel) return null;
  return (
    <details data-track-mask>
      <summary className="cursor-pointer font-medium text-primary">상태창 변화 조건 검토 · 비공개</summary>
      <p className="mt-2 font-semibold">{panel.title}</p>
      <dl className="mt-2 space-y-2 rounded-lg bg-muted p-3">
        {panel.fields.map(field => (
          <div key={field.id}>
            <dt className="font-medium">{field.label} · 시작 값 {field.initial || "미지정"}</dt>
            <dd className="whitespace-pre-wrap wrap-anywhere">{field.hint || "조건 없음"}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

async function ReviewList() {
  await connection();
  if (!process.env.MOBILE_CONFIG) notFound();
  await internalConfig();
  if (isSuspended(await requireAdmin())) notFound();
  const summary = await legacyCounts(db);
  const versions = await db
    .select({
      id: workVersions.id,
      source: workVersions.source,
      number: workVersions.number,
      active: workVersions.active,
      createdAt: workVersions.createdAt,
      workId: workVersions.workId,
      review: characters.reviewStatus,
    })
    .from(workVersions)
    .innerJoin(characters, eq(characters.id, workVersions.workId))
    .where(
      and(
        eq(characters.isAdult, false),
        eq(characters.moderation, "ok"),
        eq(characters.status, "published"),
        inArray(characters.visibility, ["public", "link"]),
        or(eq(workVersions.state, "pending"), eq(workVersions.active, true)),
      ),
    )
    .orderBy(desc(workVersions.createdAt));
  return (
    <>
      <AdminHeader
        title="앱 작품 검토"
        description="일반 작품의 내용과 등록한 표지를 검토해요. 심사 중에는 이전 승인본만 보이고, 공개 제한은 앱에만 적용돼요."
      />
      <section className="grid gap-2 rounded-xl border p-4 text-sm">
        <strong>기존 자료 확인</strong>
        <p>
          최초 검토 전 일반 작품 {summary.works}개 · 이력 미확인 방 {summary.unknown}개 · 성인 이력 방 {summary.adult}개
          · 판정 전 기억 {summary.memory}개
        </p>
        <p>
          작품만 검토 대기에 추가해요. 방과 기억은 이력과 출처를 확인하기 전까지 숨겨요. 기존 작품은 승인해도 신작
          알림을 보내지 않아요.
        </p>
        {summary.works > 0 && (
          <form action={stageExisting}>
            <button className="rounded-lg bg-primary px-4 py-2 text-primary-foreground">
              기존 일반 작품 최대 50개 검토 요청
            </button>
          </form>
        )}
      </section>
      {versions.length === 0 && <EmptyState>검토할 작품이 없어요.</EmptyState>}
      {versions.map((v) => (
        <article key={v.id} className="grid gap-4 rounded-2xl border p-5 text-sm">
          <header className="flex flex-wrap items-center gap-2">
            <Pill tone={v.active ? "primary" : "warn"}>{v.active ? "공개 중" : "검토 대기"}</Pill>
            <h2 className="text-base font-semibold">
              {v.source.name} · {v.number}판
            </h2>
            <span className="ml-auto text-muted-foreground">{formatDateTime(v.createdAt)}</span>
          </header>
          {coverId(v.source.images[0]?.url) && (
            <Image
              unoptimized
              width={160}
              height={200}
              className="h-auto rounded-xl"
              src={v.source.images[0].url}
              alt="검토할 작품 표지"
            />
          )}
          <p className="whitespace-pre-wrap">{v.source.description}</p>
          <div className="flex flex-wrap gap-2">
            {v.source.tags.map((t) => (
              <Pill key={t}>#{t}</Pill>
            ))}
          </div>
          {v.source.chatSettings?.game
            ? <GameReview game={v.source.chatSettings.game} />
            : <StatusReview config={v.source.chatSettings?.statusWindow} />}
          <details>
            <summary className="cursor-pointer font-medium">인물과 장면, 세계관 설정</summary>
            <p className="mt-3 whitespace-pre-wrap">{v.source.systemPrompt}</p>
            {v.source.scenarios.map((scene) => (
              <div key={scene.id} className="mt-3 whitespace-pre-wrap rounded-lg bg-muted p-3">
                <strong>{scene.title}</strong>
                <p>{scene.situation}</p>
                <p>{scene.firstMessage}</p>
              </div>
            ))}
            {v.source.world && (
              <p className="mt-3 whitespace-pre-wrap">
                {v.source.world.name} · {v.source.world.prompt}
              </p>
            )}
            <p className="mt-3 text-muted-foreground">
              그림 {v.source.images.length}개 · 파일 검사를 마친 그림만 앱에 표시할 수 있어요.
            </p>
          </details>
          <div className="flex flex-wrap items-center gap-3">
            {v.review !== "approved" && !v.active && (
              <Link className="underline" href="/admin/characters?filter=pending">
                웹 심사부터 확인해 주세요
              </Link>
            )}
            {!v.active && v.review === "approved" && (
              <ActionButton
                action={decideVersion.bind(null, v.id, "approved")}
                success="앱 공개를 승인했어요."
                confirm={{ title: "이 제출본을 앱에서 공개할까요?", confirmLabel: "승인" }}
              >
                앱 공개 승인
              </ActionButton>
            )}
            {(v.active || v.review === "approved") && (
              <ActionButton
                action={decideVersion.bind(null, v.id, "limited")}
                destructive
                note={{ label: "제작자가 확인할 사유", required: true, maxLength: 240 }}
                confirm={{
                  title: "앱 공개를 제한할까요?",
                  description: "이전 승인본도 앱에서 보이지 않게 돼요.",
                  confirmLabel: "제한",
                }}
              >
                앱 공개 제한
              </ActionButton>
            )}
          </div>
        </article>
      ))}
    </>
  );
}
