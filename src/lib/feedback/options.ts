export const DISCORD_INVITE = "https://discord.gg/GPhRYUJEtP";

export const FEEDBACK_CATEGORIES = {
  idea: "기능 제안",
  bug: "오류 제보",
  creation: "제작 도구",
  other: "기타 의견",
} as const;

export type FeedbackCategory = keyof typeof FEEDBACK_CATEGORIES;
export type FeedbackStatus = "waiting" | "answered";
export type FeedbackMode = "new" | "followup" | "answer";

export const MAX_FILES = 4;
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_BODY = 4000;
export const MAX_TITLE = 100;

export const FEEDBACK_FILE_TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
  pdf: "application/pdf", txt: "text/plain", log: "text/plain", md: "text/plain",
  csv: "text/csv", json: "application/json",
};
export const FILE_ACCEPT = Object.keys(FEEDBACK_FILE_TYPES).map((ext) => `.${ext}`).join(",");

export function feedbackFileType(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return name.includes(".") && Object.hasOwn(FEEDBACK_FILE_TYPES, ext) ? FEEDBACK_FILE_TYPES[ext] : null;
}

export function selectionError(files: ReadonlyArray<{ name: string; size: number }>) {
  if (files.length > MAX_FILES) return `파일은 한 번에 ${MAX_FILES}개까지 첨부할 수 있어요.`;
  for (const file of files) {
    if (!feedbackFileType(file.name)) return `‘${file.name}’은 지원하지 않는 파일 형식이에요.`;
    if (!file.size) return `‘${file.name}’은 비어 있어요.`;
  }
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_FILE_BYTES) return "첨부파일의 합계가 4MB를 넘어요. 파일을 줄이거나 나눠 보내 주세요.";
  return null;
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
