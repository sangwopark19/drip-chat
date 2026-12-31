import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { GENDER_OPTIONS, type GenderValue } from "./limits";

/** 성별 고르기. 기본 프로필과 페르소나가 함께 쓴다 */
export function GenderPicker({ id, value, onChange }: { id: string; value: GenderValue; onChange: (value: GenderValue) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <Label id={id}>성별</Label>
      <div role="radiogroup" aria-labelledby={id} className="grid grid-cols-3 gap-2">
        {GENDER_OPTIONS.map((g) => (
          <button
            key={g.value || "none"}
            type="button"
            role="radio"
            aria-checked={value === g.value}
            onClick={() => onChange(g.value)}
            className={cn(
              "h-11 rounded-full border text-sm font-medium transition-colors hover:bg-muted",
              value === g.value && "border-primary/60 bg-primary/10 text-primary hover:bg-primary/10",
            )}
          >
            {g.label}
          </button>
        ))}
      </div>
    </div>
  );
}
