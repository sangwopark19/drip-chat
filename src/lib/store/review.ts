import "server-only";
import { z } from "zod";
import type { Database } from "@/db";
import { createPostgresDb } from "@/db/postgres";
import { mobileEnvironment } from "@/db/schema";

const reviewMarker = "6d2ac19e-6ddb-47b8-b834-f9d653ded41d";
const accounts = () =>
  z
    .array(z.string().min(1))
    .max(20)
    .parse(JSON.parse(process.env.MOBILE_REVIEW_USER_IDS ?? "null"));
export function isReviewAccount(uid: string) {
  return accounts().includes(uid);
}
export function reviewEnabled() {
  return accounts().length > 0;
}
export function assertReviewMarker(marker: { realm: string; dbId: string } | undefined) {
  if (marker?.realm !== "review" || marker.dbId !== reviewMarker) throw Error("store_disabled");
}
export function reviewUrl(raw: string, main: string) {
  const url = new URL(raw);
  const primary = new URL(main);
  if (
    !["postgresql:", "postgres:"].includes(url.protocol) ||
    url.username === primary.username ||
    !/^postgres\.[a-z0-9]{20}$/.test(url.username) ||
    !url.password ||
    !/^aws-\d+-[a-z]+-[a-z]+-\d+\.pooler\.supabase\.com$/.test(url.hostname) ||
    url.port !== "6543" ||
    url.pathname !== "/postgres" ||
    url.search ||
    url.hash
  )
    throw Error("store_disabled");
  url.searchParams.set("sslmode", "verify-full");
  return url.toString();
}
let isolated: Database | undefined;
// 운영 DB로의 대체 연결은 허용하지 않는다. 합성 계정·연령 확인은 심사 전용 프로젝트 안에 별도로 만든다.
export async function reviewDb() {
  if (!reviewEnabled()) throw Error("store_disabled");
  const url = reviewUrl(process.env.MOBILE_REVIEW_DATABASE_URL ?? "", process.env.DATABASE_URL ?? "");
  isolated ??= createPostgresDb(url, { max: 2 }).db as unknown as Database;
  assertReviewMarker((await isolated.select().from(mobileEnvironment))[0]);
  return isolated;
}
