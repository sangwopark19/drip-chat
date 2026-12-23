import type { ReactNode } from "react";
import Image from "next/image";
import type { FortuneCharacter } from "@/lib/fortune/characters";

export function Speaker({ character }: { character: FortuneCharacter }) {
  return (
    <span className="flex items-center gap-2 text-sm font-bold text-primary">
      <Image src={character.image} alt="" width={60} height={90} className="size-[30px] rounded-full border border-primary object-cover object-[50%_18%]" />
      {character.name}
    </span>
  );
}

/** 캐릭터가 건네는 말 */
export function Speech({ character, children }: { character: FortuneCharacter; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl rounded-tl-sm border border-border bg-card p-4">
      <Speaker character={character} />
      <p className="whitespace-pre-line break-keep text-[15px] leading-relaxed">{children}</p>
    </div>
  );
}
