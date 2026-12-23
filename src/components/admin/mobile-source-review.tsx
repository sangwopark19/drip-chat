import "server-only";
import Image from "next/image";
import type { WorkSource } from "@/db/mobile-access";
import type { KeywordBook } from "@/db/schema";
import { coverId } from "@/lib/access/covers";
import { DetailsSection } from "@/components/character/details-section";

function Books({ books }: { books: KeywordBook[] }) {
  if (!books.length) return null;
  return (
    <details className="mt-3">
      <summary className="cursor-pointer font-medium">로어북 {books.length}개 · 비공개</summary>
      {books.map((book, index) => (
        <div key={book.id} className="mt-2 rounded-lg bg-muted p-3">
          <strong>{book.title || `로어북 ${index + 1}`}</strong>
          <p className="text-muted-foreground">{book.keywords.join(" · ")}</p>
          <p>{book.content}</p>
        </div>
      ))}
    </details>
  );
}

/** 승인에 쓰는 동결본만 출력한다. 원문 설정·지시를 실행하거나 일반 에셋 주소를 불러오지 않는다. */
export function MobileSourceReview({ source }: { source: WorkSource }) {
  const cast = source.cast ?? [];
  const actors = new Map(cast.map(m => [m.id, m.name]));
  const commands = source.chatSettings?.commands ?? [];
  return (
    <details data-track-mask className="whitespace-pre-wrap wrap-anywhere">
      <summary className="cursor-pointer font-medium">인물·장면·로어북과 제작 설정 검토</summary>
      <div className="mt-3 space-y-3">
        {source.nonCommercial && <strong>2차 창작 · 보너스만 사용</strong>}
        <p>{source.tagline}</p>
        {source.details?.info && <p>{source.details.info}</p>}
        <DetailsSection name={source.name} details={source.details ?? {}} creatorComment="" />
        {source.aiSummary && <div><strong>AI 요약 · 비공개</strong><p>{source.aiSummary}</p></div>}
        <div><strong>상세 설정 · 비공개</strong><p>{source.systemPrompt}</p></div>
        {cast.map(m => (
          <div key={m.id} className="rounded-lg bg-muted p-3">
            <strong>{m.name}{m.hideOnProfile && " · 소개에서 숨김"}{m.pinned && " · 항상 불러오기"}</strong>
            <p>{m.role}</p>
            <p>{[...(m.aliases ?? []), ...(m.keywords ?? [])].join(" · ")}</p>
            <p>{[m.profile, m.speech, m.relations].filter(Boolean).join("\n")}</p>
          </div>
        ))}
        {source.scenarios.map(scene => (
          <div key={scene.id} className="rounded-lg bg-muted p-3">
            <strong>{scene.title}</strong>
            <p>{[scene.date, scene.location, ...(scene.castIds ?? []).map(id => actors.get(id))].filter(Boolean).join(" · ")}</p>
            <p>{scene.situation}</p>
            <p>{scene.firstSpeakerId && <strong>{actors.get(scene.firstSpeakerId)} · </strong>}{scene.firstMessage}</p>
            {scene.playGuide && <p>플레이 가이드 · {scene.playGuide}</p>}
            {scene.replySuggestions?.map((t, i) => t && <p key={i}>추천 답변 · {t}</p>)}
            {scene.recommendedPersonas?.map((p, i) => <p key={i}>{p.name} · {p.description}</p>)}
          </div>
        ))}
        <Books books={source.keywordBooks ?? []} />
        {source.world && <div><strong>{source.world.name} · 연결한 세계관</strong><p>{source.world.prompt}</p>
          <Books books={source.world.keywordBooks ?? []} /></div>}
        {commands.map(command => (
          <div key={command.id} className="rounded-lg bg-muted p-3">
            <strong>/{command.name}</strong> · {command.description}
            <p>{command.instruction}</p>
            {command.template && <p>{command.template}</p>}
          </div>
        ))}
        <p className="text-muted-foreground">그림 {source.images.length}개 · 파일 검사를 마친 공개 그림만 앱에 표시할 수 있어요.</p>
        <div className="flex flex-wrap gap-3">
          {source.images.slice(1).map(image => coverId(image.url) && (
            <figure key={image.id}>
              <Image unoptimized width={112} height={140} className="h-auto rounded-lg" src={image.url} alt={image.emotion} />
              <figcaption>{[image.emotion, image.castId && actors.get(image.castId), image.hidden && "비공개"].filter(Boolean).join(" · ")}</figcaption>
            </figure>
          ))}
        </div>
      </div>
    </details>
  );
}
