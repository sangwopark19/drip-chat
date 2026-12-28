import type { ComponentType, ReactNode } from "react";
import { ChevronRight, Download, Gamepad2, MessagesSquare } from "lucide-react";
import { CREATION_LABELS, type CreationType } from "@/lib/creation";
import { cn } from "@/lib/utils";

export type CreationChoiceProps = { type: CreationType; className: string; children: ReactNode };

const choices = [
  {
    type: "character", icon: MessagesSquare,
    description: <>성격과 말투를 정하고<br className="hidden sm:block" /> 첫 대화를 시작해요.</>,
    surface: "border-primary/25 bg-[#fcebf2] hover:border-primary/60 dark:bg-primary/10",
    tone: "text-primary",
  },
  {
    type: "game", icon: Gamepad2,
    description: <>세계관과 능력치, 아이템으로<br className="hidden sm:block" /> 모험을 설계해요.</>,
    surface: "border-violet-400/45 bg-[#f2edfc] hover:border-violet-500 dark:bg-violet-400/10",
    tone: "text-[#663393] dark:text-violet-300",
  },
] as const;

const row = "group flex min-w-0 items-center gap-4 rounded-2xl border bg-card p-5 transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring sm:gap-6 sm:px-7 sm:py-6";
const arrow = "ml-auto size-5 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-1";

/** 웹은 링크, 앱은 검증된 제작 세션 안에서 동작하는 버튼을 주입한다. */
export function CreationChoices(props: { guide: ReactNode } & (
  { choice: ComponentType<CreationChoiceProps> } | { onChoose: (type: CreationType) => void; disabled: boolean }
)) {
  function renderChoice(options: CreationChoiceProps) {
    if ("choice" in props) return <props.choice key={options.type} {...options} />;
    return <button key={options.type} type="button" disabled={props.disabled} onClick={() => props.onChoose(options.type)}
      className={cn(options.className, "text-left disabled:opacity-50")}>{options.children}</button>;
  }
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:mb-8">
        <h1 className="font-serif text-[1.55rem] font-bold tracking-tight sm:text-[2.125rem]">무엇을 만들까요?</h1>
        {props.guide}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
        {choices.map(({ type, icon: Icon, description, surface, tone }) => (
          renderChoice({ type, className: cn(
            "group relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-2xl border p-5 transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:block sm:p-7", surface,
          ), children: <>
            <Icon aria-hidden strokeWidth={1.55} className={cn("row-span-2 size-9 sm:mb-4 sm:size-14", tone)} />
            <h2 className="text-lg font-bold tracking-tight sm:mb-2 sm:text-2xl">{CREATION_LABELS[type]}</h2>
            <p className="col-start-2 text-sm leading-relaxed text-foreground/80 sm:text-base">{description}</p>
            <ChevronRight aria-hidden className={cn(arrow, "col-start-3 row-span-2 row-start-1 sm:absolute sm:top-7 sm:right-6 sm:size-6", tone)} />
            </> })
        ))}
        {renderChoice({ type: "transfer", className: cn(row, "sm:col-span-2"), children: <>
          <Download aria-hidden strokeWidth={1.65} className="size-9 shrink-0 text-teal-700 sm:size-11 dark:text-teal-300" />
          <div>
            <h2 className="text-lg font-bold tracking-tight sm:text-xl">{CREATION_LABELS.transfer}</h2>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground sm:text-[15px]">설정 원문이나 캐릭터 카드를 초안으로 옮겨요.</p>
          </div>
          <ChevronRight aria-hidden className={cn(arrow, "text-muted-foreground")} />
        </> })}
      </div>
    </>
  );
}
