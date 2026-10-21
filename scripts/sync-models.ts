import "./env";
import { closeDb } from "../src/db";
import { syncVeniceModels } from "../src/lib/ai/venice-catalog";
import { syncVenicePrices } from "../src/lib/ai/venice-pricing";

/**
 * Venice 모델 카탈로그로 ai_models를 갱신하고, 원가 계산용 단가(venice_prices)를 받아 둔다.
 *   pnpm models:sync                 기존 모델의 컨텍스트·출력 한도·추론 지원만 갱신
 *   pnpm models:sync --add-missing   로컬에 없는 모델을 비활성 상태로 추가
 */
async function main() {
  const addMissing = process.argv.includes("--add-missing");
  console.log(`[models:sync] Venice 모델 목록을 가져옵니다${addMissing ? " (새 모델 추가)" : ""}`);
  const result = await syncVeniceModels({ addMissing });
  console.log(`[models:sync] Venice 텍스트 모델 ${result.fetched}개`);
  console.log(`[models:sync] 갱신 ${result.updated}개, 추가 ${result.added}개`);
  if (result.missing.length) {
    console.log(`[models:sync] Venice에 없는 로컬 모델 ${result.missing.length}개: ${result.missing.join(", ")}`);
  }
  if (!addMissing) console.log("[models:sync] 새 모델까지 추가하려면 --add-missing 을 붙이세요 (비활성 상태로 추가됩니다)");
  const prices = await syncVenicePrices();
  console.log(`[models:sync] 단가 ${prices.synced}개 저장, 비어 있던 원가 기록 ${prices.filled}건 채움`);
  await closeDb();
}

main().catch(async (err) => {
  console.error(err);
  await closeDb();
  process.exit(1);
});
