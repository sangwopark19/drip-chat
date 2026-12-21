import "server-only";
import { z } from "zod";
import type { Database } from "@/db";
import { pem as reviewCA } from "@/db/supabase-review-ca.json";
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
export function reviewConnection(raw: string, main: string) {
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
  // pg는 URL의 sslmode가 있으면 ssl 객체 전체를 덮어쓴다. 심사 풀에만 CA와 호스트 검증을 함께 지정한다.
  return {
    connectionString: url.toString(),
    ssl: { ca: reviewCA, rejectUnauthorized: true as const, servername: url.hostname },
  };
}
let isolated: Database | undefined;
// 운영 DB로의 대체 연결은 허용하지 않는다. 합성 계정·연령 확인은 심사 전용 프로젝트 안에 별도로 만든다.
export async function reviewDb() {
  if (!reviewEnabled()) throw Error("store_disabled");
  const connection = reviewConnection(process.env.MOBILE_REVIEW_DATABASE_URL ?? "", process.env.DATABASE_URL ?? "");
  isolated ??= createPostgresDb(connection, { max: 2 }).db as unknown as Database;
  assertReviewMarker((await isolated.select().from(mobileEnvironment))[0]);
  return isolated;
}
