"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Award,
  Bell,
  Check,
  CheckCheck,
  Gift,
  Heart,
  Info,
  Loader2,
  Megaphone,
  MessageSquare,
  Sparkles,
  Trash2,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  deleteAllNotifications,
  deleteNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/actions/notifications";
import { relativeTime } from "@/lib/format";
import { splitByGroup, type NotificationGroupKey } from "@/lib/notification-groups";
import { cn } from "@/lib/utils";

export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  imageUrl: string | null;
  read: boolean;
  createdAt: string;
  /** 날짜 묶음 (서버에서 서울 날짜로 정한다, lib/notification-groups.ts) */
  group: NotificationGroupKey;
};

/** 유형 아이콘은 한 가지 회색 결로 둔다. 강조색은 안 읽은 표시에만 쓴다. */
const TYPE_ICONS: Record<string, LucideIcon> = {
  follow: UserPlus,
  like: Heart,
  comment: MessageSquare,
  donation: Gift,
  creator: Sparkles,
  reward: Award,
  notice: Megaphone,
  system: Info,
};


/** 알림에 저장된 이동 경로는 같은 사이트의 절대 경로만 따른다. */
function safeHref(href: string | null) {
  if (!href || !href.startsWith("/") || href.startsWith("//") || href.startsWith("/\\")) return null;
  return href;
}

export function NotificationCenter({
  items,
  hasMore,
  moreHref,
  emptyText,
}: {
  items: NotificationItem[];
  hasMore: boolean;
  moreHref: string;
  emptyText: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // 서버가 다시 그리기 전까지 바로 반영해 둘 값
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [removedIds, setRemovedIds] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();

  const visible = items.filter((n) => !removedIds.has(n.id));
  const isRead = (n: NotificationItem) => n.read || readIds.has(n.id);
  const unread = visible.filter((n) => !isRead(n)).length;

  function open(n: NotificationItem) {
    if (editing) {
      setSelected((s) => {
        const next = new Set(s);
        if (next.has(n.id)) next.delete(n.id);
        else next.add(n.id);
        return next;
      });
      return;
    }
    const href = safeHref(n.href);
    startTransition(async () => {
      if (!isRead(n)) {
        setReadIds((s) => new Set(s).add(n.id));
        await markNotificationRead(n.id);
      }
      if (href) router.push(href);
    });
  }

  function readAll() {
    startTransition(async () => {
      const result = await markAllNotificationsRead();
      if (!result.ok) return void toast.error(result.error);
      setReadIds(new Set(items.map((n) => n.id)));
      toast.success("모든 알림을 읽음으로 표시했어요");
    });
  }

  function removeSelected() {
    const ids = [...selected];
    startTransition(async () => {
      const result = await deleteNotifications(ids);
      if (!result.ok) return void toast.error(result.error);
      setRemovedIds((s) => new Set([...s, ...ids]));
      setSelected(new Set());
      toast.success(`알림 ${result.data.count}개를 지웠어요`);
    });
  }

  function removeAll() {
    startTransition(async () => {
      const result = await deleteAllNotifications();
      if (!result.ok) return void toast.error(result.error);
      setRemovedIds(new Set(items.map((n) => n.id)));
      setSelected(new Set());
      setEditing(false);
      toast.success("알림을 모두 지웠어요");
    });
  }

  if (visible.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 border-y px-6 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">
          <Bell className="size-6" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-semibold">알림이 없어요</p>
          <p className="text-sm text-muted-foreground">{emptyText}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-11 flex-wrap items-center gap-2">
        {editing ? (
          <>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 px-1 text-sm">
              <Checkbox
                checked={selected.size === visible.length || (selected.size > 0 && "indeterminate")}
                onCheckedChange={(v) => setSelected(v === true ? new Set(visible.map((n) => n.id)) : new Set())}
                aria-label={selected.size === visible.length ? "전체 선택 해제" : "전체 선택"}
              />
              {selected.size > 0 ? `${selected.size}개 선택` : "전체 선택"}
            </label>
            {selected.size > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(new Set())}>선택 해제</Button>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-1">
              <ConfirmButton
                label="선택 삭제"
                disabled={pending || selected.size === 0}
                title={`알림 ${selected.size}개를 삭제할까요?`}
                description="삭제한 알림은 되돌릴 수 없어요."
                onConfirm={removeSelected}
              />
              <ConfirmButton
                label="전체 삭제"
                disabled={pending}
                title="알림을 모두 삭제할까요?"
                description="지금까지 받은 알림이 모두 지워지고 되돌릴 수 없어요."
                onConfirm={removeAll}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditing(false);
                  setSelected(new Set());
                }}
              >
                완료
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="px-1 text-sm text-muted-foreground">
              안 읽은 알림 <span className="font-semibold tabular-nums text-foreground">{unread}</span>
            </p>
            {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
            <div className="ml-auto flex items-center gap-1">
              <Button type="button" size="sm" variant="ghost" onClick={readAll} disabled={pending || unread === 0}>
                <CheckCheck /> 전체 읽음
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(true)}>
                <Trash2 /> 편집
              </Button>
            </div>
          </>
        )}
      </div>

      <div className="flex flex-col gap-5">
        {splitByGroup(visible).map((g) => (
          <section key={g.key} aria-labelledby={`notification-group-${g.key}`} className="flex flex-col gap-2">
            <h2 id={`notification-group-${g.key}`} className="px-1 text-base font-bold tracking-tight lg:text-lg">
              {g.label}
            </h2>
            <ul className="flex flex-col border-y">
              {g.items.map((n) => {
                const Icon = TYPE_ICONS[n.type] ?? TYPE_ICONS.system;
                const read = isRead(n);
                const time = relativeTime(n.createdAt);
                return (
                  <li key={n.id} className="border-b border-border/60 last:border-b-0">
                    <button
                      type="button"
                      onClick={() => open(n)}
                      aria-pressed={editing ? selected.has(n.id) : undefined}
                      className={cn(
                        "flex w-full items-start gap-3 px-1 py-4 text-left transition-colors hover:bg-muted/40 sm:px-5",
                        editing && selected.has(n.id) && "bg-primary/10",
                      )}
                    >
                      {editing && (
                        // 버튼 안에 버튼(Checkbox)을 둘 수 없어 모양만 그린다.
                        <span
                          aria-hidden
                          className={cn(
                            "mt-3 flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input",
                            selected.has(n.id) && "border-primary bg-primary text-primary-foreground",
                          )}
                        >
                          {selected.has(n.id) && <Check className="size-3" />}
                        </span>
                      )}
                      {n.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={n.imageUrl} alt="" className="size-10 shrink-0 rounded-full bg-muted object-cover" />
                      ) : (
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground/60">
                          <Icon className="size-[18px]" />
                        </span>
                      )}
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className={cn("text-sm leading-snug", read ? "text-muted-foreground" : "font-semibold text-foreground")}>
                          {n.title}
                        </span>
                        {n.body && <span className="line-clamp-2 text-[13px] leading-relaxed text-muted-foreground lg:text-[13px]">{n.body}</span>}
                        {/* 모바일은 본문 아래, sm 이상은 오른쪽 위에 시각을 둔다 */}
                        <span className="text-[11px] text-muted-foreground sm:hidden" suppressHydrationWarning>
                          {time}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-2 pt-1.5 sm:pt-0.5">
                        <span className="hidden text-xs text-muted-foreground sm:block" suppressHydrationWarning>
                          {time}
                        </span>
                        {!read && !editing && <span aria-label="안 읽음" className="size-2 rounded-full bg-primary" />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      {hasMore && (
        <Button asChild variant="outline" className="h-10 rounded-full">
          <Link href={moreHref} scroll={false}>
            더 보기
          </Link>
        </Button>
      )}
      <p className="text-center text-[11px] text-muted-foreground">읽은 알림은 90일이 지나면 자동으로 지워져요.</p>
    </div>
  );
}

function ConfirmButton({
  label,
  disabled,
  title,
  description,
  onConfirm,
}: {
  label: string;
  disabled: boolean;
  title: string;
  description: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" size="sm" variant="ghost" disabled={disabled} className="text-destructive hover:text-destructive">
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>취소</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            삭제
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
