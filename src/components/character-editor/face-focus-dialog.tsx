"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ScanFace } from "lucide-react";
import { FaceImg } from "@/components/common/face-img";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DEFAULT_FACE, FACE_ZOOM_MAX, faceRect, panFace, parseFace, sameFace, storedFace, zoomFace, type FaceFrame } from "@/lib/face-frame";
import type { DraftImage } from "@/lib/validation/character";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import type { TabProps } from "./types";

/** 이 그림(id)의 대화방 얼굴 위치를 바꾼다. 기본 위치와 같으면 키를 지운다 */
export function setImageFace(update: TabProps["update"], id: string, face: FaceFrame | undefined) {
  const value = storedFace(face);
  update((d) => ({
    images: d.images.map((img) => {
      if (img.id !== id) return img;
      const rest = { ...img };
      delete rest.face;
      return value ? { ...rest, face: value } : rest;
    }),
  }));
}

/** 이 그림이 대화방 얼굴 원에 보일 자리를 맞추는 창을 여는 버튼 */
export function FaceFocusButton({ image, label, update }: { image: DraftImage; label: string; update: TabProps["update"] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} aria-label={`${label} 얼굴 위치 조정`}>
        <ScanFace /> 얼굴 위치
      </Button>
      {open && (
        <FaceFocusDialog
          key={image.url}
          url={image.url}
          initial={image.face}
          label={label}
          onClose={() => setOpen(false)}
          onApply={(face) => {
            setImageFace(update, image.id, face);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/**
 * 「얼굴 위치 조정」 줄: 지금 대화방에 보이는 원 + 버튼. 인물 카드에 쓴다(대표 이미지는 큰 원 미리보기 옆에 버튼만 둔다).
 * 위치는 그림에 저장돼서, 같은 그림을 얼굴로 쓰는 곳(인물 카드·감정 얼굴·작품 소개 등장인물)에 함께 적용된다.
 */
export function FaceFocusRow({ image, label, update, note }: { image: DraftImage; label: string; update: TabProps["update"]; note?: string }) {
  const adjusted = Boolean(storedFace(image.face));
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/30 px-3 py-2.5">
      <FaceImg src={image.url} face={image.face} name={label} className="size-10" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-xs font-medium">대화방 얼굴 {adjusted ? "· 직접 맞춤" : "· 기본 위치"}</span>
        <span className="text-xs leading-relaxed text-muted-foreground">{note ?? "원 안이 대화방에서 이름 옆에 보여요"}</span>
      </div>
      <FaceFocusButton image={image} label={label} update={update} />
    </div>
  );
}

/** 편집 원의 지름(px). 실제 원과 같은 비율로 계산하므로 화면 크기와 상관없이 결과가 같다 */
const RING = 208;
/** 원 바깥에 보여 줄 여백(px). 어둡게 깔아 원 밖에 무엇이 있는지 보여 준다 */
const MARGIN = 40;
const STAGE = RING + MARGIN * 2;

/**
 * 대화방 얼굴 위치 조정. 그림을 끌거나 방향키로 옮기고, 막대로 확대한다.
 * 큰 원은 원본 크기로 직접 계산해 그리고(faceRect), 아래 실제 크기 미리보기는 대화방과 같은 FaceImg(CSS)로 그려 결과를 그대로 확인한다.
 */
export function FaceFocusDialog({ url, initial, label, onClose, onApply }: {
  url: string;
  initial?: FaceFrame;
  label: string;
  onClose: () => void;
  onApply: (face: FaceFrame | undefined) => void;
}) {
  const [face, setFace] = useState<FaceFrame>(parseFace(initial) ?? DEFAULT_FACE);
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [failed, setFailed] = useState(false);
  const drag = useRef<{ id: number; x: number; y: number; face: FaceFrame } | null>(null);

  const rect = size ? faceRect(size.width, size.height, face) : undefined;
  // 원(지름 RING)에 보이는 정사각형 영역을 원 자리에 맞춘 그림 크기·위치
  const scale = rect ? RING / rect.side : 1;

  /** from이 있으면 끌기 시작점에서, 없으면 지금 위치에서 옮긴다 (키를 빠르게 여러 번 눌러도 누적되게 함수형으로) */
  function move(dx: number, dy: number, from?: FaceFrame) {
    if (!size) return;
    setFace((current) => panFace(from ?? current, size, RING, dx, dy));
  }
  function zoomBy(delta: number) {
    if (size) setFace((current) => zoomFace(current, size, current.zoom + delta));
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!size || !e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, face };
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== e.pointerId) return;
    // 무대가 화면에 맞춰 줄어들었으면 끈 거리를 원래 크기로 되돌려 계산한다.
    const ratio = STAGE / (e.currentTarget.clientWidth || STAGE);
    move((e.clientX - start.x) * ratio, (e.clientY - start.y) * ratio, start.face);
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = RING * 0.04;
    // 끌기·대표 이미지 위치 조정과 같게 방향키도 그림을 그 방향으로 옮긴다.
    const keys: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (keys[e.key]) {
      e.preventDefault();
      move(...keys[e.key]);
    } else if (e.key === "+" || e.key === "=" || e.key === "-" || e.key === "_") {
      e.preventDefault();
      zoomBy(e.key === "-" || e.key === "_" ? -0.1 : 0.1);
    }
  }

  const changed = !sameFace(storedFace(face), storedFace(parseFace(initial)));

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[95dvh] gap-3 overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{label} 얼굴 위치</DialogTitle>
          <DialogDescription>
            그림을 끌거나 방향키로 옮겨 원 안에 얼굴을 맞춰 주세요. 그림 파일은 바뀌지 않아요.
          </DialogDescription>
        </DialogHeader>

        <div
          role="application"
          tabIndex={0}
          aria-label={`${label} 얼굴 위치 (끌거나 방향키로 옮기고 +·- 키로 확대)`}
          aria-roledescription="얼굴 위치 조정"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={onKeyDown}
          style={{ width: STAGE, aspectRatio: "1 / 1" }}
          className={cn(
            "relative mx-auto max-w-full touch-none select-none overflow-hidden rounded-2xl bg-muted outline-none focus-visible:ring-2 focus-visible:ring-primary",
            size ? "cursor-grab active:cursor-grabbing" : "",
          )}
        >
          {/* 무대 좌표(STAGE px)를 그대로 쓰고, 좁은 화면에서는 무대 전체를 줄여 보여 준다 */}
          <div className="absolute left-0 top-0 origin-top-left" style={{ width: STAGE, height: STAGE, transform: "scale(var(--stage-scale, 1))" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={url}
              alt=""
              draggable={false}
              onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth || 1, height: e.currentTarget.naturalHeight || 1 })}
              onError={() => setFailed(true)}
              className={cn("pointer-events-none absolute max-w-none", !rect && "invisible")}
              style={rect ? {
                width: size!.width * scale,
                height: size!.height * scale,
                left: MARGIN - rect.left * scale,
                top: MARGIN - rect.top * scale,
              } : undefined}
            />
            {/* 원 밖을 어둡게 가린다 */}
            <span
              aria-hidden
              className="pointer-events-none absolute rounded-full ring-2 ring-white/90"
              style={{ left: MARGIN, top: MARGIN, width: RING, height: RING, boxShadow: "0 0 0 999px rgb(0 0 0 / 0.55)" }}
            />
          </div>
          <StageScaler />
        </div>

        {failed ? (
          <p role="alert" className="text-xs text-destructive">그림을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>
        ) : !size ? (
          <p className="text-center text-xs text-muted-foreground">그림을 불러오는 중이에요.</p>
        ) : null}

        <label className="flex items-center gap-3 text-sm">
          확대
          <input
            type="range"
            min="1"
            max={FACE_ZOOM_MAX}
            step="0.01"
            disabled={!size}
            value={face.zoom}
            className="h-11 min-w-0 flex-1 cursor-pointer accent-primary"
            onChange={(e) => size && setFace(zoomFace(face, size, Number(e.target.value)))}
          />
          <span className="w-12 text-right tabular-nums">{Math.round(face.zoom * 100)}%</span>
        </label>

        <div className="flex items-center justify-center gap-5 rounded-xl bg-muted/40 py-3">
          <figure className="flex flex-col items-center gap-1.5">
            <FaceImg src={url} face={face} name={label} className="size-9" />
            <figcaption className="text-xs text-muted-foreground">대화방</figcaption>
          </figure>
          <figure className="flex flex-col items-center gap-1.5">
            <FaceImg src={url} face={face} name={label} className="size-10" />
            <figcaption className="text-xs text-muted-foreground">작품 소개</figcaption>
          </figure>
          <figure className="flex flex-col items-center gap-1.5">
            <FaceImg src={url} face={face} name={label} className="size-16" />
            <figcaption className="text-xs text-muted-foreground">크게 보기</figcaption>
          </figure>
        </div>

        <div className="flex justify-center">
          <Button type="button" size="sm" variant="ghost" disabled={sameFace(face, DEFAULT_FACE)} onClick={() => setFace(DEFAULT_FACE)}>
            기본 위치로
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="h-11" onClick={onClose}>취소</Button>
          <Button type="button" className="h-11" disabled={!size || !changed} onClick={() => onApply(face)}>적용</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 무대가 화면보다 넓으면(좁은 휴대폰) 실제 폭에 맞춰 --stage-scale을 준다. 계산은 늘 원래 무대 크기로 한다 */
function StageScaler() {
  return <span aria-hidden ref={scaleStage} className="hidden" />;
}

/** 모듈 함수라 참조가 바뀌지 않아, 끄는 동안 다시 그려져도 감시를 새로 걸지 않는다 */
function scaleStage(el: HTMLSpanElement | null) {
  const stage = el?.parentElement;
  if (!stage) return;
  const apply = () => stage.style.setProperty("--stage-scale", String((stage.clientWidth || STAGE) / STAGE));
  apply();
  const observer = new ResizeObserver(apply);
  observer.observe(stage);
  return () => observer.disconnect();
}
