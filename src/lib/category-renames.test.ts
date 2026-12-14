import assert from "node:assert/strict";
import { it } from "node:test";
import { CATEGORIES } from "../../scripts/seed-data";
import { CATEGORY_RENAMES } from "./category-renames";
import { pairingFromTaxonomy } from "./pairing";

it("로맨스판타지는 독립된 카테고리이며 기존 주소와 관계 장르를 유지한다", () => {
  assert.equal(CATEGORIES.find((c) => c.id === "rofan")?.name, "로맨스판타지");
  for (const { id } of CATEGORIES) assert.equal(CATEGORY_RENAMES[id] ?? id, id);
  assert.equal(CATEGORY_RENAMES.sf, "fantasy");
  assert.equal(pairingFromTaxonomy("rofan", ["로판"]), "none");
  assert.equal(pairingFromTaxonomy("rofan", ["BL"]), "bl");
});
