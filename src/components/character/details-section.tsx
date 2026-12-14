"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { CharacterDetails } from "@/db/schema";
import { publicText } from "@/lib/character-intro";
import { cn } from "@/lib/utils";

/*
 * 캐릭터 상세 정보 (프로필). 2026-10-30 투킷식 상세 정보(키·몸무게·칩 4종)를 보여 주고,
 * 아직 다시 저장하지 않은 캐릭터의 이전 항목(성별·나이·외모·성격·말투 등 한 줄 글)도 그대로 보여 준다.
 * 캐릭터 정보(info)는 2026-12부터 소개와 이어 「작품 소개」(character-intro.tsx)에 보이고,
 * 날짜·장소는 시작 설정마다 정하는 값이라 시작 상황 미리보기(start-chat-panel.tsx)에 보인다.
 */

type Row = { key: string; label: string; text?: string; chips?: string[] };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const chips = (value: unknown) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);

/** 칩 목록이 있으면 칩으로, 없으면 이전 형식의 한 줄 글로 */
function chipRow(key: string, label: string, list: unknown, legacy: unknown): Row | null {
  const values = chips(list);
  if (values.length) return { key, label, chips: values };
  const line = text(legacy);
  return line ? { key, label, text: line } : null;
}

function detailRows(d: CharacterDetails): Row[] {
  const textRow = (key: keyof CharacterDetails, label: string): Row | null => {
    const value = text(d[key]);
    return value ? { key, label, text: value } : null;
  };
  return [
    // 이전 형식 (다시 저장하면 상세 프롬프트로 옮겨진다)
    textRow("gender", "성별"),
    textRow("age", "나이"),
    textRow("height", "키"),
    textRow("weight", "몸무게"),
    chipRow("jobs", "직업", d.jobs, d.job),
    textRow("appearance", "외모"),
    textRow("personality", "성격"),
    textRow("speechStyle", "말투"),
    chipRow("interestTags", "관심사", d.interestTags, d.interests),
    chipRow("likeTags", "좋아하는 것", d.likeTags, d.likes),
    chipRow("dislikeTags", "싫어하는 것", d.dislikeTags, d.dislikes),
  ].filter((row): row is Row => Boolean(row));
}

/** 공개 화면이라 이름 자리({{user}}·{{char}})는 '당신'·캐릭터 이름으로 채운다 (lib/character-intro.ts) */
function filledRows(rows: Row[], name: string): Row[] {
  const fill = (value: string) => publicText(value, name);
  return rows.map((row) => ({ ...row, ...(row.text ? { text: fill(row.text) } : {}), ...(row.chips ? { chips: row.chips.map(fill) } : {}) }));
}

export function DetailsSection({ name, details, creatorComment: comment }: { name: string; details: CharacterDetails; creatorComment: string }) {
  const [open, setOpen] = useState(false);
  const rows = filledRows(detailRows(details), name);
  const creatorComment = comment ? publicText(comment, name) : "";
  if (!rows.length && !creatorComment) return null;
  return (
    <div className="flex flex-col">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 items-center justify-center gap-1 rounded-xl border border-border text-sm text-muted-foreground hover:bg-accent"
        aria-expanded={open}
      >
        상세 정보 {open ? "접기" : "더 보기"} <ChevronDown className={cn("size-4 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="mt-3 flex flex-col gap-4 rounded-xl bg-muted/40 p-4">
          {rows.length > 0 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              {rows.map((row) => (
                <div key={row.key} className="contents">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  {row.chips ? (
                    <dd className="flex min-w-0 flex-wrap gap-1.5">
                      {row.chips.map((chip) => (
                        <span key={chip} className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-foreground/90">
                          {chip}
                        </span>
                      ))}
                    </dd>
                  ) : (
                    <dd className="min-w-0 whitespace-pre-wrap break-words">{row.text}</dd>
                  )}
                </div>
              ))}
            </dl>
          )}
          {creatorComment && (
            <div className="text-sm">
              <p className="mb-1 text-xs font-semibold text-muted-foreground">제작자 코멘트</p>
              <p className="whitespace-pre-wrap">{creatorComment}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
