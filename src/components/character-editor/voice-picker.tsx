"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Play, Square, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  DEFAULT_TTS_MODEL,
  findVoiceModel,
  VOICE_GENDER_LABEL,
  VOICE_MODELS,
  VOICE_PREVIEW_DAILY_LIMIT,
  type VoiceGender,
} from "@/lib/voices";
import type { CharacterVoice } from "@/db/schema";

const GENDER_FILTERS: { value: VoiceGender | "all"; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "female", label: "여성" },
  { value: "male", label: "남성" },
];

/** 캐릭터 음성 선택 (Venice TTS) + 미리 듣기 */
export function VoicePicker({
  value,
  onChange,
  defaultGender,
}: {
  value: CharacterVoice | null;
  onChange: (voice: CharacterVoice | null) => void;
  defaultGender?: VoiceGender;
}) {
  const [modelId, setModelId] = useState(value?.model ?? DEFAULT_TTS_MODEL);
  const [gender, setGender] = useState<VoiceGender | "all">(defaultGender ?? "all");
  const [playing, setPlaying] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const model = findVoiceModel(modelId) ?? VOICE_MODELS[0];
  const voices = model.voices.filter((v) => gender === "all" || v.gender === gender);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      if (audioRef.current?.src) URL.revokeObjectURL(audioRef.current.src);
    };
  }, []);

  function stop() {
    audioRef.current?.pause();
    setPlaying(null);
  }

  async function preview(voice: string) {
    if (playing === voice) return stop();
    stop();
    setLoading(voice);
    try {
      const res = await fetch("/api/characters/voice-preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: model.id, voice }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "미리 듣기를 할 수 없어요");
      }
      const blob = await res.blob();
      if (audioRef.current?.src) URL.revokeObjectURL(audioRef.current.src);
      const audio = new Audio(URL.createObjectURL(blob));
      audioRef.current = audio;
      audio.onended = () => setPlaying(null);
      await audio.play();
      setPlaying(voice);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "미리 듣기를 할 수 없어요");
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Select value={model.id} onValueChange={setModelId}>
          <SelectTrigger className="w-full data-[size=default]:h-10 sm:w-56" aria-label="음성 모델">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            {VOICE_MODELS.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex gap-1">
          {GENDER_FILTERS.map((g) => (
            <button
              key={g.value}
              type="button"
              onClick={() => setGender(g.value)}
              className={cn(
                "h-10 rounded-lg px-3 text-xs font-medium",
                gender === g.value ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{model.description}</p>
      <ul className="grid max-h-72 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
        <li>
          <button
            type="button"
            onClick={() => onChange(null)}
            className={cn(
              "flex h-12 w-full items-center gap-2 rounded-xl border px-3 text-left text-sm",
              !value ? "border-primary bg-primary/10" : "border-border hover:bg-accent/50",
            )}
          >
            <VolumeX className="size-4 text-muted-foreground" />
            음성 없음 (기본 음성)
          </button>
        </li>
        {voices.map((v) => {
          const active = value?.model === model.id && value.voice === v.id;
          return (
            <li key={v.id}>
              <div
                className={cn(
                  "flex h-12 items-center gap-1 rounded-xl border pl-3 pr-1",
                  active ? "border-primary bg-primary/10" : "border-border hover:bg-accent/50",
                )}
              >
                <button
                  type="button"
                  onClick={() => onChange({ model: model.id, voice: v.id })}
                  className="flex min-w-0 flex-1 flex-col items-start text-left"
                  aria-pressed={active}
                >
                  <span className="truncate text-sm font-medium">
                    {v.id} <span className="text-xs font-normal text-muted-foreground">{VOICE_GENDER_LABEL[v.gender]}</span>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{v.tone}</span>
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => void preview(v.id)}
                  disabled={loading !== null && loading !== v.id}
                  aria-label={`${v.id} 미리 듣기`}
                >
                  {loading === v.id ? <Loader2 className="animate-spin" /> : playing === v.id ? <Square /> : <Play />}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">
        미리 듣기는 짧은 예시 문장만 읽고 무료예요. 하루 {VOICE_PREVIEW_DAILY_LIMIT}번까지 들을 수 있어요. API 키가 없는 모의 모드에서는 들을 수 없어요.
      </p>
    </div>
  );
}
