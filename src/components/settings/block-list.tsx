"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Hash, Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { AvatarImg } from "@/components/common/avatar-img";
import { saveSetting, settingSaved } from "@/components/settings/save";
import { SettingsCard } from "@/components/settings/settings-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toggleContentBlock, toggleUserBlock } from "@/lib/actions/blocks";
import type { ActionResult } from "@/lib/actions/result";

export type BlockedUser = { id: string; name: string; image: string | null };
export type BlockedCharacter = { id: string; name: string; image: string | null; available: boolean };

const TAG_MAX = 30;

function normalizeTag(value: string) {
  return value.trim().replace(/^#+/, "").trim();
}

export function BlockList({ users, characters, tags }: { users: BlockedUser[]; characters: BlockedCharacter[]; tags: string[] }) {
  // 해제한 항목은 서버가 다시 그리기 전에 바로 숨긴다.
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState("");
  const [pending, startTransition] = useTransition();

  const visibleUsers = users.filter((u) => !removed.has(`user:${u.id}`));
  const visibleCharacters = characters.filter((c) => !removed.has(`character:${c.id}`));
  const visibleTags = tags.filter((t) => !removed.has(`tag:${t}`));

  function unblock(key: string, run: () => Promise<ActionResult<unknown>>, label: string) {
    setBusy(key);
    startTransition(async () => {
      const result = await saveSetting(run);
      setBusy(null);
      if (!result.ok) return void toast.error(result.error);
      setRemoved((s) => new Set(s).add(key));
      settingSaved(`${label} 차단을 해제했어요`);
    });
  }

  function addTag(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const tag = normalizeTag(tagInput);
    if (!tag) return;
    if (tag.length > TAG_MAX) return void toast.error(`태그는 ${TAG_MAX}자까지 입력할 수 있어요`);
    if (visibleTags.includes(tag)) return void toast.info("이미 차단한 태그예요");
    startTransition(async () => {
      // toggle이므로 목록에 없는 태그만 보낸다(=차단).
      const result = await saveSetting(() => toggleContentBlock({ kind: "tag", value: tag }));
      if (!result.ok) return void toast.error(result.error);
      setRemoved((s) => {
        const next = new Set(s);
        next.delete(`tag:${tag}`);
        return next;
      });
      setTagInput("");
      settingSaved(`#${tag} 태그가 붙은 캐릭터를 숨길게요`);
    });
  }

  return (
    <>
      <Group
        title="제작자"
        count={visibleUsers.length}
        empty="제작자 페이지 메뉴에서 차단할 수 있어요"
      >
        {visibleUsers.map((u) => (
          <Row
            key={u.id}
            href={`/creator/${u.id}`}
            media={<AvatarImg src={u.image} name={u.name} className="size-9" />}
            label={u.name}
            busy={busy === `user:${u.id}`}
            disabled={pending}
            onUnblock={() => unblock(`user:${u.id}`, () => toggleUserBlock(u.id), u.name)}
          />
        ))}
      </Group>

      <Group
        title="캐릭터"
        count={visibleCharacters.length}
        empty="캐릭터 상세 메뉴에서 차단할 수 있어요"
      >
        {visibleCharacters.map((c) => (
          <Row
            key={c.id}
            href={c.available ? `/character/${c.id}` : undefined}
            media={<AvatarImg src={c.image} name={c.name} className="size-9 rounded-lg" />}
            label={c.available ? c.name || "이름 없는 캐릭터" : "삭제된 캐릭터"}
            busy={busy === `character:${c.id}`}
            disabled={pending}
            onUnblock={() =>
              unblock(`character:${c.id}`, () => toggleContentBlock({ kind: "character", value: c.id }), c.name || "캐릭터")
            }
          />
        ))}
      </Group>

      <SettingsCard title={<Title label="태그" count={visibleTags.length} />}>
        <div className="flex flex-col gap-3">
          <form onSubmit={addTag} className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Hash className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                maxLength={TAG_MAX + 1}
                placeholder="숨기고 싶은 태그"
                aria-label="차단할 태그"
                className="h-11 rounded-xl pl-9 pr-3"
              />
            </div>
            <Button type="submit" variant="outline" size="lg" disabled={pending || !normalizeTag(tagInput)} className="px-4">
              <Plus /> 추가
            </Button>
          </form>
          {visibleTags.length === 0 ? (
            <p className="text-sub text-muted-foreground">추가한 태그가 붙은 캐릭터는 목록에서 빠져요.</p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {visibleTags.map((t) => (
                <li key={t}>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => unblock(`tag:${t}`, () => toggleContentBlock({ kind: "tag", value: t }), `#${t}`)}
                    className="flex h-11 items-center gap-1.5 rounded-full border bg-muted/40 pr-3 pl-4 text-sub font-medium hover:border-destructive/50 hover:text-destructive disabled:opacity-60"
                    aria-label={`#${t} 차단 해제`}
                  >
                    #{t}
                    {busy === `tag:${t}` ? <Loader2 className="size-3.5 animate-spin" /> : <X className="size-3.5" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SettingsCard>
    </>
  );
}

function Title({ label, count }: { label: string; count: number }) {
  return (
    <>
      {label} <span className="text-sub font-normal tabular-nums text-muted-foreground">{count}</span>
    </>
  );
}

/** 차단한 것이 없으면 카드 대신 한 줄(이름과 차단하는 곳)만 둔다 */
function Group({ title, count, empty, children }: { title: string; count: number; empty: string; children: ReactNode }) {
  if (count === 0) {
    return (
      <section className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-border/60 pb-3">
        <h2 className="text-body font-bold"><Title label={title} count={count} /></h2>
        <p className="text-sub text-muted-foreground">{empty}</p>
      </section>
    );
  }
  return (
    <SettingsCard title={<Title label={title} count={count} />}>
      <ul className="flex flex-col">{children}</ul>
    </SettingsCard>
  );
}

function Row({
  href,
  media,
  label,
  busy,
  disabled,
  onUnblock,
}: {
  href?: string;
  media: ReactNode;
  label: string;
  busy: boolean;
  disabled: boolean;
  onUnblock: () => void;
}) {
  const body = (
    <>
      {media}
      <span className="min-w-0 flex-1 truncate text-body font-medium">{label}</span>
    </>
  );
  return (
    <li className="flex items-center gap-3 border-b border-border/60 py-3 first:pt-0 last:border-b-0 last:pb-0">
      {href ? (
        <Link href={href} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg hover:underline">
          {body}
        </Link>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-3 text-muted-foreground">{body}</span>
      )}
      <Button type="button" size="lg" variant="outline" className="px-4" onClick={onUnblock} disabled={disabled}>
        {busy && <Loader2 className="animate-spin" />}
        차단 해제
      </Button>
    </li>
  );
}
