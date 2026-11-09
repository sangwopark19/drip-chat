"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HEATMAP_PREVIEW_PARAM } from "@/lib/analytics/shared";
import type { HeatmapDevice, HeatmapPoint } from "@/lib/queries/analytics";

/*
 * 클릭 히트맵. 같은 사이트 페이지를 iframe(?__heatmap=1, next.config.ts가 같은 출처 프레임만 허용)으로 띄우고 그 위에 클릭 밀도를 그린다.
 * 클릭마다 남긴 CSS 경로로 지금 화면의 같은 요소를 찾아 그 안의 같은 위치에 찍고, 요소를 못 찾으면 문서 좌표(화면 너비 비율로 보정)를 쓴다.
 * iframe 안에서는 수집기가 꺼진다(lib/analytics/tracker.ts).
 */

const FRAME_WIDTH: Record<HeatmapDevice, number> = { mobile: 390, tablet: 820, desktop: 1280 };
const MAX_HEIGHT = 8000;
const RADIUS = 18;

/** 미리보기에서 숨기는 화면 덮개 (대화상자·시트·쿠키 배너·알림) */
const PREVIEW_HIDDEN = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[data-slot="dialog-overlay"]',
  '[data-slot="alert-dialog-overlay"]',
  '[data-slot="sheet-overlay"]',
  '[aria-label="쿠키 사용 안내"]',
  "[data-sonner-toaster]",
].join(",");

/** 적음 → 많음: 파랑 → 청록 → 초록 → 노랑 → 빨강 (열 지도 관례, 범례와 함께 쓴다) */
const HEAT_STOPS: [number, string][] = [
  [0, "rgba(37, 99, 235, 0)"],
  [0.15, "rgba(37, 99, 235, 0.7)"],
  [0.35, "rgba(6, 182, 212, 0.8)"],
  [0.55, "rgba(34, 197, 94, 0.85)"],
  [0.75, "rgba(234, 179, 8, 0.9)"],
  [1, "rgba(239, 68, 68, 0.95)"],
];

function palette() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 1;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  for (const [at, color] of HEAT_STOPS) g.addColorStop(at, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 1);
  return ctx.getImageData(0, 0, 256, 1).data;
}

function locate(doc: Document, p: HeatmapPoint, width: number) {
  if (p.sel) {
    try {
      const el = doc.querySelector(p.sel);
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const win = doc.defaultView;
          return { x: rect.left + (win?.scrollX ?? 0) + p.ox * rect.width, y: rect.top + (win?.scrollY ?? 0) + p.oy * rect.height, matched: true };
        }
      }
    } catch {
      // 잘못된 선택자는 좌표로 대신한다
    }
  }
  return { x: p.vw ? (p.x * width) / p.vw : p.x, y: p.y, matched: false };
}

export function HeatmapViewer({ path, device, points }: { path: string; device: HeatmapDevice; points: HeatmapPoint[] }) {
  const width = FRAME_WIDTH[device];
  const outerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(900);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [matched, setMatched] = useState(0);
  const [showHeat, setShowHeat] = useState(true);
  const [reload, setReload] = useState(0);

  // 화면 너비에 맞춰 줄인다
  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [width]);

  const draw = useCallback(() => {
    const frame = frameRef.current;
    const canvas = canvasRef.current;
    const doc = frame?.contentDocument;
    if (!frame || !canvas || !doc?.documentElement) return;
    const docHeight = Math.min(MAX_HEIGHT, Math.max(doc.documentElement.scrollHeight, doc.body?.scrollHeight ?? 0, 600));
    setHeight(docHeight);
    canvas.width = width;
    canvas.height = docHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // 1) 클릭마다 흐린 원을 겹쳐 밀도(알파)를 쌓는다
    ctx.clearRect(0, 0, width, docHeight);
    let hit = 0;
    const alpha = Math.max(0.04, Math.min(0.35, 12 / Math.sqrt(points.length + 1)));
    for (const p of points) {
      const at = locate(doc, p, width);
      if (at.matched) hit++;
      if (at.x < 0 || at.y < 0 || at.x > width || at.y > docHeight) continue;
      const g = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, RADIUS);
      g.addColorStop(0, `rgba(0,0,0,${alpha})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(at.x - RADIUS, at.y - RADIUS, RADIUS * 2, RADIUS * 2);
    }
    setMatched(hit);

    // 2) 밀도를 색으로 바꾼다
    const image = ctx.getImageData(0, 0, width, docHeight);
    const colors = palette();
    const data = image.data;
    let max = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > max) max = data[i];
    if (max > 0) {
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (!a) continue;
        const idx = Math.min(255, Math.round((a / max) * 255)) * 4;
        data[i] = colors[idx];
        data[i + 1] = colors[idx + 1];
        data[i + 2] = colors[idx + 2];
        data[i + 3] = colors[idx + 3];
      }
    }
    ctx.putImageData(image, 0, 0);
    setState("ready");
  }, [points, width]);

  // 페이지가 그려진 뒤(클라이언트 렌더·이미지 포함) 두 번 그린다
  const onLoad = useCallback(() => {
    try {
      const doc = frameRef.current?.contentDocument;
      if (!doc || doc.location.href === "about:blank") return;
      // 미리보기 안에서 링크를 눌러 다른 페이지로 가지 않게 막고, 화면을 가리는 팝업·쿠키 배너·알림은 숨긴다.
      doc.addEventListener("click", (e) => e.preventDefault(), true);
      if (!doc.getElementById("heatmap-preview-style")) {
        const style = doc.createElement("style");
        style.id = "heatmap-preview-style";
        style.textContent = `${PREVIEW_HIDDEN}{display:none!important}html,body{overflow:visible!important;pointer-events:auto!important}`;
        doc.head.appendChild(style);
      }
      setTimeout(draw, 800);
      setTimeout(draw, 2500);
    } catch {
      setState("error");
    }
  }, [draw]);

  // 하이드레이션 전에 iframe이 이미 다 불러왔으면 load 이벤트를 놓치므로 직접 확인한다.
  useEffect(() => {
    if (frameRef.current?.contentDocument?.readyState !== "complete") return;
    const timer = setTimeout(onLoad, 0);
    return () => clearTimeout(timer);
  }, [onLoad, reload]);

  const src = `${path}${path.includes("?") ? "&" : "?"}${HEATMAP_PREVIEW_PARAM}=1`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <span>적음</span>
          <span
            className="h-2 w-28 rounded-full"
            style={{ background: `linear-gradient(to right, ${HEAT_STOPS.slice(1).map(([at, c]) => `${c} ${at * 100}%`).join(", ")})` }}
            aria-hidden
          />
          <span>많음</span>
          {state === "ready" && points.length > 0 && (
            <span className="ml-2">
              요소 위치로 찍은 클릭 {Math.round((matched / points.length) * 100)}% · 나머지는 좌표로 찍었어요
            </span>
          )}
        </div>
        <div className="flex gap-1.5">
          <Button type="button" variant="outline" size="sm" className="h-7 rounded-lg text-xs" onClick={() => setShowHeat((v) => !v)}>
            {showHeat ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            {showHeat ? "열지도 숨기기" : "열지도 보기"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-lg text-xs"
            onClick={() => {
              setState("loading");
              setReload((n) => n + 1);
            }}
          >
            <RotateCw className="size-3.5" /> 다시 그리기
          </Button>
        </div>
      </div>
      <div ref={outerRef} className="w-full overflow-hidden rounded-2xl border border-border/70 bg-background">
        <div className="relative mx-auto" style={{ width: width * scale, height: height * scale }}>
          <div className="absolute left-0 top-0 origin-top-left" style={{ width, height, transform: `scale(${scale})` }}>
            <iframe
              key={`${src}-${reload}`}
              ref={frameRef}
              src={src}
              title={`${path} 미리보기`}
              onLoad={onLoad}
              className="pointer-events-none absolute inset-0 border-0 bg-background"
              style={{ width, height }}
              sandbox="allow-same-origin allow-scripts"
            />
            <canvas ref={canvasRef} className="absolute inset-0" style={{ width, height, opacity: showHeat ? 1 : 0 }} aria-hidden />
          </div>
          {state !== "ready" && (
            <div className="absolute inset-0 flex items-center justify-center bg-background/70 text-sm text-muted-foreground">
              {state === "loading" ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" /> 페이지를 불러오는 중…
                </span>
              ) : (
                "이 페이지는 미리보기로 띄울 수 없어요."
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
