import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Loader2, MessageSquareReply, MoreHorizontal, X } from "lucide-react";
import { relativeTime } from "@/lib/format";
import { REPORT_REASONS } from "@/lib/moderation-options";
import { cn } from "@/lib/utils";

type Api = (path: string, body?: unknown, method?: string, key?: string) => Promise<unknown>;
type Row = { id: string; content: string; parentId?: string | null; createdAt: string; mine: boolean; creator: boolean };
type Board = { items: Row[]; version: number; canComment: boolean; canFollow: boolean; canReport: boolean; following: boolean };
type Target = { kind: "character" | "creator" | "comment" | "commenter"; label: string; row?: Row };

const MAX = 500;
const CLOSED = ["expired", "restricted", "unavailable", "stale"];
const PROBLEMS: Record<string, string> = {
  age_required: "연령을 확인한 뒤 댓글을 남겨 주세요.",
  unsafe_content: "댓글 내용을 수정해 주세요.",
  rate_limited: "댓글을 잠시 후에 다시 남겨 주세요.",
  key_conflict: "작성 내용을 다시 확인해 주세요.",
};
const PILL = "inline-flex h-11 items-center justify-center gap-1.5 rounded-full px-5 text-sm font-semibold transition-opacity active:opacity-70 disabled:opacity-50";
// 웹 입력칸(components/ui/textarea.tsx)과 같은 색
const FIELD = "field-sizing-content rounded-2xl border border-input bg-transparent px-3.5 text-base outline-none placeholder:text-muted-foreground focus:border-primary dark:bg-input/30";

function Report({ target, busy, submit, cancel }: { target: Target; busy: boolean; submit: (reason: string, detail: string) => void; cancel: () => void }) {
  const name = useId();
  const [reason, choose] = useState("");
  const [detail, write] = useState("");
  return (
    <form className="space-y-4 px-[18px] pb-5" onSubmit={(e) => { e.preventDefault(); submit(reason, detail.trim()); }}>
      <p className="text-sm text-muted-foreground">신고한 사람의 정보는 상대에게 공개되지 않아요.</p>
      {target.row && <div className="rounded-xl bg-muted px-3.5 py-3 text-sm"><p className="line-clamp-3 wrap-anywhere">{target.row.content}</p></div>}
      <div role="radiogroup" aria-label="신고 사유">
        {REPORT_REASONS.map(({ value, label }) => (
          <label key={value} className="flex min-h-11 items-center gap-3 text-[15px]">
            <input type="radio" name={name} checked={reason === value} onChange={() => choose(value)} className="size-4 accent-primary" />
            {label}
          </label>
        ))}
      </div>
      <textarea aria-label="신고 설명" maxLength={MAX} value={detail} onChange={(e) => write(e.target.value)}
        placeholder={reason === "other" ? "어떤 문제인지 적어 주세요" : "더 알려 줄 내용 (선택)"}
        className={cn(FIELD, "block min-h-20 w-full scroll-mb-20! py-3")} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={cn(PILL, "bg-muted")} onClick={cancel}>취소</button>
        <button className={cn(PILL, "bg-primary text-primary-foreground")}
          disabled={busy || !reason || (reason === "other" && !detail.trim())}>신고 접수</button>
      </div>
    </form>
  );
}

function Comment({ row, busy, open, toggle, reply, report, block }: {
  row: Row; busy: boolean; open: boolean; toggle: () => void; reply?: () => void; report: (target: Target) => void; block: () => void;
}) {
  const name = row.mine ? "나" : row.creator ? "제작자" : "독자";
  const choices: [string, () => void][] = [
    ["댓글 신고", () => report({ kind: "comment", label: "댓글", row })],
    ["사용자 신고", () => report({ kind: "commenter", label: "사용자", row })],
    ["사용자 차단", block],
  ];
  return (
    <div className="min-w-0">
      <div className="flex min-h-8 items-center gap-1.5 text-xs">
        <span className={cn("font-semibold", row.creator && "rounded bg-primary/15 px-1.5 py-0.5 text-primary")}>{name}</span>
        <span className="text-muted-foreground">{relativeTime(row.createdAt)}</span>
        {!row.mine && (
          <button type="button" aria-label="댓글 메뉴" aria-expanded={open} className="-my-1.5 -mr-3.5 ml-auto grid size-11 place-items-center text-muted-foreground" onClick={toggle}>
            <MoreHorizontal className="size-4" />
          </button>
        )}
      </div>
      <p className="text-[15px] leading-relaxed whitespace-pre-wrap wrap-anywhere">{row.content}</p>
      {open && (
        <div className="mt-1 flex flex-wrap gap-x-1.5">
          {choices.map(([label, press]) => (
            <button key={label} type="button" disabled={busy} onClick={press} className="flex min-h-11 items-center transition-opacity active:opacity-70 disabled:opacity-50">
              <span className="flex h-9 items-center rounded-full border px-3 text-sub font-semibold">{label}</span>
            </button>
          ))}
        </div>
      )}
      {reply && (
        <button type="button" className="-mb-2 flex min-h-11 items-center gap-1 pr-2 text-xs text-muted-foreground" onClick={reply}>
          <MessageSquareReply className="size-3.5" /> 답글
        </button>
      )}
    </div>
  );
}

/** 웹 작품 상세의 댓글과 같은 구성. 앱에서는 이름 대신 제작자·독자만 구분한다. */
function Community({ dialog, api, workId }: { dialog: HTMLDialogElement; api: Api; workId: string }) {
  const root = "/works/" + workId;
  const [board, setBoard] = useState<Board>();
  const [gone, close] = useState("");
  const [note, say] = useState("");
  const [busy, lock] = useState(false);
  const [text, write] = useState("");
  const [parent, reply] = useState<Row>();
  const [menu, openMenu] = useState("");
  const [target, report] = useState<Target>();
  const input = useRef<HTMLTextAreaElement>(null);
  const working = useRef(false);
  // 응답을 받지 못한 같은 댓글을 다시 보내도 한 번만 등록한다.
  const choice = useRef<{ body: string; key: string }>(undefined);

  const load = useCallback(async () => {
    const next = (await api(root + "/comments")) as Board;
    if (dialog.open) setBoard(next);
  }, [api, root, dialog]);
  const run = useCallback(async (fn: () => Promise<string | void>) => {
    if (working.current || !dialog.open) return;
    working.current = true;
    lock(true);
    say("");
    try {
      const message = await fn();
      if (message) say(message);
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (CLOSED.includes(code)) close(code === "expired" ? "로그인 후 이용해 주세요." : "지금은 볼 수 없는 작품이에요. 다시 열어 주세요.");
      else say(PROBLEMS[code] ?? "처리 결과를 확인할 수 없어요. 다시 시도해 주세요.");
    } finally {
      working.current = false;
      lock(false);
    }
  }, [dialog]);
  useEffect(() => {
    const timer = setTimeout(() => void run(load), 0);
    return () => clearTimeout(timer);
  }, [run, load]);

  const post = () => run(async () => {
    const content = text.trim();
    if (!content || !board) return;
    const draft = { content, version: board.version, parentId: parent?.id };
    const body = JSON.stringify(draft);
    if (choice.current?.body !== body) choice.current = { body, key: crypto.randomUUID() };
    await api(root + "/comments", draft, "POST", choice.current.key);
    choice.current = undefined;
    write("");
    reply(undefined);
    await load();
  });
  const follow = () => run(async () => {
    if (!board) return;
    const next = (await api(root + "/follow", board.following ? undefined : { version: board.version }, board.following ? "DELETE" : "PUT")) as { following: boolean };
    setBoard({ ...board, following: next.following });
    if (next.following) return "팔로우했어요. 신작 알림은 마이에서 켤 수 있어요.";
  });
  const block = (row: Row) => run(async () => {
    await api(root + "/reports", { version: board?.version, kind: "block", commentId: row.id, content: row.content });
    openMenu("");
    reply(undefined);
    await load();
    return "사용자를 차단했어요.";
  });
  const send = (reason: string, detail: string) => run(async () => {
    if (!board || !target) return;
    const { kind, row } = target;
    const result = (await api(root + "/reports", { kind, version: board.version, commentId: row?.id, content: row?.content, reason, detail })) as { duplicated?: boolean };
    report(undefined);
    return result.duplicated ? "이미 접수한 신고예요." : "신고를 접수했어요.";
  });
  const answer = (row: Row) => { reply(row); input.current?.focus(); };
  const pick = (next: Target) => { openMenu(""); report(next); };
  const roots = board?.items.filter((row) => !row.parentId) ?? [];

  const comment = (row: Row) => (
    <Comment row={row} busy={busy} open={menu === row.id} toggle={() => openMenu(menu === row.id ? "" : row.id)}
      reply={board?.canComment && !row.parentId ? () => answer(row) : undefined} report={pick} block={() => void block(row)} />
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-14 shrink-0 items-center justify-between pr-1.5 pl-[18px]">
        <h2 className="text-[17px] font-bold tracking-tight">
          {target ? target.label + " 신고" : <>댓글 {board && <span className="font-medium text-muted-foreground">{board.items.length}</span>}</>}
        </h2>
        <button type="button" aria-label="닫기" className="grid size-11 place-items-center" onClick={() => (target ? report(undefined) : dialog.close())}>
          <X className="size-5" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {gone ? (
          <p className="px-[18px] py-16 text-center text-[15px] text-muted-foreground">{gone}</p>
        ) : target ? (
          <Report key={target.kind + target.row?.id} target={target} busy={busy} submit={send} cancel={() => report(undefined)} />
        ) : !board ? (
          <p role="status" className="grid place-items-center py-16">{busy || !note ? <Loader2 aria-label="댓글을 불러오고 있어요" className="size-6 text-primary motion-safe:animate-spin" /> :
            <button type="button" className={cn(PILL, "border")} onClick={() => void run(load)}>다시 불러오기</button>}</p>
        ) : (
          <div className="px-[18px] pb-5">
            {(board.canFollow || board.canReport) && (
              <div className="flex items-center gap-1 border-b pb-3">
                {board.canFollow && (
                  <button type="button" aria-pressed={board.following} disabled={busy} onClick={follow}
                    className={cn(PILL, board.following ? "border" : "bg-primary text-primary-foreground")}>
                    {board.following ? "제작자 팔로잉" : "제작자 팔로우"}
                  </button>
                )}
                {board.canReport && (
                  <span className="ml-auto flex text-[13px] text-muted-foreground">
                    <button type="button" className="min-h-11 px-2" onClick={() => pick({ kind: "character", label: "작품" })}>작품 신고</button>
                    <button type="button" className="-mr-2 min-h-11 px-2" onClick={() => pick({ kind: "creator", label: "제작자" })}>제작자 신고</button>
                  </span>
                )}
              </div>
            )}
            {roots.length ? (
              <ul className="divide-y">
                {roots.map((row) => (
                  <li key={row.id} className="py-3">
                    {comment(row)}
                    {board.items.some((r) => r.parentId === row.id) && (
                      <ul className="mt-1 space-y-2 border-l-2 pl-3.5">
                        {board.items.filter((r) => r.parentId === row.id).map((r) => <li key={r.id}>{comment(r)}</li>)}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-14 text-center text-[15px] text-muted-foreground">첫 댓글을 남겨 보세요</p>
            )}
          </div>
        )}
      </div>
      <p role="status" className={note ? "shrink-0 border-t px-[18px] py-2.5 text-[13px] text-muted-foreground" : "sr-only"}>{note}</p>
      {!gone && !target && board && (board.canComment ? (
        <form className="shrink-0 border-t px-3 py-2.5" onSubmit={(e) => { e.preventDefault(); void post(); }}>
          {parent && (
            <p className="flex items-center gap-2 pl-2 text-[13px] text-muted-foreground">
              <span className="min-w-0 flex-1 truncate">답글 · {parent.content}</span>
              <button type="button" aria-label="답글 취소" className="grid size-11 place-items-center" onClick={() => reply(undefined)}><X className="size-4" /></button>
            </p>
          )}
          <div className="flex items-end gap-2">
            <textarea ref={input} rows={1} aria-label={parent ? "답글" : "공개 댓글"} maxLength={MAX} value={text} readOnly={busy}
              placeholder={parent ? "답글을 남겨 주세요" : "감상을 남겨 주세요"} onChange={(e) => write(e.target.value)}
              className={cn(FIELD, "max-h-32 min-h-11 min-w-0 flex-1 resize-none py-2.5 leading-snug")} />
            <button className={cn(PILL, "shrink-0 bg-primary text-primary-foreground")} disabled={busy || !text.trim()}>등록</button>
          </div>
        </form>
      ) : (
        <p className="shrink-0 border-t px-[18px] py-4 text-center text-[13px] text-muted-foreground">연령 확인 후 만 15세부터 댓글을 남길 수 있어요.</p>
      ))}
    </div>
  );
}

export async function openCommunity(dialog: HTMLDialogElement, api: Api, workId: string) {
  dialog.dataset.ui = "community";
  dialog.className = "sheet tall";
  dialog.setAttribute("aria-label", "댓글과 팔로우");
  dialog.replaceChildren();
  const root = createRoot(dialog);
  dialog.addEventListener("close", () => root.unmount(), { once: true });
  root.render(<Community dialog={dialog} api={api} workId={workId} />);
}
