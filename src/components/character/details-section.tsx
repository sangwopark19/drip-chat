"use client";

import { useState } from "react";
import type { CharacterDetails } from "@/db/schema";
import { publicText } from "@/lib/character-intro";

/*
 * 캐릭터 상세 정보 (프로필). 2026-10-30 투킷식 상세 정보(키·몸무게·칩 4종)를 보여 주고,
 * 아직 다시 저장하지 않은 캐릭터의 이전 항목(성별·나이·외모·성격·말투 등 한 줄 글)도 그대로 보여 준다.
 * 캐릭터 정보(info)는 2026-12부터 소개와 이어 「작품 소개」(character-intro.tsx)에 보이고,
 * 날짜·장소는 시작 설정마다 정하는 값이라 첫 장면(first-scene.tsx)에 보인다.
 */

type Row = { key: string; label: string; text?: string; chips?: string[] };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const chips = (value: unknown) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);

/** 칩 목록이 있으면 쉼표로 잇고, 없으면 이전 형식의 한 줄 글로 */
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

/** 바로 보여 줄 만큼 짧은 줄인지. 외모·성격처럼 긴 글은 접어 둔다 */
const short = (row: Row) => Boolean(row.chips) || (row.text!.length <= 40 && !row.text!.includes("\n"));

function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-sm">
      {rows.map((row) => (
        <div key={row.key} className="contents">
          <dt className="text-subtle">{row.label}</dt>
          <dd className="min-w-0 whitespace-pre-wrap break-words">{row.chips ? row.chips.join(", ") : row.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** 짧은 정보는 바로 보이고, 긴 글과 제작자 코멘트는 눌러서 펼친다 */
export function DetailsSection({ name, details, creatorComment: comment }: { name: string; details: CharacterDetails; creatorComment: string }) {
  const [open, setOpen] = useState(false);
  const rows = filledRows(detailRows(details), name);
  const creatorComment = comment ? publicText(comment, name) : "";
  const long = rows.filter((row) => !short(row));
  if (!rows.length && !creatorComment) return null;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      {rows.length > long.length && <Rows rows={rows.filter(short)} />}
      {(long.length > 0 || creatorComment) && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          className="inline-flex min-h-11 items-center text-sub font-bold text-primary underline-offset-4 hover:underline">
          상세 정보 {open ? "접기" : "더 보기"}
        </button>
      )}
      {open && (
        <div className="flex w-full flex-col gap-4">
          {long.length > 0 && <Rows rows={long} />}
          {creatorComment && (
            <div className="text-sm">
              <p className="mb-1 text-label font-semibold text-subtle">제작자 코멘트</p>
              <p className="whitespace-pre-wrap">{creatorComment}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
