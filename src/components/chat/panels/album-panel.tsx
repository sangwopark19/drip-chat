"use client";

import { useEffect, useMemo, useState } from "react";
import { Images, Lock, RefreshCw, Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getAlbumImages, type AlbumImage } from "@/app/(main)/chat/media-actions";
import type { CharacterImage } from "@/db/schema";
import { ImageViewer, type ViewerImage } from "../image-viewer";
import type { ImageRating } from "../types";

type Sort = "latest" | "oldest" | "rating";

/** 이미지 앨범: 기본 이미지(공개·해금된 에셋, 잠긴 에셋) + 맞춤 이미지(이 방의 장면 이미지) */
export function AlbumPanel({
  open,
  onOpenChange,
  roomId,
  images,
  lockedCount,
  ratings,
  onRated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  images: CharacterImage[];
  lockedCount: number;
  ratings: Record<string, ImageRating>;
  onRated: (generationId: string, rating: ImageRating) => void;
}) {
  const [tab, setTab] = useState<"base" | "custom">("base");
  const [custom, setCustom] = useState<AlbumImage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sort, setSort] = useState<Sort>("latest");
  const [viewer, setViewer] = useState<{ list: ViewerImage[]; index: number } | null>(null);

  const load = async () => {
    setFailed(false);
    const res = await getAlbumImages(roomId);
    if (!res.ok) {
      setFailed(true);
      return void toast.error(res.error);
    }
    setCustom(res.data);
  };

  useEffect(() => {
    if (!open || tab !== "custom") return;
    let alive = true;
    getAlbumImages(roomId).then((res) => {
      if (!alive) return;
      if (!res.ok) {
        setFailed(true);
        return;
      }
      setFailed(false);
      setCustom(res.data);
    });
    return () => {
      alive = false;
    };
  }, [open, tab, roomId]);

  const sortedCustom = useMemo(() => {
    if (!custom) return null;
    const list = [...custom];
    if (sort === "oldest") list.reverse();
    if (sort === "rating") list.sort((a, b) => (ratings[b.id]?.rating ?? b.rating ?? 0) - (ratings[a.id]?.rating ?? a.rating ?? 0));
    return list;
  }, [custom, sort, ratings]);

  const baseList: ViewerImage[] = images.map((i) => ({ url: i.url, caption: i.emotion || undefined }));
  const customList: ViewerImage[] = (sortedCustom ?? []).map((i) => ({ url: i.url, generationId: i.id, caption: "맞춤 이미지" }));
  const mergedRatings = useMemo(() => {
    const map: Record<string, ImageRating> = {};
    for (const img of custom ?? []) map[img.id] = { rating: img.rating, feedback: img.feedback };
    return { ...map, ...ratings };
  }, [custom, ratings]);

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <Images className="size-4 text-primary" /> 이미지 앨범
            </SheetTitle>
            <SheetDescription>이 대화방에서 만난 이미지를 모아 봐요.</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-8">
            <Tabs value={tab} onValueChange={(v) => setTab(v as "base" | "custom")}>
              <TabsList className="w-full">
                <TabsTrigger value="base" className="flex-1">
                  기본 이미지 ({images.length})
                </TabsTrigger>
                <TabsTrigger value="custom" className="flex-1">
                  맞춤 이미지 {custom ? `(${custom.length})` : ""}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="base" className="mt-3">
                <div className="grid grid-cols-3 gap-2">
                  {images.map((img, i) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setViewer({ list: baseList, index: i })}
                      className="relative aspect-[3/4] overflow-hidden rounded-xl bg-muted ring-1 ring-border"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={img.url} alt={img.emotion} loading="lazy" className="size-full object-cover" />
                      {img.emotion && (
                        <span className="absolute inset-x-1 bottom-1 truncate rounded bg-black/55 px-1 py-0.5 text-[10px] text-white">{img.emotion}</span>
                      )}
                    </button>
                  ))}
                  {Array.from({ length: lockedCount }, (_, i) => (
                    <div
                      key={`locked-${i}`}
                      className="flex aspect-[3/4] flex-col items-center justify-center gap-1.5 rounded-xl bg-muted/60 px-2 text-center ring-1 ring-border"
                    >
                      <Lock className="size-4 text-muted-foreground" />
                      <span className="text-[10px] leading-tight text-muted-foreground">더 대화하면 볼 수 있어요</span>
                    </div>
                  ))}
                </div>
                {!images.length && !lockedCount && <p className="py-10 text-center text-xs text-muted-foreground">이 캐릭터는 아직 이미지가 없어요.</p>}
              </TabsContent>
              <TabsContent value="custom" className="mt-3 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">다시 만든 이전 이미지도 여기에 남아요.</p>
                  <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
                    <SelectTrigger className="w-28" aria-label="정렬">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="latest">최신순</SelectItem>
                      <SelectItem value="oldest">오래된순</SelectItem>
                      <SelectItem value="rating">별점 높은순</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {failed ? (
                  <div className="flex flex-col items-center gap-2 py-10 text-center">
                    <p className="text-xs text-muted-foreground">이미지를 불러오지 못했어요.</p>
                    <Button size="sm" variant="secondary" onClick={load}>
                      <RefreshCw /> 다시 시도
                    </Button>
                  </div>
                ) : !sortedCustom ? (
                  <div className="grid grid-cols-3 gap-2">
                    {Array.from({ length: 6 }, (_, i) => (
                      <Skeleton key={i} className="aspect-[3/4] rounded-xl" />
                    ))}
                  </div>
                ) : sortedCustom.length ? (
                  <div className="grid grid-cols-3 gap-2">
                    {sortedCustom.map((img, i) => {
                      const rating = mergedRatings[img.id]?.rating;
                      return (
                        <button
                          key={img.id}
                          type="button"
                          onClick={() => setViewer({ list: customList, index: i })}
                          className="relative aspect-[3/4] overflow-hidden rounded-xl bg-muted ring-1 ring-border"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={img.url} alt="맞춤 이미지" loading="lazy" className="size-full object-cover" />
                          {rating ? (
                            <span className="absolute right-1 bottom-1 flex items-center gap-0.5 rounded bg-black/55 px-1 py-0.5 text-[10px] text-white">
                              <Star className="size-2.5 fill-amber-400 text-amber-400" />
                              {rating}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="py-10 text-center text-xs leading-relaxed text-muted-foreground">
                    아직 만든 장면 이미지가 없어요.
                    <br />
                    캐릭터 답변 아래의 이미지 버튼으로 지금 장면을 그려 보세요.
                  </p>
                )}
              </TabsContent>
            </Tabs>
          </div>
        </SheetContent>
      </Sheet>
      <ImageViewer
        images={viewer?.list ?? []}
        index={viewer?.index ?? null}
        onIndexChange={(index) => setViewer((v) => (v ? { ...v, index } : v))}
        onClose={() => setViewer(null)}
        ratings={mergedRatings}
        onRated={onRated}
      />
    </>
  );
}
