import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { imageModels } from "@/db/schema";
import { listImageModels } from "@/lib/images";
import { getAdultContentLevel, setSetting } from "@/lib/settings";
import { resolveSceneImage, resolveSceneImageModel } from "./scene-image";

/*
 * 성인 콘텐츠 수위에 따른 장면 이미지 모델과 이미지 모델 목록: 메모리 PGlite에 실제 마이그레이션을 적용해 확인한다.
 * 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.VENICE_API_KEY;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  // 관리자가 성인 전용 모델을 기본 모델로 지정한 경우 (관리자 이미지 모델 화면이 막지 않는다)
  await db.insert(imageModels).values([
    { id: "adult-default", name: "성인 기본", allowsAdult: true, isDefault: true, sortOrder: 0 },
    { id: "safe", name: "일반", sortOrder: 1 },
    { id: "adult-scene", name: "성인 장면", allowsAdult: true, sortOrder: 2 },
  ]);
});
after(() => closeDb());

const adultCharacter = { isAdult: true, nonCommercial: false, description: "", systemPrompt: "", details: { age: "29" } };
const ids = (models: { id: string }[]) => models.map((m) => m.id);
const scene = ({ model, explicit }: Awaited<ReturnType<typeof resolveSceneImage>>) => ({ model: model?.id ?? null, explicit });

describe("성인 콘텐츠 수위와 이미지 모델", () => {
  test("일반 수위면 기본 모델이 성인 전용이어도 장면 이미지를 켜진 일반 모델로 그린다", async () => {
    await setSetting("adultContentLevel", "standard");
    assert.equal((await resolveSceneImageModel(true))?.id, "safe");
    assert.equal((await resolveSceneImageModel(false))?.id, "safe");
  });

  test("성인 전용 기본 모델은 노골적 수위의 성인 대화에서만 쓴다", async () => {
    await setSetting("adultContentLevel", "explicit");
    assert.equal((await resolveSceneImageModel(true))?.id, "adult-default");
    assert.equal((await resolveSceneImageModel(false))?.id, "safe");
  });

  test("성인 장면 모델(노출 장면)은 노골적 수위에서만 쓴다", async () => {
    await setSetting("chatAdultImageModel", "adult-scene");
    await setSetting("adultContentLevel", "explicit");
    assert.deepEqual(scene(await resolveSceneImage(adultCharacter, true)), { model: "adult-scene", explicit: true });
    await setSetting("adultContentLevel", "standard");
    assert.deepEqual(scene(await resolveSceneImage(adultCharacter, true)), { model: "safe", explicit: false });
  });

  test("성인 전용 모델은 노골적 수위의 성인 사용자 목록에만 보인다", async () => {
    await setSetting("adultContentLevel", "explicit");
    assert.deepEqual(ids(await listImageModels({ allowAdult: true })), ["adult-default", "safe", "adult-scene"]);
    assert.deepEqual(ids(await listImageModels({ allowAdult: false })), ["safe"]);
    await setSetting("adultContentLevel", "standard");
    assert.deepEqual(ids(await listImageModels({ allowAdult: true })), ["safe"]);
  });

  test("트랜잭션으로 저장한 수위는 같은 트랜잭션의 기록이 실패하면 함께 되돌려진다", async () => {
    await setSetting("adultContentLevel", "explicit");
    await assert.rejects(
      db.transaction(async (tx) => {
        await setSetting("adultContentLevel", "standard", tx);
        throw new Error("관리자 기록 실패");
      }),
    );
    assert.equal(await getAdultContentLevel(), "explicit");
  });
});
