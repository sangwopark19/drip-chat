import { FaceImg } from "@/components/common/face-img";
import type { CharacterImage } from "@/db/schema";
import { castFaceImage } from "@/lib/cast-assets";
import type { PublicCastMember } from "@/lib/cast-format";
import { cn } from "@/lib/utils";

/*
 * 캐릭터 소개 화면의 등장인물 (인물 카드가 있는 작품만). 얼굴·이름·한 줄 역할만 보여 준다.
 * 인물 설정·말투·관계와 호칭·키워드는 제작자 프롬프트라 받지도 그리지도 않는다.
 * 얼굴은 공개 에셋일 때만 보여 준다(비공개 에셋은 대화에서 해금된 방에서만 보인다).
 * 대화 화면과 같은 순서로 고른다(castFaceImage): 카드에 고른 얼굴 → 그 인물로 분류한 첫 공개 에셋 → 이름 첫 글자.
 */

export function CastSection({ cast, images, compact, className }: {
  cast: PublicCastMember[];
  /** 공개 에셋 */
  images: (Pick<CharacterImage, "id" | "url" | "castId"> & Pick<Partial<CharacterImage>, "face">)[];
  compact?: boolean;
  className?: string;
}) {
  if (!cast.length) return null;
  return (
    <section className={cn("flex flex-col gap-2.5", className)}>
      <h2 className="flex items-center gap-1.5 text-sm font-semibold">
        등장인물
        <span className="text-xs font-normal tabular-nums text-muted-foreground">{cast.length}</span>
      </h2>
      <ul className={compact ? "grid gap-2" : "grid gap-2 sm:grid-cols-2"}>
        {cast.map((m) => {
          // 대화 화면과 같은 그림·같은 얼굴 위치로 보여 준다.
          const face = castFaceImage(m, images);
          return (
          <li key={m.id} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border px-3 py-2.5">
            <FaceImg src={face?.url} face={face?.face} name={m.name} className="size-10" />
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium">{m.name}</span>
              {m.role.trim() && <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{m.role}</span>}
            </div>
          </li>
          );
        })}
      </ul>
    </section>
  );
}
