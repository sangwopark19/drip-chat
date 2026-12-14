"use client";

import { useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ImagePlus, Loader2, Lock, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { IMAGE_ACCEPT, uploadImage } from "@/components/character-editor/upload";
import { EventBody } from "@/components/events/event-body";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveEventAction } from "@/lib/actions/admin-events";
import { SCENARIOS_MAX } from "@/lib/config";
import { previewEvent, type EventJson } from "@/lib/event-schema";
import { EVENT_AUDIENCES, EVENT_RULES, openChoices, type SiteEvent } from "@/lib/events";
import { cn } from "@/lib/utils";

/*
 * 관리자 이벤트 편집. 왼쪽은 양식, 오른쪽은 이벤트 페이지와 같은 모양의 미리 보기.
 * 시각은 한국 시각 초 단위로 받는다(23:59:59 같은 마감을 그대로 둔다).
 * 저장하면 서버가 등록 규칙(기획 44)과 받은 분이 있는 혜택 잠금을 다시 보고, 걸린 줄을 모두 돌려준다.
 */

type Reward = NonNullable<EventJson["reward"]>;
type Contest = NonNullable<EventJson["contest"]>;
type Action = EventJson["actions"][number];
type Division = Contest["divisions"][number];

/** ISO → datetime-local 값(한국 시각, 초까지) */
function toKst(iso: string | undefined) {
  if (!iso) return "";
  const t = new Date(new Date(iso).getTime() + 9 * 3_600_000);
  return t.toISOString().slice(0, 19);
}

/** datetime-local 값(한국 시각) → ISO. 초가 없으면 00초 */
function fromKst(local: string) {
  if (!local) return "";
  const full = local.length === 16 ? `${local}:00` : local;
  const d = new Date(`${full}+09:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

function blankReward(e: EventJson): Reward {
  return {
    id: e.slug ? `${e.slug}-reward` : "",
    label: "",
    amount: 1000,
    kind: "bonus",
    opensAt: e.startsAt,
    closesAt: e.endsAt,
    expiresAt: e.endsAt,
    cap: 100,
    question: "어떻게 참여하실 건가요?",
    choices: [{ value: "join", label: "참여할게요" }],
    notes: [],
    done: { message: "", action: { href: "/", label: "홈으로" } },
    notify: { title: "", body: "", href: e.slug ? `/events/${e.slug}` : "/events" },
  };
}

function blankContest(e: EventJson): Contest {
  return { tag: "", limitPerDivision: 2, featureFrom: e.startsAt, featureTitle: e.title, divisions: [{ value: "new", label: "신작", publishedFrom: e.startsAt, publishedUntil: e.endsAt, entryUntil: e.endsAt }] };
}

/** 저장 전 정리: 빈 줄을 빼고 빈 선택값을 지운다 */
function clean(e: EventJson): EventJson {
  const lines = (xs: string[]) => xs.map((x) => x.trim()).filter(Boolean);
  return {
    ...e,
    updates: e.updates?.filter((u) => u.text.trim()),
    blocks: e.blocks.map((b) => ({ ...b, lines: lines(b.lines) })),
    actions: e.actions.map((a) => ({ ...a, until: a.until || undefined })),
    reward: e.reward && {
      ...e.reward,
      notes: lines(e.reward.notes),
      done: { ...e.reward.done, hint: e.reward.done.hint?.trim() || undefined },
    },
    contest: e.contest && { ...e.contest, divisions: e.contest.divisions.map((d) => ({ ...d, publishedFrom: d.publishedFrom || undefined })) },
  };
}

export function EventEditor({ initial, create, claimed }: { initial: EventJson; create: boolean; claimed: number }) {
  const router = useRouter();
  const [draft, setDraft] = useState<EventJson>(initial);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const locked = claimed > 0;

  const patch = (p: Partial<EventJson>) => setDraft((d) => ({ ...d, ...p }));
  const patchReward = (p: Partial<Reward>) => setDraft((d) => (d.reward ? { ...d, reward: { ...d.reward, ...p } } : d));
  const patchContest = (p: Partial<Contest>) => setDraft((d) => (d.contest ? { ...d, contest: { ...d.contest, ...p } } : d));

  // 미리 보기는 덜 채운 칸이 있어도 그린다(빈 칸은 자리 글로).
  const preview = useMemo(() => previewEvent(clean(draft)), [draft]);
  const [previewAt, setPreviewAt] = useState(() => toKst(new Date().toISOString()));
  const [openedAt] = useState(() => new Date().toISOString());
  const previewNow = useMemo(() => new Date(fromKst(previewAt) || openedAt), [previewAt, openedAt]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const src = await uploadImage(file);
      const size = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new window.Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => reject(new Error("그림 크기를 읽지 못했어요"));
        img.src = src;
      });
      patch({ image: { ...draft.image, src, ...size } });
      if (Math.abs(size.width / size.height - EVENT_RULES.imageRatio) > 0.01 || size.width < EVENT_RULES.imageMinWidth) {
        toast.warning(`그림이 ${size.width} × ${size.height}예요. 16:9, 가로 ${EVENT_RULES.imageMinWidth} 이상이어야 저장돼요.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "그림을 올리지 못했어요");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function onSave() {
    startTransition(async () => {
      const result = await saveEventAction(clean(draft), { create, note });
      if (!result.ok) {
        setErrors(result.error.split("\n"));
        toast.error("저장하지 못했어요. 걸린 곳을 확인해 주세요.");
        return;
      }
      setErrors([]);
      toast.success(create ? "이벤트를 만들었어요" : "고친 내용을 저장했어요. 바로 반영돼요.");
      router.push(`/admin/events/${result.data.slug}`);
    });
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px] xl:items-start">
      <div className="flex min-w-0 flex-col gap-5">
        {draft.unpublished && <p className="text-sm font-medium">공개 보류 중인 이벤트예요. 저장해도 이용자에게 보이지 않아요.</p>}
        <Section title="기본">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="주소" hint={create ? "영문 소문자, 숫자, 하이픈. 만든 뒤에는 바꿀 수 없어요" : "바꿀 수 없어요"}>
              <div className="flex items-center gap-1 text-sm whitespace-nowrap text-muted-foreground">
                /events/
                <Input value={draft.slug} disabled={!create} onChange={(e) => patch({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} placeholder="christmas" className="font-mono" />
              </div>
            </Field>
            <Field label="대상">
              <select value={draft.audience} onChange={(e) => patch({ audience: e.target.value as EventJson["audience"] })} className="h-9 rounded-md border border-input bg-transparent px-3 text-sm">
                {EVENT_AUDIENCES.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="제목">
            <Input value={draft.title} onChange={(e) => patch({ title: e.target.value })} maxLength={60} />
          </Field>
          <Field label="한 줄 소개" hint="목록 카드와 이벤트 페이지 제목 아래, 공유 미리보기에 나가요">
            <Textarea value={draft.summary} onChange={(e) => patch({ summary: e.target.value })} maxLength={200} rows={2} />
          </Field>
          <Field label="기간 표시" hint="제목 아래 보이는 글. 예: 12월 31일(목)까지 · 발표 1월 10일(일)">
            <Input value={draft.periodLabel} onChange={(e) => patch({ periodLabel: e.target.value })} maxLength={80} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <TimeField label="목록에 보이는 때" value={draft.listedFrom} onChange={(v) => patch({ listedFrom: v })} />
            <TimeField label="시작" value={draft.startsAt} onChange={(v) => patch({ startsAt: v })} />
            <TimeField label="끝" value={draft.endsAt} onChange={(v) => patch({ endsAt: v })} />
          </div>
        </Section>

        <Section title="그림" description={`16:9, 가로 ${EVENT_RULES.imageMinWidth} 이상(권장 1600 × 900). 저장할 수 있는 크기는 300KB까지예요.`}>
          <div className="flex flex-wrap items-start gap-4">
            {draft.image.src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={draft.image.src} alt="" className="aspect-video w-48 rounded-lg border object-cover" />
            ) : (
              <div className="flex aspect-video w-48 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">그림 없음</div>
            )}
            <div className="flex flex-col gap-2">
              <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} hidden onChange={(e) => onFile(e.target.files?.[0])} />
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />} 그림 올리기
              </Button>
              {draft.image.src && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {draft.image.width} × {draft.image.height}
                </span>
              )}
            </div>
          </div>
          <Field label="그림 설명" hint="화면 낭독기가 읽어요. 그림에 적힌 글을 그대로 써 주세요">
            <Input value={draft.image.alt} onChange={(e) => patch({ image: { ...draft.image, alt: e.target.value } })} maxLength={120} />
          </Field>
        </Section>

        <Section title="때가 되면 띄우는 안내" description="시각이 지나면 제목 아래에 띄워요. 지난 것 가운데 가장 늦은 하나만 보여요.">
          <ListEditor
            items={draft.updates ?? []}
            onChange={(updates) => patch({ updates })}
            add={() => ({ from: draft.endsAt, text: "" })}
            addLabel="안내 더하기"
            render={(u, set) => (
              <div className="grid gap-2 sm:grid-cols-[220px_minmax(0,1fr)]">
                <TimeField label="이때부터" value={u.from} onChange={(v) => set({ ...u, from: v })} />
                <Field label="안내">
                  <Input value={u.text} onChange={(e) => set({ ...u, text: e.target.value })} maxLength={200} />
                </Field>
              </div>
            )}
          />
        </Section>

        <Section title="안내 묶음" description="이벤트 페이지 본문이에요. 줄마다 한 줄씩 써요.">
          <ListEditor
            items={draft.blocks}
            onChange={(blocks) => patch({ blocks })}
            add={() => ({ heading: "", lines: [""] })}
            addLabel="묶음 더하기"
            render={(b, set) => (
              <div className="flex flex-col gap-2">
                <Field label="묶음 제목">
                  <Input value={b.heading} onChange={(e) => set({ ...b, heading: e.target.value })} maxLength={60} />
                </Field>
                <Field label="줄">
                  <Textarea value={b.lines.join("\n")} onChange={(e) => set({ ...b, lines: e.target.value.split("\n") })} rows={Math.max(3, b.lines.length + 1)} />
                </Field>
              </div>
            )}
          />
        </Section>

        <Section title="버튼" description="본문 아래 버튼. 이벤트가 끝나면 모두 숨겨요. 4개까지.">
          <ListEditor
            items={draft.actions}
            onChange={(actions) => patch({ actions })}
            add={(): Action => ({ href: "/", label: "" })}
            addLabel="버튼 더하기"
            max={4}
            render={(a, set) => (
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="버튼 글">
                  <Input value={a.label} onChange={(e) => set({ ...a, label: e.target.value })} maxLength={40} />
                </Field>
                <Field label="주소" hint="/로 시작하는 경로나 https:// 주소">
                  <Input value={a.href} onChange={(e) => set({ ...a, href: e.target.value })} />
                </Field>
                <TimeField label="이때 숨기기(비우면 끝날 때)" value={a.until ?? ""} onChange={(v) => set({ ...a, until: v || undefined })} optional />
                <label className="flex items-center gap-2 self-end pb-2 text-sm">
                  <input type="checkbox" checked={Boolean(a.primary)} onChange={(e) => set({ ...a, primary: e.target.checked })} /> 강조 버튼
                </label>
              </div>
            )}
          />
        </Section>

        <Section
          title="계정당 한 번 받는 혜택"
          description={`한 계정 ${EVENT_RULES.rewardMaxAmount.toLocaleString()}크라운, 혜택 합계 ${EVENT_RULES.rewardMaxTotal.toLocaleString()}크라운까지. 유료 크라운은 줄 수 없어요.`}
          toggle={
            locked ? null : (
              <Button type="button" variant="outline" size="sm" onClick={() => patch({ reward: draft.reward ? undefined : blankReward(draft) })}>
                {draft.reward ? "혜택 빼기" : "혜택 넣기"}
              </Button>
            )
          }
        >
          {draft.reward && (
            <RewardFields
              reward={draft.reward}
              patch={patchReward}
              locked={locked}
              claimed={claimed}
            />
          )}
        </Section>

        <Section
          title="해시태그 공모전"
          description="태그를 단 캐릭터를 관리 화면 '응모작'에 모으고, 처음 공개한 때로 부문을 나눠요."
          toggle={
            <Button type="button" variant="outline" size="sm" onClick={() => patch({ contest: draft.contest ? undefined : blankContest(draft) })}>
              {draft.contest ? "공모전 빼기" : "공모전 넣기"}
            </Button>
          }
        >
          {draft.contest && (
            <>
              <Field label="태그" hint="# 없이, 띄어쓰기 없이">
                <Input value={draft.contest.tag} onChange={(e) => patchContest({ tag: e.target.value.replace(/[#＃\s]/g, "") })} maxLength={20} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="제작자당 부문별 작품 수">
                  <Input type="number" min={1} value={draft.contest.limitPerDivision} onChange={(e) => patchContest({ limitPerDivision: Number(e.target.value) })} />
                </Field>
                <TimeField label="홈 기획전 시작" value={draft.contest.featureFrom} onChange={(featureFrom) => patchContest({ featureFrom })} />
                <Field label="홈 기획전 제목">
                  <Input value={draft.contest.featureTitle} maxLength={60} onChange={(e) => patchContest({ featureTitle: e.target.value })} />
                </Field>
              </div>
              <ListEditor
                items={draft.contest.divisions}
                onChange={(divisions) => patchContest({ divisions })}
                add={(): Division => ({ value: "", label: "", publishedUntil: draft.endsAt, entryUntil: draft.endsAt })}
                addLabel="부문 더하기"
                max={6}
                render={(v, set) => (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Field label="부문 이름">
                      <Input value={v.label} onChange={(e) => set({ ...v, label: e.target.value })} maxLength={40} />
                    </Field>
                    <Field label="부문 값" hint="영문 소문자, 숫자, 하이픈">
                      <Input value={v.value} onChange={(e) => set({ ...v, value: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} className="font-mono" />
                    </Field>
                    <TimeField label="이때부터 공개한 캐릭터(비우면 처음부터)" value={v.publishedFrom ?? ""} onChange={(x) => set({ ...v, publishedFrom: x || undefined })} optional />
                    <TimeField label="이때까지 공개한 캐릭터" value={v.publishedUntil} onChange={(x) => set({ ...v, publishedUntil: x })} />
                    <Field label="최소 시작 상황 수" hint="조건이 없으면 비워 두세요">
                      <Input type="number" min={0} max={SCENARIOS_MAX} value={v.minScenarios ?? ""} onChange={(e) => set({ ...v, minScenarios: e.target.value ? Number(e.target.value) : undefined })} />
                    </Field>
                    <Field label="신작 부스트 일수" hint="부스트가 없으면 비워 두세요">
                      <Input type="number" min={0} value={v.boostDays ?? ""} onChange={(e) => set({ ...v, boostDays: e.target.value ? Number(e.target.value) : undefined })} />
                    </Field>
                    <TimeField label="응모 마감" value={v.entryUntil} onChange={(x) => set({ ...v, entryUntil: x })} />
                    <label className="flex items-center gap-2 self-end pb-2 text-sm">
                      <input type="checkbox" checked={Boolean(v.exclusiveOnly)} onChange={(e) => set({ ...v, exclusiveOnly: e.target.checked || undefined })} /> 아른 온리만
                    </label>
                  </div>
                )}
              />
            </>
          )}
        </Section>

        <Section title="저장">
          <Field label="고친 이유(선택)" hint="판 기록에 남아요">
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="예: 발표일 안내 줄 고침" />
          </Field>
          {errors.length > 0 && (
            <ul role="alert" className="flex flex-col gap-1 rounded-xl border border-rose-400/40 bg-rose-400/[0.06] px-4 py-3 text-sm text-rose-300">
              {errors.map((e) => (
                <li key={e}>· {e.replace(/^[a-z0-9-]+: /, "")}</li>
              ))}
            </ul>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => router.back()} disabled={pending}>
              취소
            </Button>
            <Button type="button" onClick={onSave} disabled={pending || uploading}>
              {pending && <Loader2 className="animate-spin" />}
              {create ? "만들기" : "저장하고 바로 반영"}
            </Button>
          </div>
        </Section>
      </div>

      <aside className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-[calc(var(--header-height)+1rem)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">미리 보기</p>
          <label className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            이 시각으로 보기
            <Input type="datetime-local" step={1} value={previewAt} onChange={(e) => setPreviewAt(e.target.value)} className="h-8 w-[200px] text-xs" />
          </label>
        </div>
        <div className="flex max-h-[calc(100vh-10rem)] flex-col gap-4 overflow-y-auto rounded-3xl border border-border/70 bg-background p-4 [&>*]:shrink-0">
          <EventBody event={preview} now={previewNow} reward={preview.reward && previewNow <= preview.reward.expiresAt && <RewardPreview reward={preview.reward} now={previewNow} />} />
        </div>
      </aside>
    </div>
  );
}

function RewardFields({ reward, patch, locked, claimed }: { reward: Reward; patch: (p: Partial<Reward>) => void; locked: boolean; claimed: number }) {
  return (
    <div className="flex flex-col gap-3">
      {locked && (
        <p className="flex items-center gap-1.5 rounded-xl bg-amber-400/[0.08] px-3 py-2 text-xs text-amber-300">
          <Lock className="size-3.5" /> {claimed.toLocaleString()}명이 받아서 혜택 이름, 크라운 양과 종류, 유효기간, 고를 항목은 바꿀 수 없어요. 문구와 기간, 인원은 고칠 수 있어요.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="혜택 이름" hint="크라운 내역에 그대로 보여요. 괄호는 쓰지 않아요">
          <Input value={reward.label} disabled={locked} onChange={(e) => patch({ label: e.target.value })} maxLength={40} />
        </Field>
        <Field label="혜택 id" hint="영문 소문자, 숫자, 하이픈. 첫 지급 후에는 바꿀 수 없어요">
          <Input value={reward.id} disabled={locked} onChange={(e) => patch({ id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} className="font-mono" />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="한 계정 크라운">
          <Input type="number" value={reward.amount} disabled={locked} onChange={(e) => patch({ amount: Number(e.target.value) })} />
        </Field>
        <Field label="종류">
          <select value={reward.kind} disabled={locked} onChange={(e) => patch({ kind: e.target.value as Reward["kind"] })} className="h-9 rounded-md border border-input bg-transparent px-3 text-sm disabled:opacity-50">
            <option value="bonus">보너스</option>
            <option value="dev">개발용(제작에만)</option>
          </select>
        </Field>
        <Field label="인원 상한" hint={`합계 ${(reward.amount * reward.cap).toLocaleString()}크라운`}>
          <Input type="number" value={reward.cap} onChange={(e) => patch({ cap: Number(e.target.value) })} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <TimeField label="받기 시작" value={reward.opensAt} onChange={(v) => patch({ opensAt: v })} />
        <TimeField label="받기 마감" value={reward.closesAt} onChange={(v) => patch({ closesAt: v })} />
        <TimeField label="크라운 유효기간" value={reward.expiresAt} onChange={(v) => patch({ expiresAt: v })} disabled={locked} />
      </div>
      <Field label="질문">
        <Input value={reward.question} onChange={(e) => patch({ question: e.target.value })} maxLength={80} />
      </Field>
      {locked ? (
        <ul className="text-sm">
          {reward.choices.map((c) => <li key={c.value}>{c.label} ({c.value}){c.until && " · " + toKst(c.until).replace("T", " ") + " 마감"}</li>)}
        </ul>
      ) : (
        <ListEditor
          items={reward.choices}
          onChange={(choices) => patch({ choices })}
          add={(): Reward["choices"][number] => ({ value: "", label: "" })}
          addLabel="고를 항목 더하기"
          max={8}
          render={(c, set) => (
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="항목 이름">
                <Input value={c.label} maxLength={40} onChange={(e) => set({ ...c, label: e.target.value })} />
              </Field>
              <Field label="항목 값" hint="영문 소문자, 숫자, 하이픈">
                <Input value={c.value} maxLength={40} onChange={(e) => set({ ...c, value: e.target.value })} />
              </Field>
              <TimeField label="항목 마감(비우면 받기 마감까지)" value={c.until ?? ""} onChange={(until) => set({ ...c, until: until || undefined })} optional />
            </div>
          )}
        />
      )}
      <Field label="받기 카드 설명 줄">
        <Textarea value={reward.notes.join("\n")} onChange={(e) => patch({ notes: e.target.value.split("\n") })} rows={Math.max(2, reward.notes.length + 1)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="받은 뒤 문구">
          <Textarea value={reward.done.message} onChange={(e) => patch({ done: { ...reward.done, message: e.target.value } })} rows={2} />
        </Field>
        <Field label="받은 뒤 작은 안내(선택)">
          <Textarea value={reward.done.hint ?? ""} onChange={(e) => patch({ done: { ...reward.done, hint: e.target.value } })} rows={2} />
        </Field>
        <Field label="받은 뒤 버튼 글">
          <Input value={reward.done.action.label} onChange={(e) => patch({ done: { ...reward.done, action: { ...reward.done.action, label: e.target.value } } })} />
        </Field>
        <Field label="받은 뒤 버튼 주소">
          <Input value={reward.done.action.href} onChange={(e) => patch({ done: { ...reward.done, action: { ...reward.done.action, href: e.target.value } } })} />
        </Field>
        <Field label="알림을 누르면 열릴 주소">
          <Input value={reward.notify.href} onChange={(e) => patch({ notify: { ...reward.notify, href: e.target.value } })} />
        </Field>
        <Field label="알림 제목">
          <Input value={reward.notify.title} onChange={(e) => patch({ notify: { ...reward.notify, title: e.target.value } })} maxLength={60} />
        </Field>
        <Field label="알림 본문">
          <Input value={reward.notify.body} onChange={(e) => patch({ notify: { ...reward.notify, body: e.target.value } })} maxLength={200} />
        </Field>
      </div>
    </div>
  );
}

/** 미리 보기의 받기 카드: 고르기 전 모습만 */
function RewardPreview({ reward, now }: { reward: NonNullable<SiteEvent["reward"]>; now: Date }) {
  const choices = openChoices(reward, now);
  return (
    <section className="flex flex-col gap-3 rounded-3xl border border-primary/30 bg-primary/[0.05] px-5 py-5">
      <p className="text-[15px] font-semibold">
        {reward.label} {reward.amount.toLocaleString()}크라운
      </p>
      {now < reward.opensAt ? <p>아직 신청을 받지 않아요.</p> : now > reward.closesAt || !choices.length ? <p>신청이 마감됐어요.</p> : <>
      <p className="text-sm">{reward.question}</p>
      <div className="flex flex-wrap gap-2">
        {choices.map((c, i) => (
          <span key={i} className="rounded-xl border px-3 py-1.5 text-sm">
            {c.label}
          </span>
        ))}
      </div>
      </>}
      <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
        {reward.notes.map((n, i) => (
          <li key={i}>· {n}</li>
        ))}
      </ul>
    </section>
  );
}

function Section({ title, description, toggle, children }: { title: string; description?: string; toggle?: ReactNode; children?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
        </div>
        {toggle}
      </div>
      {children}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label className="text-xs">{label}</Label>
      {children}
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </div>
  );
}

function TimeField({ label, value, onChange, optional, disabled }: { label: string; value: string; onChange: (iso: string) => void; optional?: boolean; disabled?: boolean }) {
  return (
    <Field label={label} hint={optional ? undefined : "한국 시각"}>
      <Input type="datetime-local" step={1} value={toKst(value)} disabled={disabled} onChange={(e) => onChange(fromKst(e.target.value))} className="tabular-nums" />
    </Field>
  );
}

function ListEditor<T>({
  items,
  onChange,
  add,
  addLabel,
  render,
  max = 20,
}: {
  items: T[];
  onChange: (items: T[]) => void;
  add: () => T;
  addLabel: string;
  render: (item: T, set: (next: T) => void) => ReactNode;
  max?: number;
}) {
  const move = (i: number, by: number) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + by, 0, x);
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-3">
      {items.map((item, i) => (
        <div key={i} className="flex gap-2 rounded-xl border border-border/60 p-3">
          <div className="min-w-0 flex-1">{render(item, (next) => onChange(items.map((x, j) => (j === i ? next : x))))}</div>
          <div className="flex shrink-0 flex-col gap-1">
            <IconButton label="위로" disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp />
            </IconButton>
            <IconButton label="아래로" disabled={i === items.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown />
            </IconButton>
            <IconButton label="지우기" onClick={() => onChange(items.filter((_, j) => j !== i))}>
              <Trash2 />
            </IconButton>
          </div>
        </div>
      ))}
      {items.length < max && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onChange([...items, add()])}>
          <Plus /> {addLabel}
        </Button>
      )}
    </div>
  );
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Button type="button" variant="ghost" size="icon" className={cn("size-7 [&_svg]:size-3.5")} aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </Button>
  );
}
