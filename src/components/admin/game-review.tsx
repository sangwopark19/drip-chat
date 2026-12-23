import "server-only";
import { gamePrompt } from "@/lib/game";
import type { GameConfig } from "@/lib/validation/game";

/** 웹 심사 대기작 또는 앱 승인 대상 작품에만 제공한다. */
export function GameReview({ game }: { game: GameConfig }) {
  return (
    <details data-track-mask className="whitespace-normal text-sm">
      <summary className="cursor-pointer font-medium text-primary">게임 규칙 검토 · 비공개</summary>
      <p className="mt-2 max-h-80 overflow-y-auto rounded-lg bg-muted p-3 text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere">
        {gamePrompt(game, text => text, false)}
      </p>
    </details>
  );
}
