import type { CSSProperties } from "react";

/*
 * 대화방 얼굴(원) 안에 그림의 어느 부분을 보일지 (서버·클라이언트 공용, 순수 함수).
 *
 * 그림 파일은 그대로 두고 CSS로만 잘라 보여 준다. 그래서 새 파일·업로드 한도가 없고, 다시 인코딩하지 않는 AI 그림·움직이는 그림에도 쓴다.
 *   - x·y: 원을 움직일 수 있는 거리의 비율(0~1). 0이면 왼쪽·위 끝, 1이면 오른쪽·아래 끝이다 (lib/image-crop.ts와 같은 뜻).
 *   - zoom: 원을 꽉 채운 크기에서 더 확대한 배율(1~FACE_ZOOM_MAX).
 * object-position과 transform-origin을 같은 점에 두면 그림의 실제 크기를 몰라도 위 뜻 그대로 그려진다 (faceStyle).
 */
export type FaceFrame = { x: number; y: number; zoom: number };

export const FACE_ZOOM_MAX = 3;

/**
 * 조정하지 않은 그림의 기본 위치: 가로 가운데, 세로 위 끝.
 * 캐릭터 그림은 대부분 세로(3:4~5:8)이고 얼굴이 위쪽 20~30%에 있어, 가운데를 자르면 목·가슴만 보였다
 * (2026-12-18 운영 공개작 대화방 얼굴 표본 88장 비교). 목록 썸네일(object-top)과도 같은 기준이다.
 */
export const DEFAULT_FACE: FaceFrame = { x: 0.5, y: 0, zoom: 1 };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const round = (n: number) => Math.round(n * 1000) / 1000;

/** jsonb에서 읽은 값을 믿지 않고 범위 안의 값만 돌려준다. 모양이 다르면 없음(기본 위치) */
export function parseFace(value: unknown): FaceFrame | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { x, y, zoom } = value as Record<string, unknown>;
  if (![x, y, zoom].every((n) => typeof n === "number" && Number.isFinite(n))) return undefined;
  return { x: clamp(x as number, 0, 1), y: clamp(y as number, 0, 1), zoom: clamp(zoom as number, 1, FACE_ZOOM_MAX) };
}

/** 기본 위치와 같으면 저장하지 않는다(없음 = 기본). 소수점은 셋째 자리까지 */
export function storedFace(face: FaceFrame | undefined): FaceFrame | undefined {
  const parsed = parseFace(face);
  if (!parsed) return undefined;
  const value = { x: round(parsed.x), y: round(parsed.y), zoom: round(parsed.zoom) };
  return sameFace(value, DEFAULT_FACE) ? undefined : value;
}

export function sameFace(a: FaceFrame | undefined, b: FaceFrame | undefined) {
  const [p, q] = [a ?? DEFAULT_FACE, b ?? DEFAULT_FACE];
  return p.x === q.x && p.y === q.y && p.zoom === q.zoom;
}

/** 원 안의 그림(object-fit: cover)에 줄 스타일. 감싼 원이 overflow를 잘라야 확대가 원 밖으로 넘치지 않는다 */
export function faceStyle(face: FaceFrame | undefined): CSSProperties {
  const { x, y, zoom } = parseFace(face) ?? DEFAULT_FACE;
  const point = `${round(x * 100)}% ${round(y * 100)}%`;
  return zoom > 1 ? { objectPosition: point, transform: `scale(${round(zoom)})`, transformOrigin: point } : { objectPosition: point };
}

/**
 * 지름 size px의 원에서 dx·dy px만큼 끈 뒤의 위치. 그림을 끄는 방향으로 그림이 따라온다.
 * 움직일 수 있는 거리(확대한 그림 크기 - 원 지름)로 나눠 비율을 바꾼다. 원보다 남는 쪽이 없으면 가운데로 둔다.
 */
export function panFace(face: FaceFrame, image: { width: number; height: number }, size: number, dx: number, dy: number): FaceFrame {
  const scale = (size / Math.min(image.width, image.height)) * face.zoom;
  const rangeX = image.width * scale - size;
  const rangeY = image.height * scale - size;
  return {
    ...face,
    x: rangeX > 0.5 ? clamp(face.x - dx / rangeX, 0, 1) : 0.5,
    y: rangeY > 0.5 ? clamp(face.y - dy / rangeY, 0, 1) : 0.5,
  };
}

/**
 * 원 안에 보이는 그림 영역(원본 픽셀 기준 정사각형). 미리보기 캔버스·검사에서 CSS와 같은 결과를 그린다.
 * faceStyle의 object-position·transform-origin을 함께 풀면 왼쪽 위 = 비율 × (그림 크기 - 보이는 한 변)이다.
 */
export function faceRect(width: number, height: number, face: FaceFrame | undefined) {
  const { x, y, zoom } = parseFace(face) ?? DEFAULT_FACE;
  const side = Math.min(width, height) / zoom;
  return { left: x * (width - side), top: y * (height - side), side };
}

/** 보이는 영역의 가운데를 그대로 두고 배율만 바꾼다 (확대 막대를 움직여도 맞춰 둔 얼굴이 밀려나지 않게). */
export function zoomFace(face: FaceFrame, image: { width: number; height: number }, zoom: number): FaceFrame {
  const { width, height } = image;
  const before = faceRect(width, height, face);
  const next = clamp(zoom, 1, FACE_ZOOM_MAX);
  const side = Math.min(width, height) / next;
  const ratio = (center: number, length: number) => (length - side > 0.5 ? clamp((center - side / 2) / (length - side), 0, 1) : 0.5);
  return {
    x: ratio(before.left + before.side / 2, width),
    y: ratio(before.top + before.side / 2, height),
    zoom: next,
  };
}

/**
 * 이미지 목록이 바뀔 때, 같은 ID인데 주소가 바뀐(교체·위치 조정한) 그림의 얼굴 위치는 지운다.
 * 예전 그림에 맞춘 위치를 새 그림에 그대로 쓰면 엉뚱한 곳이 보인다. 바뀐 것이 없으면 같은 배열.
 */
export function dropStaleFaces<T extends { id: string; url: string; face?: FaceFrame }>(previous: readonly T[], next: T[]): T[] {
  const urls = new Map(previous.map((i) => [i.id, i.url]));
  if (!next.some((i) => i.face && urls.has(i.id) && urls.get(i.id) !== i.url)) return next;
  return next.map((image) => {
    if (!image.face || !urls.has(image.id) || urls.get(image.id) === image.url) return image;
    const rest = { ...image };
    delete rest.face;
    return rest;
  });
}
