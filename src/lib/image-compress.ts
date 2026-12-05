/*
 * 업로드 전 이미지 줄이기의 판단 규칙 (브라우저 없이 테스트한다). 실제 그리기·인코딩은 components/character-editor/upload.ts.
 * - JPEG·PNG·WebP만 줄인다. GIF와 움직이는 PNG(APNG)·WebP는 그대로 올린다(첫 장면만 남으면 안 된다).
 * - 긴 변이 2048px를 넘거나 1.5MB를 넘으면 긴 변 2048px 이하로 줄여 WebP(안 되면 JPEG, 투명이 있으면 PNG)로 다시 만든다.
 * - 결과가 원본보다 작을 때만 바꾼다.
 */

export const COMPRESS_MAX_SIDE = 2048;
export const COMPRESS_MIN_BYTES = 1.5 * 1024 * 1024;
export const COMPRESS_QUALITY = 0.86;

const COMPRESSIBLE = new Set(["image/jpeg", "image/png", "image/webp"]);

/** 줄일 수 있는 형식인지 (GIF 제외) */
export function isCompressibleType(type: string) {
  return COMPRESSIBLE.has(type);
}

/**
 * 움직이는 PNG(acTL 청크가 IDAT보다 앞)·WebP(VP8X 애니메이션 표시 또는 ANIM 청크)인지. 보통 앞부분 바이트만 보면 된다.
 * PNG는 IDAT 앞 청크(메타데이터)가 받은 바이트보다 길면 판단할 수 없어 null을 돌려준다. 그때는 파일 전체로 다시 본다.
 */
export function isAnimatedImage(bytes: Uint8Array, type: string): boolean | null {
  const ascii = (at: number, text: string) => [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0));
  if (type === "image/png") {
    // 8바이트 서명 뒤 청크: [길이 4][종류 4][데이터][CRC 4]
    let at = 8;
    while (at + 8 <= bytes.length) {
      const length = ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
      if (ascii(at + 4, "acTL")) return true;
      if (ascii(at + 4, "IDAT") || ascii(at + 4, "IEND")) return false;
      at += 12 + length;
    }
    return null;
  }
  if (type === "image/webp") {
    if (!ascii(0, "RIFF") || !ascii(8, "WEBP")) return false;
    if (ascii(12, "VP8X") && bytes.length > 20 && (bytes[20] & 0x02) !== 0) return true;
    for (let i = 12; i + 4 <= Math.min(bytes.length, 4096); i++) if (ascii(i, "ANIM")) return true;
    return false;
  }
  return false;
}

/** 줄일지와 목표 크기. 줄이지 않으면 null */
export function compressionPlan(input: { type: string; size: number; width: number; height: number; animated?: boolean }) {
  if (!isCompressibleType(input.type) || input.animated) return null;
  if (!(input.width > 0 && input.height > 0)) return null;
  const longest = Math.max(input.width, input.height);
  if (longest <= COMPRESS_MAX_SIDE && input.size <= COMPRESS_MIN_BYTES) return null;
  const scale = Math.min(1, COMPRESS_MAX_SIDE / longest);
  return {
    width: Math.max(1, Math.round(input.width * scale)),
    height: Math.max(1, Math.round(input.height * scale)),
  };
}

/**
 * 다시 만든 이미지의 형식 후보 (앞에서부터 시도). WebP는 투명을 지킨다.
 * WebP를 못 만드는 브라우저에서는 투명이 있으면 PNG, 없으면 JPEG.
 */
export function encodeCandidates(hasAlpha: boolean): string[] {
  return hasAlpha ? ["image/webp", "image/png"] : ["image/webp", "image/jpeg"];
}

/** 원본보다 작을 때만 다시 만든 파일을 쓴다 */
export function keepCompressed(originalSize: number, compressedSize: number) {
  return compressedSize > 0 && compressedSize < originalSize;
}

/** 형식에 맞게 파일 이름 확장자를 바꾼다 */
export function renameForType(name: string, type: string) {
  const ext = type === "image/webp" ? "webp" : type === "image/png" ? "png" : "jpg";
  const base = name.replace(/\.[^./\\]+$/, "") || "image";
  return `${base}.${ext}`;
}
