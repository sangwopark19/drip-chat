import { ChevronLeft } from "lucide-react";

export function TopBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="-ml-2 flex items-center gap-1">
      <button type="button" onClick={onBack} aria-label="뒤로" className="flex size-11 items-center justify-center rounded-full hover:bg-accent">
        <ChevronLeft className="size-5" />
      </button>
      <h1 className="text-base font-semibold">{title}</h1>
    </div>
  );
}
