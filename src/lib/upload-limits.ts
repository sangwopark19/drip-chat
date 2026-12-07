import { FEEDBACK_DAILY_BYTES, UPLOAD_DAILY_BYTES, UPLOAD_DAILY_BYTES_CREATOR } from "@/lib/config";

/*
 * 하루 업로드 한도 (DB 없이 테스트하는 규칙). 실제 카운터·돌려주기는 lib/upload-quota.ts.
 * - 일반 계정 50MB, 제작자 계정 200MB. 하루는 한국 시간 자정에 바뀐다(카운터 키에 KST 날짜를 넣는다).
 * - 피드백 첨부는 따로 센다(feedback-kb). 업로드 한도를 먹지 않는다.
 * - 카운터는 KB 단위다(바이트로 세면 거절된 시도까지 쌓여 정수 범위를 넘을 수 있다).
 */

export type UploadAccountKind = "creator" | "member";

/** 제작자로 볼 신호. 등급(공개 캐릭터 1개 이상)·파운딩·클로즈베타 선정·운영자 중 하나면 제작자다 */
export type UploadAccountSignals = {
  role: string;
  creatorGrade: string;
  foundingStatus?: string;
  betaCreator?: boolean;
};

export function uploadAccountKind(s: UploadAccountSignals): UploadAccountKind {
  if (s.role === "admin") return "creator";
  if (s.creatorGrade && s.creatorGrade !== "none") return "creator";
  if (s.foundingStatus === "active" || s.foundingStatus === "resting") return "creator";
  if (s.betaCreator) return "creator";
  return "member";
}

/** 하루 업로드 한도 (KB) */
export function uploadDailyLimitKb(kind: UploadAccountKind) {
  return Math.floor((kind === "creator" ? UPLOAD_DAILY_BYTES_CREATOR : UPLOAD_DAILY_BYTES) / 1024);
}

export const FEEDBACK_DAILY_KB = Math.floor(FEEDBACK_DAILY_BYTES / 1024);

/** 파일 크기(바이트) → 카운터에 더할 KB */
export const toKb = (bytes: number) => Math.ceil(bytes / 1024);

export const uploadQuotaKey = (userId: string, day: string) => `upload-kb:${userId}:${day}`;
export const feedbackQuotaKey = (userId: string, day: string) => `feedback-kb:${userId}:${day}`;
/**
 * 오늘 올린 파일의 영수증(rate_limits 행): count = KB, reset_at = 올린 날 한국 시간 자정.
 * 같은 날 그 파일을 지우면 이 행을 한 번만 지우고 그만큼 한도를 돌려준다. 저장소 키에 계정 ID가 들어 있다(u/<계정>/…).
 */
export const uploadReceiptKey = (storageKey: string) => `upload-file:${storageKey}`;

/** 다음 한국 시간 자정 (그날 업로드 영수증이 끝나는 시각) */
export function nextKstMidnight(now = new Date()) {
  const KST = 9 * 3_600_000;
  const day = Math.floor((now.getTime() + KST) / 86_400_000);
  return new Date((day + 1) * 86_400_000 - KST);
}

/** KB → 화면에 보여 줄 크기 (1MB 이상은 소수 한 자리 MB) */
export function formatKb(kb: number) {
  const value = Math.max(0, Math.floor(kb));
  if (value < 1024) return `${value}KB`;
  const mb = Math.floor((value / 1024) * 10) / 10;
  return `${Number.isInteger(mb) ? mb.toFixed(0) : mb.toFixed(1)}MB`;
}

/** 하루 한도에 걸렸을 때 문구: 남은 용량과 자정에 다시 채워진다는 안내 */
export function uploadQuotaMessage(remainingKb: number) {
  if (remainingKb < 1) return "오늘 올릴 수 있는 용량을 다 썼어요. 밤 12시에 다시 채워져요.";
  return `오늘 남은 업로드 용량은 ${formatKb(remainingKb)}라 이 이미지를 올릴 수 없어요. 밤 12시에 다시 채워져요.`;
}

/** 소유자 업로드 폴더(u/<계정>/)에 바로 있는 파일 키인지 */
export function isOwnUploadKey(key: string, userId: string) {
  const prefix = `u/${userId}/`;
  return key.startsWith(prefix) && key.length > prefix.length && !key.slice(prefix.length).includes("/");
}
