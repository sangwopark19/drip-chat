"use client";

export function EditorMode({ simple, onChange }: { simple: boolean; onChange: (mode: "simple" | "advanced") => void }) {
  return (
    <div role="group" aria-label="편집 모드" className="grid flex-1 grid-cols-2 rounded-xl border border-border bg-card p-0.5 sm:max-w-xs">
      {(["simple", "advanced"] as const).map(mode => (
        <button key={mode} type="button" aria-pressed={(mode === "simple") === simple}
          className="min-h-9 rounded-[0.6rem] px-2 text-sm font-semibold text-muted-foreground hover:text-primary focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          onClick={() => { if (simple !== (mode === "simple")) onChange(mode); }}>
          {mode === "simple" ? "간편 모드" : "상세 모드"}
        </button>
      ))}
    </div>
  );
}
