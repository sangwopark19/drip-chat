import "server-only";
import { listCharacters } from "@/lib/queries/characters";
import type { CurrentUser } from "@/lib/session";

// 홈 편성 순서. 이름 변경·동명 작품의 영향을 받지 않도록 공개 작품 ID를 쓴다.
const opening = [
  "dab8d2e7-ce74-42bb-a83f-8f20672f5f6f",
  "3e2bd607-8457-4c0e-8f38-956fdfa2232b",
  "43024a5a-3936-47ce-8d21-99d677415b0e",
  "e73bf360-d7ee-4b09-b416-47e1a4e02d36",
  "097662c3-52f5-4b18-87b6-2cbb5458371d",
  "d0e8a40d-bcbd-41ac-9a02-9582346e4bbb",
  "7c4186e4-6c4d-489b-8d13-d20db9eea38a",
  "100c8de0-4767-420a-aba3-0c8bbc2ed728",
  "f9ed8f33-c4b4-45d5-9b8b-c5269006cded",
  "fbe0dbad-eb69-467f-a9a0-59edba3702f2",
  "e91f75f7-38fa-4d40-9386-2c909db05f1c",
];
export const homeSecondPage = new Set(["5573b4f7-7a07-479b-968e-b9e07cdf8fa1"]);

/** 기존 목록의 15편 제한과 무관하게 조회한다. 공개·심사·차단·성인·선호 조건은 홈과 같다. */
export async function homeLineup(viewer: CurrentUser | null, pairing: string) {
  const ids = [...opening, ...homeSecondPage];
  const items = await listCharacters({ viewer, preferPairing: pairing, ids, limit: ids.length });
  const byId = new Map(items.map(item => [item.id, item]));
  return ids.flatMap(id => byId.get(id) ?? []);
}
