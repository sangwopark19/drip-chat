"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PosterImage } from "@/components/character/poster-image";
import { reviewPublicCover } from "@/lib/actions/public-covers";
import type { coverReviewList } from "@/lib/queries/public-covers";

export function CoverReviewer({ work }: { work: Awaited<ReturnType<typeof coverReviewList>>[number] }) {
  const [intro, setIntro] = useState(work.intro);
  const [pending, startTransition] = useTransition();
  function save(remove: boolean) {
    startTransition(async () => {
      const result = await reviewPublicCover(work.id, remove ? null : { stamp: work.stamp ?? "", intro });
      if (!result.ok) toast.error(result.error);
      else toast.success(remove ? "공개 표지를 내렸어요." : "표지와 소개를 승인했어요.");
    });
  }
  return (
    <article className="grid gap-3 rounded-2xl border p-4">
      <div className="flex items-start gap-3">
        <div className="relative aspect-[4/5] w-28 shrink-0 overflow-hidden rounded-lg">
          <PosterImage src={work.imageUrl} priority={false} />
        </div>
        <div className="min-w-0 break-words">
          <p className="text-xs text-primary">{work.intro ? "공개 중" : work.hasReview ? "재심사 필요" : "미승인"}</p>
          <h2 className="my-1 font-bold">{work.name}</h2>
          <p className="line-clamp-5 text-xs text-muted-foreground">{work.description}</p>
        </div>
      </div>
      <label className="text-sm font-semibold">전체 이용가 소개
        <input className="mt-1 h-11 w-full rounded-lg border bg-background px-3 font-normal" value={intro} maxLength={120}
          onChange={e => setIntro(e.target.value)} placeholder="노출·성적 암시·폭력·구매 유도 없이 한 줄로 작성" />
      </label>
      <p className="text-xs text-muted-foreground">표지 안의 글자까지 전체 이용가 기준에 맞는지 확인한 뒤 승인하세요. 다른 이미지와 원문 소개는 공개되지 않아요.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={pending || !work.stamp || !intro.trim() || intro.trim() === work.intro}
          onClick={() => save(false)}>전체 이용가로 승인</Button>
        {work.hasReview && <Button variant="outline" disabled={pending} onClick={() => save(true)}>표지 내리기</Button>}
      </div>
    </article>
  );
}
