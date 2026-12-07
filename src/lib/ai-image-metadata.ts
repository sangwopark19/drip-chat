import { APP_NAME } from "@/lib/config";

/*
 * AI가 만든 이미지 파일에 'AI 생성' 사실을 기계가 읽을 수 있는 메타데이터(XMP)로 넣는다.
 * 인공지능기본법 제31조제2항·시행령 제23조제2항제2호의 '기계가 판독할 수 있는 방법' 표시다(정리는 docs/ARCHITECTURE.md 'AI 생성 표시').
 * 이 방법은 안내 문구를 1회 이상 함께 줘야 해서 화면 표시·내려받기 안내(lib/ai-image-label.ts)와 짝으로 쓴다.
 * - 값: IPTC 디지털 소스 유형 `trainedAlgorithmicMedia`(생성형 AI가 만든 미디어). 구글·메타 등이 'AI 생성' 표시에 읽는 표준 값이다.
 * - 그림은 다시 인코딩하지 않는다. 파일 컨테이너에 XMP 조각만 끼워 넣어 화질·픽셀이 그대로다.
 * - 그림 위에 찍는 워터마크는 쓰지 않는다. 제작자가 표지·에셋으로 쓰는 이미지이고, 실제와 구분하기 어려운 결과물이 아닌 일반 생성물과
 *   예술적·창의적 표현물은 비가시적 표시가 허용된다(법 제31조제3항 후단, 가이드라인). 화면 표시는 components/common/ai-image-notice.tsx.
 * 브라우저 API나 Node 전용 모듈을 쓰지 않아 서버·스크립트·테스트 어디서나 돈다.
 */

/** IPTC Digital Source Type: 생성형 AI가 만든 미디어 (https://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia) */
export const AI_DIGITAL_SOURCE_TYPE = "http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia";

/** 파일 정보를 열어 본 사람이 읽는 문장 (dc:description) */
export const AI_IMAGE_DESCRIPTION = "생성형 인공지능(AI)으로 만든 이미지입니다. AI-generated image.";

const XMP_BODY = [
  '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
  '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
  '<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">',
  `<Iptc4xmpExt:DigitalSourceType>${AI_DIGITAL_SOURCE_TYPE}</Iptc4xmpExt:DigitalSourceType>`,
  `<xmp:CreatorTool>${APP_NAME} AI 이미지 (areun.ai)</xmp:CreatorTool>`,
  `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${AI_IMAGE_DESCRIPTION}</rdf:li></rdf:Alt></dc:description>`,
  "</rdf:Description>",
  "</rdf:RDF>",
  "</x:xmpmeta>",
].join("\n");

/** 파일에 넣는 XMP 패킷 (모든 이미지가 같은 값이라 같은 입력에는 같은 결과가 나온다) */
export const AI_IMAGE_XMP = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>\n${XMP_BODY}\n<?xpacket end="w"?>`;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const ascii = (bytes: Uint8Array, at: number, text: string) => {
  if (at + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
};

function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const u32le = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
const u32be = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const le32 = (n: number) => Uint8Array.of(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff);
const be32 = (n: number) => Uint8Array.of((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
const le24 = (n: number) => Uint8Array.of(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff);

export type ImageFormat = "webp" | "png" | "jpeg" | "svg";

/** 파일 머리로 형식을 알아낸다 (받은 content-type은 믿지 않는다). 모르는 형식이면 null */
export function sniffImageFormat(bytes: Uint8Array): ImageFormat | null {
  if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) return "webp";
  if (bytes.length > 8 && bytes[0] === 0x89 && ascii(bytes, 1, "PNG\r\n\x1a\n")) return "png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/.test(decoder.decode(bytes.subarray(0, 1024)))) return "svg";
  return null;
}

// ── WebP (RIFF) ─────────────────────────────────────────────────────────

type RiffChunk = { type: string; data: Uint8Array };

/** RIFF 청크: [종류 4][길이 4 LE][데이터][길이가 홀수면 채움 1]. 길이가 파일을 벗어나면 null */
function riffChunks(bytes: Uint8Array): RiffChunk[] | null {
  const chunks: RiffChunk[] = [];
  let at = 12;
  while (at < bytes.length) {
    if (at + 8 > bytes.length) return null;
    const size = u32le(bytes, at + 4);
    const end = at + 8 + size;
    if (end > bytes.length) return null;
    chunks.push({ type: decoder.decode(bytes.subarray(at, at + 4)), data: bytes.subarray(at + 8, end) });
    at = end + (size & 1);
  }
  return chunks;
}

function riffChunk(type: string, data: Uint8Array) {
  return concat([encoder.encode(type), le32(data.length), data, data.length & 1 ? Uint8Array.of(0) : new Uint8Array(0)]);
}

const WEBP_XMP_FLAG = 0x04;
const WEBP_ALPHA_FLAG = 0x10;

/** 단순 형식(VP8·VP8L)의 그림 크기와 알파 여부. 메타데이터를 넣으려면 확장 형식 머리(VP8X)에 적어야 한다 */
function webpSimpleInfo(chunk: RiffChunk): { width: number; height: number; alpha: boolean } | null {
  const d = chunk.data;
  if (chunk.type === "VP8 ") {
    // 프레임 태그 3바이트 + 시작 코드 9d 01 2a + 너비·높이(각 14비트)
    if (d.length < 10 || d[3] !== 0x9d || d[4] !== 0x01 || d[5] !== 0x2a) return null;
    return { width: (d[6] | (d[7] << 8)) & 0x3fff, height: (d[8] | (d[9] << 8)) & 0x3fff, alpha: false };
  }
  if (chunk.type === "VP8L") {
    // 서명 0x2f + [너비-1 14비트][높이-1 14비트][알파 1비트][버전 3비트]
    if (d.length < 5 || d[0] !== 0x2f) return null;
    const bits = u32le(d, 1);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, alpha: ((bits >>> 28) & 1) === 1 };
  }
  return null;
}

function embedWebp(bytes: Uint8Array, xmp: Uint8Array): Uint8Array | null {
  const chunks = riffChunks(bytes);
  if (!chunks?.length) return null;
  let header: Uint8Array;
  let rest: RiffChunk[];
  if (chunks[0].type === "VP8X") {
    if (chunks[0].data.length < 10) return null;
    header = chunks[0].data.slice();
    header[0] |= WEBP_XMP_FLAG;
    rest = chunks.slice(1);
  } else {
    const info = webpSimpleInfo(chunks[0]);
    if (!info || !info.width || !info.height) return null;
    header = concat([Uint8Array.of(WEBP_XMP_FLAG | (info.alpha ? WEBP_ALPHA_FLAG : 0), 0, 0, 0), le24(info.width - 1), le24(info.height - 1)]);
    rest = chunks;
  }
  // XMP 청크는 그림 데이터·EXIF 뒤, 파일 맨 끝에 둔다. 이미 있던 XMP는 바꿔 끼운다.
  const body = concat([
    encoder.encode("WEBP"),
    riffChunk("VP8X", header),
    ...rest.filter((c) => c.type !== "XMP ").map((c) => riffChunk(c.type, c.data)),
    riffChunk("XMP ", xmp),
  ]);
  return concat([encoder.encode("RIFF"), le32(body.length), body]);
}

function webpXmp(bytes: Uint8Array) {
  const chunk = riffChunks(bytes)?.find((c) => c.type === "XMP ");
  return chunk ? decoder.decode(chunk.data) : null;
}

// ── PNG ─────────────────────────────────────────────────────────────────

const PNG_XMP_KEYWORD = "XML:com.adobe.xmp";

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

type PngChunk = { type: string; data: Uint8Array };

/** PNG 청크: [길이 4 BE][종류 4][데이터][CRC 4] */
function pngChunks(bytes: Uint8Array): PngChunk[] | null {
  const chunks: PngChunk[] = [];
  let at = 8;
  while (at < bytes.length) {
    if (at + 12 > bytes.length) return null;
    const size = u32be(bytes, at);
    const end = at + 12 + size;
    if (end > bytes.length) return null;
    chunks.push({ type: decoder.decode(bytes.subarray(at + 4, at + 8)), data: bytes.subarray(at + 8, at + 8 + size) });
    at = end;
  }
  return chunks;
}

function pngChunk(type: string, data: Uint8Array) {
  const body = concat([encoder.encode(type), data]);
  return concat([be32(data.length), body, be32(crc32(body))]);
}

const isPngXmp = (c: PngChunk) => c.type === "iTXt" && ascii(c.data, 0, `${PNG_XMP_KEYWORD}\0`);

function embedPng(bytes: Uint8Array, xmp: Uint8Array): Uint8Array | null {
  const chunks = pngChunks(bytes);
  if (!chunks?.length || chunks[0].type !== "IHDR") return null;
  // iTXt: 키워드 \0 압축 여부(0) 압축 방식(0) 언어 \0 번역한 키워드 \0 본문(UTF-8). 그림 머리(IHDR) 바로 뒤에 둔다.
  const itxt = pngChunk("iTXt", concat([encoder.encode(`${PNG_XMP_KEYWORD}\0`), Uint8Array.of(0, 0, 0, 0), xmp]));
  return concat([
    bytes.subarray(0, 8),
    pngChunk(chunks[0].type, chunks[0].data),
    itxt,
    ...chunks
      .slice(1)
      .filter((c) => !isPngXmp(c))
      .map((c) => pngChunk(c.type, c.data)),
  ]);
}

function pngXmp(bytes: Uint8Array) {
  const chunk = pngChunks(bytes)?.find(isPngXmp);
  if (!chunk) return null;
  // 키워드 \0 뒤 플래그 2바이트, 언어 \0, 번역한 키워드 \0 를 건너뛴다.
  let at = PNG_XMP_KEYWORD.length + 3;
  for (let skipped = 0; skipped < 2 && at < chunk.data.length; at++) if (chunk.data[at] === 0) skipped++;
  return decoder.decode(chunk.data.subarray(at));
}

// ── JPEG ────────────────────────────────────────────────────────────────

const JPEG_XMP_HEADER = "http://ns.adobe.com/xap/1.0/\0";

type JpegSegment = { marker: number; data: Uint8Array };

/** 그림 데이터(SOS) 앞의 머리 조각들과, 그 뒤 나머지 바이트 */
function jpegSegments(bytes: Uint8Array): { segments: JpegSegment[]; rest: Uint8Array } | null {
  const segments: JpegSegment[] = [];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const size = (bytes[at + 2] << 8) | bytes[at + 3];
    if (size < 2 || at + 2 + size > bytes.length) return null;
    segments.push({ marker, data: bytes.subarray(at + 4, at + 2 + size) });
    at += 2 + size;
  }
  return { segments, rest: bytes.subarray(at) };
}

function jpegSegment(marker: number, data: Uint8Array) {
  const size = data.length + 2;
  return concat([Uint8Array.of(0xff, marker, size >> 8, size & 0xff), data]);
}

const isJpegXmp = (s: JpegSegment) => s.marker === 0xe1 && ascii(s.data, 0, JPEG_XMP_HEADER);

function embedJpeg(bytes: Uint8Array, xmp: Uint8Array): Uint8Array | null {
  const parsed = jpegSegments(bytes);
  if (!parsed) return null;
  const kept = parsed.segments.filter((s) => !isJpegXmp(s));
  // JFIF(APP0)·Exif(APP1) 머리는 파일 맨 앞에 있어야 해서 그 뒤에 넣는다.
  const lead = kept.findIndex((s) => !(s.marker === 0xe0 || (s.marker === 0xe1 && ascii(s.data, 0, "Exif\0\0"))));
  const split = lead === -1 ? kept.length : lead;
  return concat([
    Uint8Array.of(0xff, 0xd8),
    ...kept.slice(0, split).map((s) => jpegSegment(s.marker, s.data)),
    jpegSegment(0xe1, concat([encoder.encode(JPEG_XMP_HEADER), xmp])),
    ...kept.slice(split).map((s) => jpegSegment(s.marker, s.data)),
    parsed.rest,
  ]);
}

function jpegXmp(bytes: Uint8Array) {
  const segment = jpegSegments(bytes)?.segments.find(isJpegXmp);
  return segment ? decoder.decode(segment.data.subarray(JPEG_XMP_HEADER.length)) : null;
}

// ── SVG (API 키 없이 돌리는 모의 이미지) ─────────────────────────────────

function embedSvg(bytes: Uint8Array): Uint8Array | null {
  const text = decoder.decode(bytes);
  if (text.includes(AI_DIGITAL_SOURCE_TYPE)) return bytes;
  const open = /<svg[^>]*>/.exec(text);
  if (!open) return null;
  const at = open.index + open[0].length;
  return encoder.encode(`${text.slice(0, at)}<metadata>${XMP_BODY}</metadata>${text.slice(at)}`);
}

// ── 공개 함수 ───────────────────────────────────────────────────────────

/**
 * 이미지 파일에 AI 생성 메타데이터를 넣은 새 바이트를 돌려준다 (WebP·PNG·JPEG·SVG). 그림 데이터는 건드리지 않는다.
 * 모르는 형식이거나 파일이 깨져 넣을 수 없으면 null.
 */
export function embedAiImageMetadata(bytes: Uint8Array): Uint8Array | null {
  const xmp = encoder.encode(AI_IMAGE_XMP);
  switch (sniffImageFormat(bytes)) {
    case "webp":
      return embedWebp(bytes, xmp);
    case "png":
      return embedPng(bytes, xmp);
    case "jpeg":
      return embedJpeg(bytes, xmp);
    case "svg":
      return embedSvg(bytes);
    default:
      return null;
  }
}

/** 파일에 든 XMP 본문 (없으면 null) */
export function readImageXmp(bytes: Uint8Array): string | null {
  switch (sniffImageFormat(bytes)) {
    case "webp":
      return webpXmp(bytes);
    case "png":
      return pngXmp(bytes);
    case "jpeg":
      return jpegXmp(bytes);
    case "svg":
      return decoder.decode(bytes);
    default:
      return null;
  }
}

/** 파일에 AI 생성 표시(IPTC 디지털 소스 유형 trainedAlgorithmicMedia)가 들어 있는지 */
export function hasAiImageMetadata(bytes: Uint8Array) {
  return readImageXmp(bytes)?.includes(AI_DIGITAL_SOURCE_TYPE) ?? false;
}
