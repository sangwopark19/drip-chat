import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import { directoryStore, walkFiles } from "@/lib/ai-image-backfill";
import { hasAiImageMetadata } from "@/lib/ai-image-metadata";
import { IMAGE_GENDERS, IMAGE_STYLES, imageStylePreview } from "@/lib/image-styles";

/*
 * 저장소에 넣어 둔 AI 이미지(시드·앱 화면 이미지·스타일 견본)에 'AI 생성' 메타데이터가 들어 있는지 본다.
 * pnpm art:generate·pnpm art:styles는 저장할 때 넣는다(scripts/art/mark.ts). 다른 방법으로 만든 그림을 넣었다면
 * scripts/ops/backfill-ai-image-metadata.ts --dir <폴더> --apply 로 넣는다. 실행: pnpm test (저장소 루트에서)
 */

/** 시드(public/seed/ 전부), 생성 기록(scripts/art/generated.json)에 있는 파일, 스타일 견본 */
async function aiImageFiles() {
  const files = new Set((await walkFiles(directoryStore("public/seed"), "")).map((key) => path.join("public/seed", key)));
  const log = JSON.parse(await readFile("scripts/art/generated.json", "utf8")) as Record<string, unknown>;
  for (const id of Object.keys(log)) files.add(path.join("public", id));
  for (const g of IMAGE_GENDERS) for (const s of IMAGE_STYLES) files.add(path.join("public", imageStylePreview(g.value, s.id)));
  return [...files].sort();
}

describe("저장소에 든 시드·견본 이미지", () => {
  test("모두 AI 생성 표시가 들어 있다", async () => {
    const files = await aiImageFiles();
    assert.ok(files.length >= 215, `이미지가 ${files.length}개뿐이에요`);
    const unmarked: string[] = [];
    for (const file of files) if (!hasAiImageMetadata(new Uint8Array(await readFile(file)))) unmarked.push(file);
    assert.deepEqual(unmarked, [], "표시가 없는 파일이 있어요. scripts/ops/backfill-ai-image-metadata.ts --dir <폴더> --apply 로 넣으세요");
  });
});
