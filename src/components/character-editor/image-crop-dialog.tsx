"use client";

import { useEffect, useRef, useState } from "react";
import { Crop, RotateCw } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { canCropUpload, CENTER, cropRect, pan, type Frame } from "@/lib/image-crop";
import { isAnimatedImage } from "@/lib/image-compress";
import { DEFAULT_FACE, faceRect } from "@/lib/face-frame";
import { Button } from "./button";
import type { TabProps } from "./types";
import { uploadImage } from "./upload";

function paint(canvas: HTMLCanvasElement, image: HTMLImageElement, frame: Frame, output = false) {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const { w, h, left, top, unit } = cropRect(width, height, frame);
  const size = output ? Math.max(1, Math.min(512, Math.round(unit))) : 180;
  canvas.width = 3 * size;
  canvas.height = 4 * size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이 기기에서 이미지를 조정할 수 없어요.");
  ctx.imageSmoothingQuality = "high";
  ctx.scale(size / unit, size / unit);
  ctx.translate(w / 2 - left, h / 2 - top);
  ctx.rotate(frame.turn * Math.PI / 2);
  ctx.drawImage(image, -width / 2, -height / 2);
}

async function renderCrop(image: HTMLImageElement, frame: Frame) {
  const canvas = document.createElement("canvas");
  paint(canvas, image, frame, true);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", 0.92));
  if (!blob) throw new Error("그림을 만들지 못했어요. 다시 시도해 주세요.");
  return uploadImage(new File([blob], "crop." + blob.type.split("/")[1], { type: blob.type }));
}

type Props = Pick<TabProps, "draft" | "update"> & { target: "main" | "cover" };

export function CropButton({ draft, update, target }: Props) {
  const [open, setOpen] = useState(false);
  const main = target === "main";
  const label = main ? "대표 이미지" : "썸네일";
  const url = (main ? draft.images[0]?.url : draft.coverImage) || "";
  const crop = draft.imageCrops?.[target];
  // 썸네일이 없다면 대표 이미지의 원본으로 별도 표지를 만들 수 있다.
  const source = crop?.source || url || draft.imageCrops?.main?.source || draft.images[0]?.url;
  if (!source) return null;
  if (!canCropUpload(source)) return url ? <p className="text-xs leading-relaxed text-muted-foreground">위치 조정은 기기에서 올린 정지 그림에만 쓸 수 있어요.</p> : null;
  const blocked = draft.images.some(i => i.hidden && (i.url === source || i.url === url));
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} disabled={blocked}>
        <Crop />{url ? label + " 위치 조정" : "대표 이미지로 썸네일 만들기"}
      </Button>
      {open && !blocked && (
        <CropDialog key={source} source={source} initial={crop} label={label} main={main}
          onClose={() => setOpen(false)}
          onApply={(result, frame) => {
            update(d => {
              const imageCrops = { ...d.imageCrops };
              if (frame) imageCrops[target] = { source, url: result, ...frame };
              else delete imageCrops[target];
              return {
                imageCrops: imageCrops.main || imageCrops.cover || imageCrops.assets?.length ? imageCrops : undefined,
                ...(main ? { images: d.images.map((img, index) => index === 0 ? { ...img, url: result } : img) } : { coverImage: result }),
              };
            });
            setOpen(false);
          }} />
      )}
    </>
  );
}

function CropDialog({ source, initial, main, label, onClose, onApply }: {
  source: string; initial?: Frame; main: boolean; label: string; onClose: () => void;
  onApply: (url: string, frame?: Frame) => void;
}) {
  const [frame, setFrame] = useState<Frame>(initial ?? CENTER);
  const [image, setImage] = useState<HTMLImageElement>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const face = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; frame: Frame } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let blobUrl = "";
    async function load() {
      const res = await fetch(source, { signal: controller.signal, credentials: "same-origin", referrerPolicy: "no-referrer" });
      if (!res.ok) throw new Error("원본을 불러오지 못했어요.");
      const blob = await res.blob();
      if (blob.type === "image/gif" || isAnimatedImage(new Uint8Array(await blob.arrayBuffer()), blob.type)) {
        throw new Error("GIF와 움직이는 그림은 원본 그대로만 쓸 수 있어요.");
      }
      if (controller.signal.aborted) return;
      const img = new Image();
      img.src = blobUrl = URL.createObjectURL(blob);
      await img.decode();
      if (!controller.signal.aborted) setImage(img);
    }
    load().catch(e => {
      if (!controller.signal.aborted) setError(e instanceof TypeError ? "원본을 읽을 수 없어요. 그림을 다시 올려 주세요." : e.message);
    });
    return () => {
      controller.abort();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [source]);

  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !image) return;
    paint(surface, image, frame);
    const preview = face.current;
    // 위치를 조정하면 그림 주소가 바뀌어 대화방 얼굴은 기본 위치가 된다 (lib/face-frame.ts). 원 미리보기도 같은 자리를 보여 준다.
    const circle = faceRect(surface.width, surface.height, DEFAULT_FACE);
    if (preview) preview.getContext("2d")?.drawImage(surface, circle.left, circle.top, circle.side, circle.side, 0, 0, 120, 120);
  }, [image, frame]);

  async function save() {
    if (busy || !image) return;
    setBusy(true);
    setError("");
    try {
      const { x, y, zoom, turn } = frame;
      onApply(await renderCrop(image, frame), { x, y, zoom, turn });
    } catch (e) {
      setError(e instanceof Error ? e.message : "그림을 저장하지 못했어요.");
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="max-h-[95dvh] gap-3 overflow-y-auto sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{label} 위치 조정</DialogTitle>
          <DialogDescription>그림을 끌거나 방향키로 옮기세요. {main ? "원 안은 대화방에서 보이는 얼굴이에요." : "목록·상세·공유에 같은 그림을 써요."}</DialogDescription>
        </DialogHeader>
        <div className="flex items-end justify-center gap-3">
          <canvas ref={canvas} tabIndex={0} aria-label={label + " 이동"} width={540} height={720}
            className="aspect-[3/4] w-[min(100%,30dvh)] max-w-[72%] touch-none cursor-grab rounded-lg border bg-muted focus-visible:ring-2 focus-visible:ring-primary active:cursor-grabbing"
            onPointerDown={e => {
              if (!image || busy || !e.isPrimary) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, frame };
            }}
            onPointerMove={e => {
              const start = drag.current;
              if (!start || start.id !== e.pointerId || !image || busy) return;
              const rect = cropRect(image.naturalWidth, image.naturalHeight, start.frame);
              setFrame(pan(start.frame, rect, (e.clientX - start.x) / e.currentTarget.clientWidth, (e.clientY - start.y) / e.currentTarget.clientHeight));
            }}
            onLostPointerCapture={() => { drag.current = null; }}
            onKeyDown={e => {
              if (!image || busy || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
              e.preventDefault();
              setFrame(pan(frame, cropRect(image.naturalWidth, image.naturalHeight, frame),
                e.key === "ArrowRight" ? 0.025 : e.key === "ArrowLeft" ? -0.025 : 0,
                e.key === "ArrowDown" ? 0.025 : e.key === "ArrowUp" ? -0.025 : 0));
            }} />
          {main && <canvas ref={face} width={120} height={120} aria-label="대화방 얼굴 미리보기" className="size-14 shrink-0 rounded-full border bg-muted" />}
        </div>
        <label className="flex items-center gap-3 text-sm">확대
          <input type="range" min="1" max="4" step="0.01" disabled={busy} value={frame.zoom} className="h-11 min-w-0 flex-1 cursor-pointer accent-primary"
            onChange={e => setFrame({ ...frame, zoom: Number(e.target.value) })} />
          <span className="w-12 text-right tabular-nums">{Math.round(frame.zoom * 100)}%</span>
        </label>
        <div className="flex flex-wrap justify-center gap-x-1 gap-y-3 py-1.5">
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setFrame({ ...CENTER, turn: (frame.turn + 1) % 4 })}><RotateCw />90° 회전</Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setFrame(CENTER)}>초기화</Button>
          {initial && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onApply(source)}>원본으로 복원</Button>}
        </div>
        {error ? <p role="alert" className="text-xs text-destructive">{error}</p> :
          <p className="text-xs leading-relaxed text-muted-foreground">{image ? "업로드한 원본은 남겨요. 적용한 그림은 별도 파일로 업로드 한도에 포함돼요." : "원본을 불러오는 중이에요."}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={onClose}>취소</Button>
          <Button type="button" className="h-11" disabled={busy || !image} onClick={save}>{busy ? "적용 중…" : "적용"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
