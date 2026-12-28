"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Link2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { trackEvent } from "@/lib/analytics/track";
import { SHARE_QUERY, type Reading } from "@/lib/fortune/shared";
import { NightDialog } from "./night-dialog";
import { Segments } from "./fields";
import { drawShareCard, SHARE_SIZES, type ShareSize } from "./share-canvas";

const shareUrl = (kind: Reading["kind"]) => `${window.location.origin}/fortune/${kind}?${SHARE_QUERY}`;

async function cardFile(canvas: HTMLCanvasElement, size: ShareSize) {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw Error("canvas");
  return new File([blob], `areun-fortune-${size.id}.png`, { type: "image/png" });
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement("a"), { href: url, download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function copyLink(kind: Reading["kind"]) {
  try {
    await navigator.clipboard.writeText(shareUrl(kind));
    toast.success("링크를 복사했어요");
  } catch {
    toast.error("링크를 복사하지 못했어요");
  }
}

/** 이미지를 함께 보낼 수 있으면 공유 창을 열고, 아니면 이미지를 내려받고 링크를 복사한다. */
async function sendCard(file: File, reading: Reading) {
  const data = { files: [file], text: `${reading.share.heading} #아른새해운세`, url: shareUrl(reading.kind) };
  if (!navigator.canShare?.(data)) {
    download(file);
    return copyLink(reading.kind);
  }
  await navigator.share(data).catch((error: unknown) => {
    if (!(error instanceof DOMException && error.name === "AbortError")) toast.error("공유하지 못했어요");
  });
}

function ShareBody({ reading }: { reading: Reading }) {
  const [id, setId] = useState<ShareSize["id"]>("story");
  const [ready, setReady] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = SHARE_SIZES.find((s) => s.id === id)!;
  useEffect(() => {
    let live = true;
    // 크기를 빠르게 바꿔도 앞선 그림이 뒤에 덮지 않게 화면 밖에서 그린 뒤 옮긴다.
    const target = canvas.current!;
    const draft = document.createElement("canvas");
    target.after(draft);
    draft.hidden = true;
    drawShareCard(draft, size, reading).then(() => {
      if (!live) return;
      target.width = size.w;
      target.height = size.h;
      target.getContext("2d")!.drawImage(draft, 0, 0);
      setReady(true);
    }, () => live && toast.error("공유 카드를 그리지 못했어요")).finally(() => draft.remove());
    return () => { live = false; };
  }, [size, reading]);
  async function run(channel: "share" | "download") {
    trackEvent("saju_share_click", { channel, kind: reading.kind, size: id });
    try {
      const file = await cardFile(canvas.current!, size);
      if (channel === "download") download(file);
      else await sendCard(file, reading);
    } catch {
      toast.error("이미지를 만들지 못했어요");
    }
  }
  return (
    <>
      <Segments label="카드 크기" value={id} options={SHARE_SIZES.map((s) => [s.id, s.label] as const)} onChange={(next) => { setReady(false); setId(next); }} />
      <div className="flex h-[46dvh] items-center justify-center">
        <canvas ref={canvas} role="img" aria-label={`${reading.share.heading}. ${reading.share.title} ${reading.share.quote}`} className="max-h-full max-w-full rounded-xl" />
      </div>
      <Button type="button" size="lg" className="h-12 rounded-xl text-base" disabled={!ready} onClick={() => void run("share")}><Share2 />공유하기</Button>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className="h-11 rounded-xl" disabled={!ready} onClick={() => void run("download")}><Download />이미지 저장</Button>
        <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => { trackEvent("saju_share_click", { channel: "link", kind: reading.kind }); void copyLink(reading.kind); }}><Link2 />링크 복사</Button>
      </div>
    </>
  );
}

export function ShareCard({ reading }: { reading: Reading }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="lg" className="h-12 rounded-xl text-base" onClick={() => setOpen(true)}><Share2 />공유 카드 만들기</Button>
      <NightDialog open={open} onClose={() => setOpen(false)} title="공유 카드" description="생년월일, 태어난 시각, 성별은 담기지 않아요.">
        <ShareBody reading={reading} />
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>닫기</Button>
      </NightDialog>
    </>
  );
}
