import { writeFileSync } from "node:fs";
import { castlessCases } from "../src/lib/ai/__fixtures__/castless-cases";

/*
 * 인물 카드가 없는 작품의 프롬프트 스냅샷(src/lib/ai/__fixtures__/castless-prompts.json)을 다시 만든다.
 *   pnpm exec tsx --conditions=react-server scripts/castless-snapshot.ts
 * 기존 작품의 프롬프트를 일부러 바꿀 때만 실행한다(바꾸면 그 작품들의 프롬프트 캐시를 새로 쓴다).
 */
const file = new URL("../src/lib/ai/__fixtures__/castless-prompts.json", import.meta.url);
writeFileSync(file, `${JSON.stringify(castlessCases(), null, 2)}\n`);
console.log(`스냅샷 ${Object.keys(castlessCases()).length}건을 썼어요: ${file.pathname}`);
