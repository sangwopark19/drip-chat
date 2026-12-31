"use client";

import Link from "next/link";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "./button";

const PROCESS = [
  "공개 및 링크공개 캐릭터는 등록하는 즉시 심사가 시작돼요.",
  "내부 판단 기준에 따라 문제가 없다고 확인되면 즉시 등록이 완료돼요.",
  "심사 결과는 서비스 내 알림을 통해 알려드려요.",
  "재 심사는 캐릭터 수정 시 가능하며, 가장 최근에 등록한 캐릭터 정보로 심사가 진행됩니다.",
];

const EXCLUDED = [
  "미성년자 캐릭터 또는 미성년자로 판단될 수 있는 캐릭터가 포함되어 있는 경우",
  "실제 인물 또는 실사와 구분하기 어려운 AI 이미지를 사용한 경우",
  "타인의 권리를 침해하는 저작권 문제가 있는 경우",
  "타인에게 불쾌감, 혐오감, 모욕감을 유발하는 내용이 있을 경우",
  "범죄 또는 기타 불법적인 행위에 악용될 가능성이 있을 경우",
  "그 밖에 아른 운영 정책을 위반한 경우",
];

/** 처음 공개·링크 공개로 등록할 때 보여 주는 「캐릭터 등록 심사」 안내 (투킷 register_drawer). 「확인했어요」를 누르면 등록한다 */
export function RegisterReviewDialog({
  open,
  onOpenChange,
  onConfirm,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="max-h-[90dvh] gap-4 overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg">캐릭터 등록 심사</DialogTitle>
          <DialogDescription className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-foreground">
              공개, 링크 공개 캐릭터 등록은 <span className="text-destructive">심사 승인 후</span> 가능해요
            </span>
            <span className="whitespace-pre-line text-xs leading-relaxed">
              {"운영팀의 검토를 통과해야만 캐릭터가 등록되고\n승인되기 전까지는 공개 및 링크공개로 전환할 수 없어요."}
            </span>
          </DialogDescription>
        </DialogHeader>

        <section className="flex flex-col gap-2 rounded-xl bg-muted/50 px-4 py-3.5">
          <h3 className="text-sm font-semibold">심사 과정</h3>
          <ul className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
            {PROCESS.map((line) => (
              <li key={line}>- {line}</li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col gap-2 rounded-xl bg-muted/50 px-4 py-3.5">
          <h3 className="text-sm font-semibold">심사 기준</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            <Link href="/policy" target="_blank" className="font-medium text-primary underline-offset-2 hover:underline">
              아른 운영 정책
            </Link>
            을 꼭 준수해주세요.
            <br />
            아래의 경우에는 심사에 제외됩니다.
          </p>
          <ul className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
            {EXCLUDED.map((line) => (
              <li key={line}>- {line}</li>
            ))}
          </ul>
        </section>

        <DialogFooter>
          <Button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
            className="h-11 w-full font-semibold"
          >
            확인했어요
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
