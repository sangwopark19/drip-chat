import { DRAFT_LIMITS, type DraftImage } from "@/lib/validation/character";

/** 업로드가 성공한 파일만 편집기 메모리에 남긴다. 교체하면 id가 같아도 url이 달라진다. */
export type DeviceUpload = Pick<DraftImage, "id" | "url"> & { filename: string };
export type Suggestion = DeviceUpload & { value: string; selected: boolean };

export function suggestEmotion(filename: string) {
  const base = filename.normalize("NFC").replace(/\.(?:png|jpe?g|webp|gif)$/i, "").trim();
  if (/^(?:img|dsc[f_n]?|pxl|mvimg|photo|image|screenshot|screen shot|kakaotalk|스크린샷|화면 캡처|사진|untitled)[_\s-]*\d/i.test(base)) return "";
  if (/^(?:[0-9a-f]{8}-[0-9a-f-]{26,}|[a-f0-9]{12,})$/i.test(base)) return "";
  // 연도나 장면 번호가 본문 일부일 수 있으므로 4자리 연도와 구분자 없는 숫자는 유지한다.
  const value = base.replace(/^(?:0\d{3}|\d{1,3})[_ .-]+/, "").replace(/(?:[_ -]+(?:0\d{3}|\d{1,3})|\s*\(\d{1,4}\))$/, "").trim();
  if (!/\p{L}/u.test(value)) return "";
  if (/^[a-z\d_-]{10,}$/i.test(value) && (/\d.*\d/.test(value) || /[a-z][A-Z].*[a-z][A-Z]/.test(value))) return "";
  return value;
}

export function suggestionProblem(value: string) {
  const text = value.trim();
  if (!text) return "후보 없음 · 직접 입력 가능";
  if (text.length > DRAFT_LIMITS.emotion) return "20자 초과 · 줄여 주세요";
  if (/\{\{|[\[{<]\s*(?:user|char|bot|유저|사용자|이용자|캐릭터|플레이어)\s*[\]}>]/i.test(text)) return "이름 자리 표기를 수정해 주세요";
  return "";
}

export function availableUploads<T extends DeviceUpload>(images: DraftImage[], uploads: T[]) {
  const byId = new Map(uploads.map(row => [row.id, row]));
  return images.slice(1).flatMap(image => {
    const row = byId.get(image.id);
    return row && row.url === image.url && !image.emotion.trim() ? [row] : [];
  });
}

const key = (text: string) => text.trim().normalize("NFC").toLowerCase();

export function reviewSuggestions(images: DraftImage[], input: Suggestion[]) {
  const rows = availableUploads(images, input);
  const used = new Set(images.map(image => key(image.emotion)).filter(Boolean));
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.selected) counts.set(key(row.value), (counts.get(key(row.value)) ?? 0) + 1);
  }
  return rows.map(row => {
    const name = key(row.value);
    const duplicate = used.has(name) || (counts.get(name) ?? 0) > (row.selected ? 1 : 0);
    const problem = suggestionProblem(row.value) || (duplicate ? "중복 · 수정하거나 한 장만 선택하세요" : "");
    return { ...row, problem };
  });
}

export function initialSuggestions(images: DraftImage[], input: DeviceUpload[]): Suggestion[] {
  return availableUploads(images, input).map(row => {
    const value = suggestEmotion(row.filename);
    return { ...row, value, selected: !!value };
  });
}

/** 확인창을 연 뒤에도 순서·공개 여부·인물·대표 그림은 최신 초안 기준. 바뀐 그림과 이미 채운 칸은 건드리지 않는다. */
export function applySuggestions(images: DraftImage[], input: Suggestion[]) {
  const approved = new Map(reviewSuggestions(images, input).filter(row => row.selected && !row.problem)
    .map(row => [row.id, row]));
  return images.map((image, index) => {
    const row = approved.get(image.id);
    return index > 0 && row && row.url === image.url && !image.emotion.trim()
      ? { ...image, emotion: row.value.trim() } : image;
  });
}
