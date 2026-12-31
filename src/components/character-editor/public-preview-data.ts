import { storedCast, storedDetails, storedScenarios } from "@/app/(main)/character/stored-draft";
import { introContent, publicAssetText, storedIntroduction } from "@/lib/intro-design";
import { openingLine } from "@/lib/home-quote";
import { openingReplies, publicScene, publicScenario } from "@/lib/opening-scene";
import { pairingFromTaxonomy } from "@/lib/pairing";
import { publicGallery, publicRoles } from "@/lib/public-character";
import { normalizeTag, pruneDraft, type CharacterDraft } from "@/lib/validation/character";

export type PreviewMeta = { creatorName: string; chatCount: number; isOfficial: boolean; publishedAt: Date | null };

/** 저장 검사 없이도 읽을 수 있도록 빈칸을 남긴다. 초안 자체나 AI 설정을 표시용 데이터에 펼치지 않는다. */
export function publicPreviewData(draft: CharacterDraft, user: string, meta?: PreviewMeta) {
  const d = pruneDraft(draft);
  const name = d.name.trim() || "미입력";
  const names = { char: name, user: user || "당신" };
  const { description, introDesign } = storedIntroduction(d);
  const tagline = publicAssetText(d.tagline, d.images).trim().replace(/\s+/g, " ");
  const { galleryImages, visibleImages, coverUrl } = publicGallery(d);
  const actors = storedCast(d.cast, d.images).map((m) => ({ ...m, name: m.name.trim(), role: m.role.trim() }));
  // 빈 추가 설정도 작성 중에는 현재 번호 그대로 미리볼 수 있다.
  const scenarios = storedScenarios(draft.scenarios, d.details).map(s => publicScenario(s, d.images));
  const tags = [...new Set(d.tags.map(normalizeTag).filter(Boolean))];
  const firstMessage = scenarios[0]?.firstMessage;
  const scenes = scenarios.map((s, i) => {
    const scenario = {
      ...s,
      title: s.title.trim() || "미입력", date: s.date.trim(), location: s.location.trim(),
      situation: s.situation.trim() || "미입력",
      firstMessage: s.firstMessage.trim() || "미입력", playGuide: s.playGuide.trim(),
    };
    return {
      id: s.id || String(i), title: scenario.title, recommendedPersonas: s.recommendedPersonas,
      scene: publicScene(scenario, names, actors, d.images),
      replies: openingReplies(s, names, d.images, Infinity),
    };
  });
  return {
    card: {
      name, description: description || "미입력", tagline, imageUrl: coverUrl,
      isExclusive: d.isExclusive, isAdult: d.isAdult, tags,
      pairing: pairingFromTaxonomy(d.categoryId, tags),
      creatorName: meta?.creatorName ?? user, chatCount: meta?.chatCount ?? 0,
      isOfficial: meta?.isOfficial ?? false, publishedAt: meta?.publishedAt ?? null,
    },
    intro: introContent(introDesign, d.images),
    quote: openingLine({ name, description, firstMessage }),
    galleryImages, visibleImages, scenes,
    cast: publicRoles(actors, name, visibleImages),
    details: storedDetails(d.details),
  };
}

/** 숨긴 인물·중복·잠금 이미지는 후보에서도 제외한다. 기존 대표는 별도 썸네일을 해제하는 선택지다. */
export function coverChoices(draft: CharacterDraft) {
  const { visibleImages, galleryImages } = publicGallery(draft);
  // 별도로 업로드한 썸네일은 모바일에서도 선택 상태를 바로 확인할 수 있게 맨 앞에 둔다.
  const options = draft.coverImage && !draft.images.some(i => i.url === draft.coverImage) ? galleryImages : visibleImages;
  const seen = new Set(draft.images.filter(i => i.hidden).map(i => i.url));
  return options.filter(i => {
    if (!i.url || seen.has(i.url)) return false;
    seen.add(i.url);
    return true;
  });
}
