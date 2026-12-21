import type { Database } from "@/db";
import { createPostgresDb } from "@/db/postgres";
import { reviewSeedPlan, seedReviewFixtures } from "./review-fixtures";

async function run() {
  if (process.argv.length !== 3 || process.argv[2] !== "--apply") throw Error("usage");
  const plan = reviewSeedPlan(process.env);
  delete process.env.MOBILE_REVIEW_CREDENTIALS;
  delete process.env.MOBILE_REVIEW_DATABASE_URL;
  const { db, pool } = createPostgresDb(plan.connection, { max: 1 });
  try {
    const summary = await seedReviewFixtures(db as unknown as Database, plan);
    console.log("심사 전용 합성 계정 준비 완료", summary);
  } finally {
    await pool.end();
  }
}
run().catch(() => {
  // DB·Zod·JSON 오류에는 연결 문자열이나 입력값이 들어갈 수 있다.
  console.error("심사 계정을 생성하지 못했습니다. --apply, 전용 연결과 표식, 입력 형식, 빈 초기 상태를 확인하세요.");
  process.exitCode = 1;
});
