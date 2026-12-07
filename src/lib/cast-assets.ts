import type { CastMember, CharacterImage } from "@/db/schema";

/*
 * 캐릭터 에셋의 인물 분류 (서버·클라이언트 공용, 순수 함수).
 *
 * 인물 카드가 있는 작품은 에셋마다 누구의 이미지인지 정할 수 있다(CharacterImage.castId).
 *   - 인물 카드 ID: 그 인물의 이미지. 대화에서 그 인물이 말할 때 카드에 고른 얼굴이 없으면 이 이미지를 얼굴로 쓴다.
 *   - MAIN_CAST_ID: 캐릭터 본인의 이미지.
 *   - 없음: 미분류. 지금처럼 캐릭터 본인의 감정 이미지 후보다(인물 카드를 쓰지 않는 작품은 모두 여기다).
 * 인물에 분류한 이미지는 캐릭터 본인의 감정 이미지·프롬프트 감정 목록·장면 이미지 참조에서 뺀다
 * (본인 대사 옆에 다른 인물 얼굴이 뜨지 않게). 대표 이미지(0번)는 작품의 얼굴이라 늘 캐릭터 본인으로 본다.
 */

/** 캐릭터 본인으로 분류한 이미지의 castId. 인물 카드 ID(nanoid)와 겹치지 않게 @로 시작한다 */
export const MAIN_CAST_ID = "@main";
/** 에셋 탭 거르기 값: 모든 에셋 · 미분류 (인물 카드 ID와 겹치지 않게 @로 시작한다) */
export const ALL_ASSETS = "@all";
export const UNCLASSIFIED = "@none";

type Classified = Pick<CharacterImage, "castId">;

/** 인물 카드에 분류한 이미지인지 (본인·미분류가 아닌) */
export function isCastImage(image: Classified) {
  return Boolean(image.castId) && image.castId !== MAIN_CAST_ID;
}

/**
 * 캐릭터 본인의 이미지 후보: 인물에 분류한 이미지를 뺀 목록. 대표 이미지(0번)는 분류와 관계없이 남긴다.
 * 분류한 이미지가 없으면 같은 배열을 그대로 돌려준다 (인물 카드를 쓰지 않는 작품은 이전과 같다).
 */
export function ownImages<T extends Classified>(images: T[]): T[] {
  if (!images.some(isCastImage)) return images;
  return images.filter((image, index) => index === 0 || !isCastImage(image));
}

/** 에셋 주인: MAIN_CAST_ID(캐릭터 본인) · 인물 카드 ID · UNCLASSIFIED. 명단에 없는 인물을 가리키면 미분류로 본다 */
export function imageOwner(image: Classified, index: number, castIds: ReadonlySet<string>): string {
  if (index === 0 || image.castId === MAIN_CAST_ID) return MAIN_CAST_ID;
  if (image.castId && castIds.has(image.castId)) return image.castId;
  return UNCLASSIFIED;
}

/**
 * 화자 얼굴: 카드에 고른 얼굴 → 그 인물로 분류한 첫 이미지 → 없음.
 * images는 이 화면에 보여 줄 수 있는 이미지만 넘긴다 (잠긴 비공개 에셋은 빠져 있어 얼굴로도 쓰지 않는다).
 */
export function castFaceImage<T extends Pick<CharacterImage, "id" | "castId">>(
  member: Pick<CastMember, "id" | "imageId">,
  images: readonly T[],
): T | undefined {
  return (member.imageId ? images.find((i) => i.id === member.imageId) : undefined) ?? images.find((i) => i.castId === member.id);
}

/** 지워진 인물을 가리키는 분류는 뺀다 (본인 분류는 남긴다). 바뀐 것이 없으면 같은 배열 */
export function pruneImageCast<T extends Classified>(images: T[], castIds: ReadonlySet<string>): T[] {
  if (!images.some((i) => i.castId && i.castId !== MAIN_CAST_ID && !castIds.has(i.castId))) return images;
  return images.map((image) => {
    if (!image.castId || image.castId === MAIN_CAST_ID || castIds.has(image.castId)) return image;
    const rest = { ...image };
    delete rest.castId;
    return rest;
  });
}

/* ───────── 제작 화면 에셋 탭: 인물별 거르기·검색·일괄 지정 ───────── */

/** 거르기: ALL_ASSETS · MAIN_CAST_ID · UNCLASSIFIED · 인물 카드 ID */
export type AssetOwnerFilter = string;

type AssetLike = Pick<CharacterImage, "id" | "emotion" | "code" | "castId">;

/** 인물별 거르기와 검색(감정 라벨·이미지 코드·인물 이름, 대소문자·띄어쓰기 무시)을 함께 적용한 에셋. 원래 순서와 번호를 지킨다 */
export function filterAssets<T extends AssetLike>(
  images: readonly T[],
  options: { owner: AssetOwnerFilter; query: string; cast: readonly Pick<CastMember, "id" | "name">[]; mainName: string },
): { image: T; index: number }[] {
  const castIds = new Set(options.cast.map((m) => m.id));
  const names = new Map(options.cast.map((m) => [m.id, m.name]));
  const needle = searchKey(options.query);
  return images.flatMap((image, index) => {
    const owner = imageOwner(image, index, castIds);
    if (options.owner !== ALL_ASSETS && owner !== options.owner) return [];
    if (needle) {
      const ownerName = owner === MAIN_CAST_ID ? options.mainName : (names.get(owner) ?? "");
      const haystack = [image.emotion, image.code ?? "", ownerName].map(searchKey);
      if (!haystack.some((h) => h.includes(needle))) return [];
    }
    return [{ image, index }];
  });
}

function searchKey(value: string) {
  return value.normalize("NFC").toLowerCase().replace(/\s+/g, "");
}

/** 거르기 칩마다 에셋 수 (전체·본인·인물마다·미분류) */
export function ownerCounts(images: readonly Classified[], cast: readonly Pick<CastMember, "id">[]): Record<string, number> {
  const castIds = new Set(cast.map((m) => m.id));
  const counts: Record<string, number> = { [ALL_ASSETS]: images.length, [MAIN_CAST_ID]: 0, [UNCLASSIFIED]: 0 };
  for (const m of cast) counts[m.id] = 0;
  images.forEach((image, index) => {
    const owner = imageOwner(image, index, castIds);
    counts[owner] = (counts[owner] ?? 0) + 1;
  });
  return counts;
}

/**
 * 고른 에셋을 한 사람에게 지정한다. castId: 인물 카드 ID · MAIN_CAST_ID · undefined(미분류로 되돌리기).
 * 대표 이미지(0번)는 늘 캐릭터 본인이라 건너뛰고 알려 준다.
 */
export function assignSelected<T extends Classified & { id: string }>(
  images: readonly T[],
  selected: ReadonlySet<string>,
  castId: string | undefined,
) {
  let changed = 0;
  let skippedCover = false;
  const next = images.map((image, index) => {
    if (!selected.has(image.id)) return image;
    if (index === 0) {
      skippedCover = true;
      return image;
    }
    if ((image.castId || undefined) === castId) return image;
    changed++;
    if (castId) return { ...image, castId };
    const rest = { ...image };
    delete rest.castId;
    return rest;
  });
  return { images: next, changed, skippedCover };
}

/** 인물 카드 「얼굴 이미지」 고르기 순서: 그 인물로 분류한 이미지 → 미분류 → 나머지 (각자 원래 순서) */
export function imagesForMember<T extends Classified>(images: readonly T[], memberId: string): T[] {
  const rank = (image: T, index: number) => (index > 0 && image.castId === memberId ? 0 : index > 0 && !image.castId ? 1 : 2);
  return images
    .map((image, index) => ({ image, index, rank: rank(image, index) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((e) => e.image);
}

/**
 * 인물 카드 「얼굴 이미지」 고르기에서 이미지마다 붙이는 주인 이름표. 누구의 이미지인지 보여 주어 다른 인물의 얼굴을 잘못 고르지 않게 한다.
 * 대표 이미지(0번)는 「대표」, 이 인물로 분류한 이미지는 「이 인물」, 다른 인물·캐릭터 본인으로 분류한 이미지는 그 이름, 미분류는 없음.
 * 이름 없는 인물 카드를 가리키면 「인물 N」(명단 번호)으로 쓴다.
 */
export function faceOwnerLabel(
  image: Classified,
  index: number,
  memberId: string,
  cast: readonly Pick<CastMember, "id" | "name">[],
  mainName: string,
): string | undefined {
  if (index === 0) return "대표";
  if (!image.castId) return undefined;
  if (image.castId === memberId) return "이 인물";
  if (image.castId === MAIN_CAST_ID) return mainName.trim() || "캐릭터 본인";
  const at = cast.findIndex((m) => m.id === image.castId);
  if (at < 0) return undefined;
  return cast[at].name.trim() || `인물 ${at + 1}`;
}
