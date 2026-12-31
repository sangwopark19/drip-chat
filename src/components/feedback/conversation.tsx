import Image from "next/image";
import { notFound } from "next/navigation";
import { Download, FileText, LockKeyhole, UserRound } from "lucide-react";
import { formatDateTime } from "@/components/admin/format";
import { AreunMark } from "@/components/brand/logo";
import { PageHeader } from "@/components/layout/page-header";
import { FeedbackStatusBadge } from "./board";
import { FeedbackComposer } from "./composer";
import { getFeedbackThread, type FeedbackView } from "@/lib/feedback/data";
import { FEEDBACK_CATEGORIES, fileSize } from "@/lib/feedback/options";
import { requireAdmin, requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

type FeedbackFile = NonNullable<Awaited<ReturnType<typeof getFeedbackThread>>>["messages"][number]["attachments"][number];

function Attachment({ file }: { file: FeedbackFile }) {
  const href = `/api/feedback/files/${file.id}`;
  const image = file.contentType.startsWith("image/");
  return <li className="min-w-0 overflow-hidden rounded-xl border bg-background/55">
    {image && <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${file.name} 원본 이미지 보기 (새 탭)`} className="block border-b focus-visible:outline-offset-[-3px]">
      <Image unoptimized src={href} alt={file.name} width={360} height={220} loading="lazy" className="h-32 w-full object-contain" />
    </a>}
    <a href={`${href}?download=1`} download aria-label={`${file.name} 내려받기`} className="flex min-h-12 items-center gap-2 p-2.5 text-sm hover:bg-muted">
      {!image && <FileText aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
      <span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{file.name}</span><span className="text-xs text-muted-foreground">{fileSize(file.size)}</span></span>
      <Download aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </a>
  </li>;
}

export async function FeedbackConversation({ params, view }: { params: Promise<{ id: string }>; view: FeedbackView }) {
  const { id } = await params;
  const inbox = view === "inbox";
  const me = inbox ? await requireAdmin() : await requireUser(`/feedback/${id}`);
  const thread = await getFeedbackThread(me, view, id);
  if (!thread) notFound();
  return <>
    <PageHeader
      title={<span className="[overflow-wrap:anywhere]">{thread.title}</span>}
      back={inbox ? { href: "/admin/feedback-inbox", label: "받은 피드백" } : { href: "/feedback", label: "피드백함" }}
    />
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border/75 pb-4 text-label text-muted-foreground">
      <span className="inline-flex items-center gap-1"><LockKeyhole aria-hidden className="size-3.5" />비공개</span><span aria-hidden>·</span>
      <span>{FEEDBACK_CATEGORIES[thread.category]}</span><span aria-hidden>·</span>
      <span>{inbox ? thread.owner : "내가 남긴 피드백"}</span><span aria-hidden>·</span>
      <time dateTime={thread.createdAt.toISOString()}>{formatDateTime(thread.createdAt)}</time>
      <FeedbackStatusBadge status={thread.status} inbox={inbox} />
    </div>
    <section aria-label="피드백 대화">
      <ol className="flex flex-col gap-3">
        {thread.messages.map((message) => (
          <li key={message.id} className={cn("flex min-w-0 flex-col gap-3 rounded-card border p-4 sm:p-5", message.staff ? "border-primary/25 bg-primary/[0.055]" : "bg-card")}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", message.staff ? "bg-primary/10" : "bg-muted")}>
                {message.staff ? <AreunMark className="size-5" /> : <UserRound aria-hidden className="size-4 text-muted-foreground" />}
              </span>
              <span className="text-sm font-semibold">{message.staff ? "아른 운영팀" : inbox ? thread.owner : "나"}</span>
              <time className="ml-auto text-xs tabular-nums text-muted-foreground" dateTime={message.createdAt.toISOString()}>{formatDateTime(message.createdAt)}</time>
            </div>
            {message.body && <p className="whitespace-pre-wrap text-body leading-7 [overflow-wrap:anywhere]">{message.body}</p>}
            {message.attachments.length > 0 && <ul aria-label="첨부파일" className="grid max-w-xl items-start gap-2 sm:grid-cols-2">
              {message.attachments.map((file) => <Attachment key={file.id} file={file} />)}
            </ul>}
          </li>
        ))}
      </ol>
    </section>
    <FeedbackComposer key={thread.id} mode={inbox ? "answer" : "followup"} threadId={thread.id} />
  </>;
}
