import Link from "next/link";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { POINT_NAME } from "@/lib/config";

/**
 * 충전 드립이 모자랄 때 생성 버튼 위에 보여 주는 안내.
 * 가입·출석으로 받은 보너스 드립이 있어도 이미지는 만들 수 없다는 점을 먼저 알린다 (실사용 테스트에서 가입 보너스로 만들려다 헷갈림).
 * newTab: 저장하지 않은 내용이 있는 화면(캐릭터 제작)에서는 새 탭으로 충전 화면을 연다.
 */
export function PaidOnlyNotice({ paid, bonus, required, newTab }: { paid: number; bonus?: number; required: number; newTab?: boolean }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
      <p className="flex items-center gap-1.5 font-semibold">
        <Info className="size-4 shrink-0 text-amber-500" />
        이미지는 충전한 {POINT_NAME}으로만 만들 수 있어요
      </p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        가입·출석·이벤트로 받은 보너스 {POINT_NAME}
        {bonus ? ` ${bonus.toLocaleString()}${POINT_NAME}` : ""}은 대화에는 쓸 수 있지만 이미지에는 쓸 수 없어요. 만들려면 충전한 {POINT_NAME}{" "}
        {required.toLocaleString()}
        {POINT_NAME}이 필요한데, 지금은 {paid.toLocaleString()}
        {POINT_NAME}이에요.
      </p>
      <Button asChild variant="outline" size="sm" className="w-fit">
        <Link href="/store" target={newTab ? "_blank" : undefined}>
          충전하러 가기
        </Link>
      </Button>
    </div>
  );
}
