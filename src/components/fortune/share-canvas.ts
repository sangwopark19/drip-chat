import { FORTUNE_CHARACTERS } from "@/lib/fortune/characters";
import type { Reading } from "@/lib/fortune/shared";
import { barRatio, ELEMENT_COLORS, TAROT_ICONS } from "./palette";

/* 공유 카드 그리기. 브라우저에서 바로 그려 서버로 보내지 않는다. 생년월일, 태어난 시각, 성별은 결과에 없어 실을 수 없다. */

export const SHARE_SIZES = [
  { id: "story", label: "스토리", w: 1080, h: 1920 }, { id: "feed", label: "피드", w: 1080, h: 1350 }, { id: "x", label: "X", w: 1200, h: 675 },
] as const;
export type ShareSize = (typeof SHARE_SIZES)[number];
type Ctx = CanvasRenderingContext2D;
type Box = { x: number; y: number; w: number; h: number };
const GOLD = "#e6c992", LIGHT = "#f6e7c1", SUB = "#b3b0c4", NIGHT = "#0b0d1c";
const SANS = '"Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(Error("image"));
    image.src = src;
  });
}

/** 칸을 꽉 채우게 잘라 그린다. focusY는 세로로 남길 자리(0 위, 1 아래) */
function cover(ctx: Ctx, image: HTMLImageElement, box: Box, focusX: number, focusY: number) {
  const scale = Math.max(box.w / image.width, box.h / image.height);
  const w = box.w / scale, h = box.h / scale;
  ctx.drawImage(image, (image.width - w) * focusX, (image.height - h) * focusY, w, h, box.x, box.y, box.w, box.h);
}

/** 어절에서 끊어 줄을 나눈다 */
function wrap(ctx: Ctx, text: string, width: number) {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const joined = lines.length ? `${lines.at(-1)} ${word}` : word;
    if (lines.length && ctx.measureText(joined).width <= width) lines[lines.length - 1] = joined;
    else lines.push(word);
  }
  return lines;
}

function text(ctx: Ctx, value: string, x: number, y: number, font: string, color: string) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

function portrait(ctx: Ctx, image: HTMLImageElement, box: Box) {
  const path = new Path2D();
  path.roundRect(box.x, box.y, box.w, box.h, [box.w / 2, box.w / 2, 20, 20]);
  ctx.save();
  ctx.clip(path);
  cover(ctx, image, box, 0.5, 0.15);
  ctx.restore();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 5;
  ctx.stroke(path);
}

function bars(ctx: Ctx, elements: { name: string; count: number }[], box: Box) {
  const counts = elements.map((e) => e.count);
  const step = box.w / elements.length;
  elements.forEach((e, i) => {
    const height = Math.max(6, barRatio(e.count, counts) * (box.h - 44));
    ctx.fillStyle = ELEMENT_COLORS[i];
    ctx.beginPath();
    ctx.roundRect(box.x + step * i + step * 0.12, box.y + box.h - 44 - height, step * 0.76, height, [10, 10, 3, 3]);
    ctx.fill();
    text(ctx, e.name, box.x + step * (i + 0.5), box.y + box.h - 20, `400 28px ${SANS}`, SUB);
  });
}

function tarot(ctx: Ctx, cards: NonNullable<Reading["cards"]>, box: Box, serif: string) {
  const h = box.h - 44, w = Math.min(h * 0.67, box.w / 3 - 16), step = w + 24;
  cards.forEach((card, i) => {
    const x = box.x + box.w / 2 + (i - 1) * step;
    ctx.fillStyle = "#1b1a3c";
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, box.y, w, h, 14);
    ctx.fill();
    ctx.stroke();
    text(ctx, TAROT_ICONS[card.no], x, box.y + h * 0.4, `400 ${w * 0.34}px ${SANS}`, LIGHT);
    ctx.font = `600 ${w * 0.15}px ${serif}`;
    const lines = wrap(ctx, card.name, w - 12);
    lines.forEach((l, n) => text(ctx, l, x, box.y + h * 0.7 + n * w * 0.19, ctx.font, LIGHT));
    text(ctx, card.position, x, box.y + box.h - 12, `400 26px ${SANS}`, SUB);
  });
}

function graphic(ctx: Ctx, reading: Reading, box: Box, serif: string) {
  if (reading.chart) return bars(ctx, reading.chart.elements, box);
  if (reading.cards) return tarot(ctx, reading.cards, box, serif);
  ctx.font = `400 32px ${SANS}`;
  wrap(ctx, reading.sign!.detail, box.w).forEach((l, i) => text(ctx, l, box.x + box.w / 2, box.y + 34 + i * 46, ctx.font, SUB));
}

/** 크기마다 그림과 글이 놓일 자리 */
function layoutOf({ id }: ShareSize) {
  if (id === "story") return { arch: { x: 300, y: 270, w: 480, h: 690 }, cx: 540, brand: 200, heading: 1040, title: 1150, box: { x: 240, y: 1210, w: 600, h: 260 }, quote: 1570, tag: 1770, width: 860 };
  if (id === "feed") return { arch: { x: 350, y: 120, w: 380, h: 510 }, cx: 540, brand: 80, heading: 690, title: 785, box: { x: 270, y: 825, w: 540, h: 220 }, quote: 1130, tag: 1290, width: 900 };
  return { arch: { x: 70, y: 70, w: 370, h: 535 }, cx: 820, brand: 82, heading: 140, title: 230, box: { x: 600, y: 256, w: 440, h: 186 }, quote: 534, tag: 640, width: 680 };
}

/** 사이트 글꼴 이름은 빌드마다 달라 화면에서 읽어 온다 */
async function serifOf(canvas: HTMLCanvasElement, sample: string) {
  const family = getComputedStyle(canvas).getPropertyValue("--font-hahmlet").trim();
  const serif = `${family ? `${family}, ` : ""}"Noto Serif KR", AppleMyungjo, serif`;
  await document.fonts.load(`600 60px ${serif}`, sample).catch(() => []);
  return serif;
}

export async function drawShareCard(canvas: HTMLCanvasElement, size: ShareSize, reading: Reading) {
  const { heading, title, quote } = reading.share;
  const [art, night, serif] = await Promise.all([
    loadImage(FORTUNE_CHARACTERS[reading.kind].image), loadImage("/images/fortune/night.jpg"),
    serifOf(canvas, title + quote + (reading.cards?.map((c) => c.name).join("") ?? "")),
  ]);
  canvas.width = size.w;
  canvas.height = size.h;
  const ctx = canvas.getContext("2d")!;
  const at = layoutOf(size);
  cover(ctx, night, { x: 0, y: 0, w: size.w, h: size.h }, 0.78, 0);
  const shade = ctx.createLinearGradient(0, 0, 0, size.h);
  shade.addColorStop(0, "rgba(11,13,28,.7)");
  shade.addColorStop(0.45, "rgba(11,13,28,.9)");
  shade.addColorStop(0.75, NIGHT);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, size.w, size.h);
  ctx.textAlign = "center";
  portrait(ctx, art, at.arch);
  text(ctx, "아른 새해 운세", at.cx, at.brand, `600 34px ${SANS}`, GOLD);
  text(ctx, heading, at.cx, at.heading, `400 34px ${SANS}`, SUB);
  if (title) text(ctx, title, at.cx, at.title, `600 86px ${serif}`, LIGHT);
  // 타로는 제목이 없어 카드를 그 자리까지 올려 크게 그린다.
  const box = title ? at.box : { ...at.box, y: at.heading + 36, h: at.box.y + at.box.h - at.heading - 36 };
  graphic(ctx, reading, box, serif);
  ctx.font = `600 ${size.id === "x" ? 38 : 44}px ${serif}`;
  const lines = wrap(ctx, `“${quote}”`, at.width);
  lines.forEach((l, i) => text(ctx, l, at.cx, at.quote + (i - (lines.length - 1) / 2) * (size.id === "x" ? 52 : 62), ctx.font, "#f3eee6"));
  text(ctx, "#아른새해운세   areun.ai", at.cx, at.tag, `600 30px ${SANS}`, GOLD);
}
