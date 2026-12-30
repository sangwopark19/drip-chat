"use client";

import Link from "next/link";
import { Check, ChevronDown, X } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { useChoiceNavigation } from "@/components/layout/use-choice-navigation";
import { CHIP_BOX, Chip, ChipPill, ChipRow } from "@/components/ui/chip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { filterHref, parseSelectedTags, tagKey, toggleTagHref } from "@/lib/discover";
import { cn } from "@/lib/utils";

type Filters = { basePath: string; params: Record<string, string> };
type Option = { value: string; label: string };
const Selection = createContext<(Filters & ReturnType<typeof useChoiceNavigation>) | null>(null);

function useSelection() {
  const filters = useContext(Selection);
  if (!filters) throw new Error("탐색 필터는 FilterPanel 안에서 사용해야 합니다.");
  return filters;
}

/** 목록은 서버에서 그린다. 기간·정렬·장르·태그 링크는 다음 조회 주소를 공유한다. */
export function FilterPanel({ basePath, params, className, children }: Filters & { className?: string; children: ReactNode }) {
  const navigation = useChoiceNavigation();
  const { target } = navigation;
  const current = target ? Object.fromEntries(new URLSearchParams(target.slice(basePath.length))) : params;
  return (
    <Selection value={{ basePath, params: current, ...navigation }}>
      <div aria-busy={!!target} className={cn("relative", className)}>
        {target && (
          <span role="status" className="pointer-events-none absolute inset-x-0 -top-0.5 h-0.5 rounded-full bg-primary/60 motion-safe:animate-pulse">
            <span className="sr-only">작품을 불러오는 중</span>
          </span>
        )}
        {children}
      </div>
    </Selection>
  );
}

/** 여러 값 중 하나를 고르는 칩. 지금 값이 보이고 누르면 나머지가 열린다. 첫 값이 기본이라 주소에 남기지 않는다. */
export function FilterPick({ name, options, label, rel }: { name: string; options: Option[]; label: string; rel?: string }) {
  const { basePath, params, navigate } = useSelection();
  const current = options.find(option => option.value === params[name]) ?? options[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={CHIP_BOX} aria-label={`${label} ${current.label}`}>
        <ChipPill selected={current !== options[0]} className="pr-2.5">
          {current.label}<ChevronDown aria-hidden className="size-4" />
        </ChipPill>
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label={label} className="w-auto min-w-40">
        {options.map((option, i) => {
          const active = option === current;
          const href = filterHref(basePath, params, name, i === 0 ? null : option.value);
          return (
            <DropdownMenuItem key={option.value} asChild className="min-h-11 justify-between gap-6 px-3 aria-[current=true]:font-bold">
              <Link href={href} prefetch={false} rel={rel} scroll={false} onNavigate={navigate(href, active)} aria-current={active ? "true" : undefined}>
                {option.label}{active && <Check aria-hidden />}
              </Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 한 줄에 펼쳐 둔 고르기. 첫 값이 기본이다 */
export function FilterChips({ name, options, rel, label }: { name: string; options: Option[]; rel?: string; label: string }) {
  const { basePath, params, navigate } = useSelection();
  const current = params[name] ?? options[0].value;
  return (
    <ChipRow label={label}>
      {options.map((option, i) => {
        const active = current === option.value;
        const href = filterHref(basePath, params, name, i === 0 ? null : option.value);
        return (
          <Link key={option.value} href={href} prefetch={false} rel={rel} scroll={false} className={CHIP_BOX}
            onNavigate={navigate(href, active)} aria-current={active ? "true" : undefined}>
            <ChipPill selected={active}>{option.label}</ChipPill>
          </Link>
        );
      })}
    </ChipRow>
  );
}

/** 소재 하나 고르기. 고른 소재를 다시 누르면 풀린다 */
export function TopicLinks({ topics }: { topics: string[] }) {
  const { basePath, params, navigate } = useSelection();
  return topics.map(topic => {
    const active = params.tag === topic;
    const href = filterHref(basePath, params, "tag", active ? null : topic);
    return (
      <Link key={topic} href={href} prefetch={false} rel="nofollow" scroll={false} className={CHIP_BOX}
        onNavigate={navigate(href, false)} aria-current={active ? "true" : undefined}>
        <ChipPill selected={active}>#{topic}{active && <X aria-hidden className="-mr-1 size-3.5" />}</ChipPill>
      </Link>
    );
  });
}

function TagChip({ name }: { name: string }) {
  const { params, navigate } = useSelection();
  const selected = parseSelectedTags(params.selected);
  const active = selected.some(tag => tagKey(tag) === tagKey(name));
  const href = toggleTagHref(selected, name, params.sort);
  return (
    <Link href={href} rel="nofollow" prefetch={false} scroll={false} className={CHIP_BOX} onNavigate={navigate(href, false)} aria-current={active ? "true" : undefined}>
      <ChipPill selected={active}>#{name}{active && <X aria-hidden className="-mr-1 size-3.5" />}</ChipPill>
    </Link>
  );
}

/**
 * 태그 고르기. 한 줄에는 고른 태그와 앞쪽 태그만 두고, 나머지는 '모든 태그'를 눌렀을 때 펼친다.
 * 태그를 고르거나 풀어도 펼친 상태를 지켜 여러 개를 이어서 고를 수 있다.
 */
export function TagPicker({ groups, sort }: { groups: { title: string; names: string[] }[]; sort: Option[] }) {
  const { params, navigate } = useSelection();
  const [open, setOpen] = useState(false);
  const selected = parseSelectedTags(params.selected);
  const chosen = new Set(selected.map(tagKey));
  const names = groups.flatMap(group => group.names);
  return (
    <>
      <ChipRow label="태그">
        <Chip aria-pressed={undefined} aria-expanded={open} aria-controls="all-tags" onClick={() => setOpen(value => !value)} className="pr-2.5">
          모든 태그<ChevronDown aria-hidden className={cn("size-4 transition-transform", open && "rotate-180")} />
        </Chip>
        {selected.length > 0 && <FilterPick label="정렬" name="sort" options={sort} rel="nofollow" />}
        {selected.map(name => <TagChip key={name} name={name} />)}
        {selected.length > 1 && (
          <Link href="/tags" prefetch={false} scroll={false} className={CHIP_BOX} onNavigate={navigate("/tags", false)}>
            <ChipPill>모두 해제</ChipPill>
          </Link>
        )}
        {names.filter(name => !chosen.has(tagKey(name))).slice(0, 12).map(name => <TagChip key={name} name={name} />)}
      </ChipRow>
      <div id="all-tags" hidden={!open} className="flex flex-col gap-3 rounded-card border bg-card p-4">
        {groups.map(group => group.names.length > 0 && (
          <section key={group.title} aria-label={group.title}>
            <h2 className="text-body font-bold">{group.title}</h2>
            <div className="flex flex-wrap gap-x-2">{group.names.map(name => <TagChip key={name} name={name} />)}</div>
          </section>
        ))}
      </div>
    </>
  );
}
