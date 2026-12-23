"use client";

import { useMemo, useRef, useState } from "react";
import { lazy, Suspense } from "react";
import { ArrowDown, ArrowUp, ChevronDown, FileInput, Info, Lock, Plus, UserRound } from "lucide-react";
import { toast } from "sonner";
import { FaceImg } from "@/components/common/face-img";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { castCardChars, cleanCastName } from "@/lib/cast-format";
import { removeCastBlocks, type CastCandidate } from "@/lib/cast-import";
import {
  CAST_ALIAS_MAX,
  CAST_ALIASES_MAX,
  CAST_CARD_MAX_CHARS,
  CAST_KEYWORD_MAX,
  CAST_KEYWORDS_MAX,
  CAST_MAX,
  CAST_ROLE_MAX,
  CAST_TURN_MAX_CARDS,
  CAST_TURN_MAX_CHARS,
  CHARACTER_NAME_MAX,
  CHARACTER_PROMPT_MAX,
} from "@/lib/config";
import { castFaceImage, faceOwnerLabel, imagesForMember } from "@/lib/cast-assets";
import { cn } from "@/lib/utils";
import { castOverlapNotes, castProblems, isEmptyCastMember, type CastNote, type CastProblemField } from "@/lib/validation/cast";
import { emptyCastMember, newDraftId, type DraftCastMember } from "@/lib/validation/character";
import { ChipInput } from "./chip-input";
import { ConfirmDialog } from "./confirm-dialog";
import { FaceFocusRow } from "./face-focus-dialog";
import { BoxedTextarea, boxedInputClass, CharCount, Field, InfoBox, InputBox } from "./field";
import { hasProblem, type TabProps } from "./types";

/*
 * 3. 등장인물 (인물 카드). 여러 인물이 나오는 작품의 인물별 설정을 상세 프롬프트(1만 자)와 따로 적는다.
 * 답변마다 이름·별명·한 줄 역할(명단)은 늘 전달하고, 긴 설정은 지금 장면에 있거나 방금 언급된 인물 것만 불러온다(lib/ai/cast.ts).
 * 추가 요금이 없고 로어북 적용 개수에도 세지 않는다.
 */

const CastImportDialog = lazy(() => import("./cast-import-dialog").then(module => ({ default: module.CastImportDialog })));

/** 별명에 쓸 수 없는 글자를 입력할 때 뺀다 (쉼표는 칩 구분자라 ChipInput이 먼저 나눈다) */
const cleanAlias = (raw: string) => cleanCastName(raw).trim().slice(0, CAST_ALIAS_MAX);

const FIELD_OF: Record<CastProblemField, "castName" | "castAliases" | "castKeywords" | "castRole" | "castCard"> = {
  name: "castName",
  aliases: "castAliases",
  keywords: "castKeywords",
  role: "castRole",
  profile: "castCard",
};

export function CastTab({ draft, update, problems }: TabProps) {
  const cast = draft.cast;
  const full = cast.length >= CAST_MAX;
  const [collapsed, setCollapsed] = useState(() => new Set(cast.length > 3 ? cast.map((m) => m.id) : []));
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  // 지워진 에셋을 가리키는 얼굴 이미지는 고르지 않은 것으로 본다 (저장 검사와 같다).
  const imageIds = useMemo(() => new Set(draft.images.map((img) => img.id)), [draft.images]);
  // 입력하는 대로 바로 알린다 (저장 검사와 같은 함수).
  const live = useMemo(() => castProblems(cast, draft.name, imageIds), [cast, draft.name, imageIds]);
  // 이름이 다른 이름 안에 들어 있으면(윤·윤서) 저장은 막지 않고 대화에서 찾는 순서만 알린다.
  const notes = useMemo(() => castOverlapNotes(cast, draft.name, imageIds), [cast, draft.name, imageIds]);
  const notesOf = (index: number, field: CastNote["field"]) => [
    ...new Set(notes.filter((n) => n.index === index && n.field === field).map((n) => n.message)),
  ];
  const messagesOf = (index: number, field: CastProblemField) => [
    ...new Set(live.filter((p) => p.index === index && p.field === field).map((p) => p.message)),
  ];
  const invalidAt = (index: number, field: CastProblemField) =>
    live.some((p) => p.index === index && p.field === field) || hasProblem(problems, FIELD_OF[field], index);

  function patch(id: string, change: Partial<DraftCastMember>) {
    update((d) => ({ cast: d.cast.map((m) => (m.id === id ? { ...m, ...change } : m)) }));
  }

  function add() {
    if (full) return;
    update((d) => (d.cast.length >= CAST_MAX ? {} : { cast: [...d.cast, emptyCastMember()] }));
    requestAnimationFrame(() => listRef.current?.lastElementChild?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }

  function remove(id: string) {
    update((d) => ({ cast: d.cast.filter((m) => m.id !== id) }));
    toast.success("인물 카드를 삭제했어요.");
  }

  function move(id: string, step: -1 | 1) {
    update((d) => {
      const from = d.cast.findIndex((m) => m.id === id);
      const to = from + step;
      if (from < 0 || to < 0 || to >= d.cast.length) return {};
      const list = [...d.cast];
      [list[from], list[to]] = [list[to], list[from]];
      return { cast: list };
    });
  }

  function toggle(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /** 가져오기 창에서 제작자가 고른 후보를 카드로 더한다. ranges가 있으면(제작자가 켰을 때만) 그 블록을 상세 프롬프트에서 지운다 */
  function importCandidates(candidates: CastCandidate[], ranges: { start: number; end: number }[], sourcePrompt: string) {
    const added = candidates.map((c) => ({ ...c, id: newDraftId() }));
    update((d) => {
      // 손대지 않은 카드는 자리를 차지하지 않게 치운다.
      const ids = new Set(d.images.map((img) => img.id));
      const kept = d.cast.filter((m) => !isEmptyCastMember(m, ids));
      if (kept.length + added.length > CAST_MAX) return {};
      const next: Partial<typeof d> = { cast: [...kept, ...added] };
      // 창을 연 뒤 프롬프트가 바뀌었으면 범위가 맞지 않으므로 지우지 않는다.
      if (ranges.length && d.systemPrompt === sourcePrompt) next.systemPrompt = removeCastBlocks(d.systemPrompt, ranges);
      return next;
    });
    setCollapsed((prev) => new Set([...prev, ...added.map((m) => m.id)]));
    setImportOpen(false);
    toast.success(`인물 카드 ${added.length}장을 추가했어요`, {
      description: ranges.length ? "옮긴 블록은 상세 프롬프트에서 지웠어요." : "상세 프롬프트는 그대로 두었어요.",
    });
  }

  const filled = cast.filter((m) => !isEmptyCastMember(m, imageIds)).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold">등장인물</h2>
          <span className="text-xs tabular-nums text-muted-foreground">
            {cast.length}/{CAST_MAX}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          여러 인물이 나오는 작품이라면 인물마다 카드를 만들어 주세요. 답변마다 지금 장면에 있는 인물의 카드만 불러와요. (추가 요금 없음)
        </p>
      </div>

      <InfoBox>
        <ul className="flex list-disc flex-col gap-1 pl-4">
          <li>
            이름·별명·한 줄 역할은 매 답변에 모든 인물 것을 전달하고, 인물 설정·말투·관계와 호칭은 지금 장면에 있거나 방금 언급된 인물 것만
            불러와요. (답변당 최대 {CAST_TURN_MAX_CARDS}명·{CAST_TURN_MAX_CHARS.toLocaleString()}자)
          </li>
          <li>
            캐릭터 상세 프롬프트({CHARACTER_PROMPT_MAX.toLocaleString()}자)와 따로 저장돼요. 인물 카드는 로어북 적용 개수에 들어가지 않고
            대화 요금도 늘지 않아요.
          </li>
          <li>캐릭터 본인은 카드로 만들지 않아요. 한 명만 나오는 작품이라면 이 탭은 비워 두세요.</li>
        </ul>
      </InfoBox>

      <div className="flex flex-wrap gap-2">
        <Button id="transfer-cast" type="button" variant="outline" onClick={() => setImportOpen(true)} disabled={filled >= CAST_MAX} className="h-12 text-sm">
          <FileInput /> 프롬프트에서 가져오기
        </Button>
        <Button type="button" variant="outline" onClick={add} disabled={full} className="h-12 text-sm">
          <Plus /> 인물 추가
        </Button>
      </div>

      {cast.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm leading-relaxed text-muted-foreground">
          아직 인물 카드가 없어요.
          <br />
          「인물 추가」로 직접 쓰거나, 상세 프롬프트에 적어 둔 인물을 「프롬프트에서 가져오기」로 옮겨 보세요.
        </p>
      ) : (
        <div ref={listRef} className="flex flex-col gap-3" data-track-mask>
          {cast.map((member, i) => {
            const empty = isEmptyCastMember(member, imageIds);
            const nameInvalid = !empty && invalidAt(i, "name");
            const aliasInvalid = !empty && invalidAt(i, "aliases");
            const keywordInvalid = !empty && invalidAt(i, "keywords");
            const roleInvalid = !empty && invalidAt(i, "role");
            const cardInvalid = !empty && invalidAt(i, "profile");
            const invalid = nameInvalid || aliasInvalid || keywordInvalid || roleInvalid || cardInvalid;
            // 고칠 곳이 있으면 접어 둔 카드도 펼쳐 보여 준다.
            const open = !collapsed.has(member.id) || invalid;
            const chars = castCardChars(member);
            const image = member.imageId ? draft.images.find((img) => img.id === member.imageId) : undefined;
            // 대화에서 실제로 쓰는 얼굴: 카드에 고른 얼굴, 없으면 이 인물로 분류한 첫 에셋 (대화 화면과 같은 castFaceImage)
            const face = castFaceImage(member, draft.images);
            const title = member.name.trim() || `인물 ${i + 1}`;
            return (
              <div
                key={member.id}
                className={cn("flex flex-col rounded-2xl border bg-card/60", invalid ? "border-destructive/70" : "border-border")}
              >
                <div className="flex items-center gap-1.5 px-2 py-2.5 pr-3">
                  <div className="flex shrink-0 flex-col">
                    <button
                      type="button"
                      onClick={() => move(member.id, -1)}
                      disabled={i === 0}
                      aria-label={`${title} 위로 옮기기`}
                      className="flex h-5 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                    >
                      <ArrowUp className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => move(member.id, 1)}
                      disabled={i === cast.length - 1}
                      aria-label={`${title} 아래로 옮기기`}
                      className="flex h-5 w-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30"
                    >
                      <ArrowDown className="size-3.5" />
                    </button>
                  </div>
                  {face ? (
                    <FaceImg src={face.url} face={face.face} name={title} className="size-9" />
                  ) : (
                    <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground">
                      <UserRound className="size-4" />
                    </span>
                  )}
                  <button type="button" onClick={() => toggle(member.id)} className="flex min-w-0 flex-1 flex-col text-left">
                    <span className={cn("truncate text-sm font-semibold", !member.name.trim() && "text-muted-foreground")}>
                      {member.name.trim() || "이름 없음"}
                      {member.hideOnProfile && <span className="ml-1.5 text-[11px] text-muted-foreground">소개에서 숨김</span>}
                      {member.pinned && <span className="ml-1.5 text-[11px] font-medium text-primary">항상 불러오기</span>}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {member.role.trim() || "한 줄 역할을 적어 주세요"} · {chars.toLocaleString()}자
                    </span>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => (empty ? remove(member.id) : setDeleteId(member.id))}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    삭제
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => toggle(member.id)}
                    aria-expanded={open}
                    aria-label={open ? `${title} 접기` : `${title} 펼치기`}
                  >
                    <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
                  </Button>
                </div>

                {open && (
                  <div className="flex flex-col gap-5 border-t border-border px-4 pb-4 pt-4">
                    <Field
                      label="이름"
                      htmlFor={`cast-name-${member.id}`}
                      required
                      description="대화 화면에는 별명으로 불려도 늘 이 이름으로 보여요"
                      hint={problemHint(empty ? [] : messagesOf(i, "name"), undefined, empty ? [] : notesOf(i, "name"))}
                    >
                      <InputBox count={member.name.length} max={CHARACTER_NAME_MAX} invalid={nameInvalid}>
                        <input
                          id={`cast-name-${member.id}`}
                          value={member.name}
                          maxLength={CHARACTER_NAME_MAX}
                          onChange={(e) => patch(member.id, { name: e.target.value })}
                          placeholder="서윤"
                          aria-invalid={nameInvalid || undefined}
                          className={boxedInputClass()}
                        />
                      </InputBox>
                    </Field>

                    <Field
                      label="별명"
                      htmlFor={`cast-alias-${member.id}`}
                      description={`이 별명으로 불러도 같은 인물로 알아봐요. 최대 ${CAST_ALIASES_MAX}개, 입력 후 엔터를 눌러 주세요`}
                      hint={problemHint(empty ? [] : messagesOf(i, "aliases"), undefined, empty ? [] : notesOf(i, "aliases"))}
                    >
                      <ChipInput
                        id={`cast-alias-${member.id}`}
                        value={member.aliases}
                        onChange={(aliases) => patch(member.id, { aliases })}
                        max={CAST_ALIASES_MAX}
                        maxLength={CAST_ALIAS_MAX}
                        normalize={cleanAlias}
                        placeholder="윤 선배"
                        invalid={aliasInvalid}
                      />
                    </Field>

                    <div className="flex items-start justify-between gap-4 rounded-xl border px-4 py-3">
                      <div className="flex min-w-0 flex-col gap-1">
                        <Label htmlFor={`cast-show-${member.id}`}>작품 소개에 공개</Label>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          끄면 인물 카드와 연결된 갤러리 그림을 숨기고 첫 장면의 화자를 ‘등장인물’로 표시해요.
                          대화에서는 그대로 등장해요. 소개·첫 장면에 직접 쓴 이름이나 삽입한 공개 그림, 표지는 그대로 보여요.
                        </p>
                      </div>
                      <Switch id={`cast-show-${member.id}`} checked={!member.hideOnProfile}
                        onCheckedChange={on => patch(member.id, { hideOnProfile: !on || undefined })} />
                    </div>

                    <Field
                      label="한 줄 역할"
                      htmlFor={`cast-role-${member.id}`}
                      description="매 답변에 이름과 함께 전달돼요. 소개에 공개한 인물만 역할이 보여요."
                      hint={problemHint(empty ? [] : messagesOf(i, "role"))}
                    >
                      <InputBox count={member.role.length} max={CAST_ROLE_MAX} invalid={roleInvalid}>
                        <input
                          id={`cast-role-${member.id}`}
                          value={member.role}
                          maxLength={CAST_ROLE_MAX}
                          onChange={(e) => patch(member.id, { role: e.target.value })}
                          placeholder="학생회 부회장. 민재의 소꿉친구"
                          aria-invalid={roleInvalid || undefined}
                          className={boxedInputClass()}
                        />
                      </InputBox>
                    </Field>

                    <div className="flex flex-col gap-4 rounded-xl border border-border/70 p-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          아래 세 칸은 이 인물이 장면에 있을 때만 불러와요. 세 칸을 합쳐 {CAST_CARD_MAX_CHARS.toLocaleString()}자까지 쓸 수
                          있어요.
                        </p>
                        <CharCount count={chars} max={CAST_CARD_MAX_CHARS} />
                      </div>
                      <CardText
                        id={`cast-profile-${member.id}`}
                        label="인물 설정"
                        value={member.profile}
                        onChange={(profile) => patch(member.id, { profile })}
                        placeholder="외모, 성격, 배경, 이 인물만 아는 사실을 적어 주세요"
                        invalid={cardInvalid}
                        className="min-h-28"
                      />
                      <CardText
                        id={`cast-speech-${member.id}`}
                        label="말투·대표 대사"
                        value={member.speech}
                        onChange={(speech) => patch(member.id, { speech })}
                        placeholder={'느긋한 반말. "형, 이건 내가 할게."'}
                        invalid={cardInvalid}
                      />
                      <CardText
                        id={`cast-relations-${member.id}`}
                        label="관계와 호칭"
                        value={member.relations}
                        onChange={(relations) => patch(member.id, { relations })}
                        placeholder="민재를 형이라고 부른다. {{user}}에게는 존댓말을 쓴다."
                        invalid={cardInvalid}
                      />
                      {problemHint(empty ? [] : messagesOf(i, "profile"), "text-xs leading-relaxed")}
                    </div>

                    <Field
                      label="키워드"
                      htmlFor={`cast-keyword-${member.id}`}
                      description={`이름·별명이 나오지 않아도 이 인물을 떠올리게 하는 말이에요 (예: 학생회실). 대화에 나오면 카드를 불러와요. 최대 ${CAST_KEYWORDS_MAX}개`}
                      hint={problemHint(empty ? [] : messagesOf(i, "keywords"))}
                    >
                      <ChipInput
                        id={`cast-keyword-${member.id}`}
                        value={member.keywords}
                        onChange={(keywords) => patch(member.id, { keywords })}
                        max={CAST_KEYWORDS_MAX}
                        maxLength={CAST_KEYWORD_MAX}
                        placeholder="학생회실"
                        invalid={keywordInvalid}
                      />
                    </Field>

                    <Field
                      label="얼굴 이미지"
                      description="에셋에 올린 이미지 중 하나를 고르면, 대화에서 이 인물이 말할 때 이름 옆에 보여요. 고르지 않으면 에셋 탭에서 이 인물로 지정한 첫 이미지를 써요"
                    >
                      {draft.images.length === 0 ? (
                        <p className="text-xs text-muted-foreground">「프로필」이나 「에셋」 탭에서 이미지를 먼저 올려 주세요.</p>
                      ) : (
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          <button
                            type="button"
                            onClick={() => patch(member.id, { imageId: undefined })}
                            aria-pressed={!image}
                            className={cn(
                              "flex size-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border text-[10px] text-muted-foreground transition-colors hover:bg-accent/50",
                              !image ? "border-primary bg-primary/10 text-primary" : "border-border",
                            )}
                          >
                            <UserRound className="size-4" />
                            없음
                          </button>
                          {/* 이 인물로 분류한 에셋을 앞에, 다음은 미분류 (에셋 탭의 인물 지정) */}
                          {imagesForMember(
                            draft.images.map((img, n) => ({ ...img, n })),
                            member.id,
                          ).map(({ n, ...img }) => {
                            const owner = faceOwnerLabel(img, n, member.id, cast, draft.name);
                            const mine = owner === "이 인물";
                            return (
                              <button
                                key={img.id}
                                type="button"
                                onClick={() => patch(member.id, { imageId: img.id })}
                                aria-pressed={member.imageId === img.id}
                                // 대표 이미지의 감정 라벨은 '표지'라 「표지 고르기」로 읽혀 작품 표지를 바꾸는 버튼처럼 보였다. 얼굴만 고른다는 것을 이름에 담는다.
                                aria-label={`얼굴로 고르기: ${n === 0 ? "대표 이미지" : img.emotion.trim() || `에셋 ${n + 1}`}${owner && n > 0 ? ` (${mine ? "이 인물" : `${owner}의 이미지`})` : ""}${img.hidden ? " (비공개)" : ""}`}
                                title={n === 0 ? "대표 이미지를 이 인물의 얼굴로 써요 (작품 표지는 바뀌지 않아요)" : owner && !mine ? `${owner}의 이미지` : undefined}
                                className={cn(
                                  "relative size-14 shrink-0 overflow-hidden rounded-xl border-2 transition-colors",
                                  member.imageId === img.id ? "border-primary" : "border-transparent hover:border-border",
                                )}
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={img.url} alt="" className="size-full object-cover" />
                                {img.hidden && owner && (
                                  <Lock className="absolute right-0.5 top-0.5 size-3 rounded-sm bg-black/60 p-px text-white" aria-hidden />
                                )}
                                {!owner && img.hidden && (
                                  <span className="absolute inset-x-0 bottom-0 bg-black/60 text-center text-[9px] leading-4 text-white">비공개</span>
                                )}
                                {owner && (
                                  <span
                                    className={cn(
                                      "absolute inset-x-0 bottom-0 truncate px-0.5 text-center text-[9px] leading-4",
                                      mine ? "bg-primary/80 text-primary-foreground" : "bg-black/60 text-white",
                                    )}
                                  >
                                    {owner}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {image?.hidden && (
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          비공개 에셋이라 캐릭터 소개 화면에는 보이지 않고, 대화에서 이 에셋이 해금된 뒤부터 보여요.
                        </p>
                      )}
                      {face && (
                        <FaceFocusRow
                          image={face}
                          label={title}
                          update={update}
                          note={image ? "원 안이 대화에서 이 인물 이름 옆에 보여요" : "에셋 탭에서 이 인물로 지정한 첫 이미지예요. 원 안이 이름 옆에 보여요"}
                        />
                      )}
                    </Field>

                    <div className="flex items-start justify-between gap-4 rounded-xl border border-border px-4 py-3.5">
                      <div className="flex min-w-0 flex-col gap-1">
                        <Label htmlFor={`cast-pinned-${member.id}`} className="text-[15px] font-semibold">
                          항상 불러오기
                        </Label>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          켜면 장면에 없어도 매 답변에 이 카드를 불러와요. 답변당 한도를 먼저 차지하니 꼭 필요한 인물에만 켜 주세요.
                        </p>
                      </div>
                      <Switch
                        id={`cast-pinned-${member.id}`}
                        checked={Boolean(member.pinned)}
                        onCheckedChange={(on) => patch(member.id, { pinned: on || undefined })}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {cast.length > 1 && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          한도 때문에 카드를 다 불러올 수 없을 때는 위에 있는 인물이 먼저예요. 채팅 테스트에서 답변마다 불러온 인물과 빠진 인물을 확인할 수
          있어요.
        </p>
      )}

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(v) => !v && setDeleteId(null)}
        title="인물 카드 삭제"
        description={
          <>
            이 인물 카드를 삭제할까요?
            <br />
            삭제한 카드는 되돌릴 수 없어요.
          </>
        }
        confirmLabel="삭제"
        destructive
        onConfirm={() => deleteId && remove(deleteId)}
      />
      {importOpen && (
        <Suspense fallback={<p role="status">인물 가져오기를 열고 있어요.</p>}><CastImportDialog
          draft={draft}
          remaining={CAST_MAX - filled}
          onClose={() => setImportOpen(false)}
          onImport={importCandidates}
        /></Suspense>
      )}
    </div>
  );
}

/** 입력칸 아래 안내 (문제가 없으면 자리를 차지하지 않는다). notes는 저장을 막지 않는 안내라 흐린 글로 문제 아래에 둔다 */
function problemHint(messages: string[], className?: string, notes: string[] = []) {
  if (!messages.length && !notes.length) return undefined;
  return (
    <span className={cn("flex flex-col gap-1", className)}>
      {messages.length > 0 && (
        <span role="alert" className="flex flex-col gap-0.5 text-destructive">
          {messages.map((m) => (
            <span key={m}>{m}</span>
          ))}
        </span>
      )}
      {notes.map((n) => (
        <span key={n} className="flex items-start gap-1 leading-relaxed text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{n}</span>
        </span>
      ))}
    </span>
  );
}

function CardText({
  id,
  label,
  value,
  onChange,
  placeholder,
  invalid,
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  invalid: boolean;
  className?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id} className="text-sm font-semibold">
        {label}
      </Label>
      <InputBox invalid={invalid}>
        <BoxedTextarea
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          className={cn("max-h-72 min-h-20 overflow-y-auto", className)}
        />
      </InputBox>
    </div>
  );
}
