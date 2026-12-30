"use client";

import Link from "next/link";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EXCLUSIVE_LOCK_DAYS, STAR_NAME } from "@/lib/config";
import { formatDate } from "@/lib/format";

/*
 * 드립 온리 켜기·끄기 안내 (투킷 T ONLY notice_drawer·release_drawer를 드립챗 기준으로).
 * 투킷은 타이틀별 최대 20% 적립이지만 드립챗은 제작자 등급 적립률에 exclusiveBonusRate를 더한다.
 */

/** 드립 온리 안내 페이지 (제작자 클럽의 드립 온리 탭) */
export const EXCLUSIVE_GUIDE_HREF = "/creator-club?tab=exclusive";

export function ExclusiveNoticeDialog({
  open,
  onOpenChange,
  bonusRate,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bonusRate: number;
  onConfirm: () => void;
}) {
  const percent = Math.round(bonusRate * 100);
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>아른 온리 설정 안내</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <ul className="flex flex-col gap-2.5 text-left text-sm leading-relaxed">
              <li>
                • 아른 온리를 적용하면 기존보다 더 많은 {STAR_NAME}을 적립할 수 있습니다.
                <br />
                (제작자 등급 배분율에 <b className="font-semibold text-primary">+{percent}%p</b>, 전체 공개 후 30일 동안은 +5%p가 더 더해집니다)
              </li>
              <li>
                • 아른 온리 설정 시 최초 {EXCLUSIVE_LOCK_DAYS}일간 OFF가 불가하며,
                <br />
                {EXCLUSIVE_LOCK_DAYS}일 이후부터 해제 가능합니다.
              </li>
              <li>
                • 기타 사항은{" "}
                <Link
                  href={EXCLUSIVE_GUIDE_HREF}
                  target="_blank"
                  rel="noopener"
                  className="font-medium text-primary underline underline-offset-2"
                >
                  아른 온리 안내
                </Link>
                를 확인해주세요.
              </li>
            </ul>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11">취소</AlertDialogCancel>
          <AlertDialogAction className="h-11" onClick={onConfirm}>동의하고 설정</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ExclusiveReleaseDialog({
  open,
  onOpenChange,
  unlockAt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 해제할 수 있는 날 (ISO) */
  unlockAt: string;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>아른 온리 해제 안내</AlertDialogTitle>
          <AlertDialogDescription>
            설정 후 {EXCLUSIVE_LOCK_DAYS}일이 지나야 OFF가 가능합니다
            <br />
            OFF 가능일은 {formatDate(unlockAt)} 입니다
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction className="h-11">확인</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
