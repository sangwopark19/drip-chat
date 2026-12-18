import { publicText } from "@/lib/character-intro";
import { cn } from "@/lib/utils";

/** 한 줄 소개를 비워 둔 작품은 공개 소개의 첫 문단을 쓴다. 대표 대사를 두 번 보이지 않는다. */
export function WorkLead({
  name, tagline, description = "", quote, className,
}: {
  name: string;
  tagline: string;
  description?: string;
  quote: string | null;
  className?: string;
}) {
  const paragraph = description.trim().split(/\n\s*\n/, 1)[0];
  const lead = publicText(tagline.trim() || paragraph, name).trim();
  const repeated = quote && lead.replace(/^["“‘「『]|["”’」』]$/g, "") === quote;
  return (
    <>
      <p className={cn("min-w-0 self-start text-[15px] leading-[1.55] break-normal text-pretty lg:mt-4 lg:text-[17px] lg:leading-[1.7]", className)}>
        {!repeated && lead && <span className="line-clamp-5 lg:line-clamp-3">{lead}</span>}
      </p>
      {quote && (
        <blockquote className={cn("col-span-full mt-5 text-balance font-serif text-[18px] font-semibold leading-[1.58] tracking-tight text-primary lg:text-[19px]", className)}>
          “{quote}”
        </blockquote>
      )}
    </>
  );
}
