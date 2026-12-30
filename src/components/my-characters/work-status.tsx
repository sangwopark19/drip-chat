import { cn } from "@/lib/utils";
import { WORK_STATUS, type WorkStatus } from "./options";

/** 작품 상태 한 개(점과 글자). 내 작품 목록과 세계관의 연결한 작품이 같이 쓴다 */
export function WorkStatusLabel({ status }: { status: WorkStatus }) {
  const { label, tone } = WORK_STATUS[status];
  return (
    <span className={cn("flex shrink-0 items-center gap-1 text-label font-bold", tone)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}
