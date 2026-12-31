"use client";

import { useState, useTransition } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useStart } from "./start-chat-panel";
import { cardQuestion, sceneLink, type ShareData, type ShareScene } from "@/lib/scene-share";
import { prepareSceneInvite } from "@/lib/actions/scene-invite";
import { trackEvent } from "@/lib/analytics/track";

export function SceneShare({ work, name, data, className }: { work: string; name: string; data: ShareData; className?: string }) {
  const { sceneId } = useStart();
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState(false);
  const [source, setSource] = useState(data.source?.id === work ? "creator" : "reader");
  const [withInvite, setWithInvite] = useState(false);
  const [pending, start] = useTransition();
  const [manual, setManual] = useState("");
  const [alternative, setAlternative] = useState("");
  const maker = source === "creator" ? data.source : null;
  const scene = data.scenes.find(s => s.id === sceneId);
  if (!scene) return null;
  const { title, key } = scene;
  const others = data.scenes.filter(s => s.id !== scene.id);
  const second = others.find(s => s.id === alternative) ?? others[0];
  const path = sceneLink(work, scene, maker, source === "official", card, second?.id, withInvite);
  const { prompt, options } = cardQuestion(scene, second);
  const text = [name, scene.title, scene.preview, ...(card ? [prompt, options.join(" / ")] : [])].filter(Boolean).join("\n");

  async function share(copy: boolean) {
    const url = new URL(path, window.location.origin).toString();
    const payload = card ? text + "\n" + url : url;
    try {
      const clipboard = copy || typeof navigator.share !== "function";
      if (clipboard) {
        await navigator.clipboard.writeText(payload);
        toast.success(card ? "카드 문구와 링크를 복사했어요" : "장면 링크를 복사했어요");
      } else {
        await navigator.share({ title: name, text: card ? text : title, url });
      }
      trackEvent("scene_shared", { channel: new URL(url).searchParams.get("utm_medium")!, card, clipboard, scene: key });
      setOpen(false);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setManual(payload);
    }
  }

  return (
    <Dialog open={open} onOpenChange={value => { setManual(""); setOpen(value); }}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-lg" className={className} aria-label="공유하기"><Share2 /></Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] gap-4 overflow-y-auto sm:max-w-md" data-track-mask>
        <DialogTitle>시작 장면 공유</DialogTitle>
        <DialogDescription>지금 고른 공개 장면만 담아요. 내 대화와 페르소나는 공유되지 않아요.</DialogDescription>
        <div className="flex rounded-xl bg-muted p-1">
          {["장면 링크", "선택 카드"].map((label, i) => (
            <Button key={label} className="flex-1" aria-pressed={card === !!i} variant={card === !!i ? "secondary" : "ghost"}
              onClick={() => { setCard(!!i); setManual(""); }}>{label}</Button>
          ))}
        </div>
        <div className="space-y-2 rounded-2xl border bg-primary/5 p-4 text-sm leading-relaxed">
          <p className="text-xs font-semibold text-primary">{name}</p>
          <h3 className="text-lg font-bold">{scene.title}</h3>
          <p className="line-clamp-4 break-words">{scene.preview}</p>
          {card && <>
            <p className="pt-2 font-semibold">{prompt}</p>
            <ol className="space-y-1.5">{options.map((option, i) => (
              <li key={i} className="rounded-lg bg-background px-3 py-2">{i === 0 ? "A" : "B"} &nbsp;{option}</li>
            ))}</ol>
          </>}
        </div>
        {card && others.length > 1 && (
          <label className="space-y-1 text-sm">함께 소개할 장면
            <select className="block w-full min-w-0 rounded-xl border bg-background p-2" value={second.id}
              onChange={e => { setAlternative(e.target.value); setManual(""); }}>
              {others.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </label>
        )}
        {(data.source || data.official) && (
          <label className="space-y-1 text-sm">소개하는 곳
            <select className="block w-full min-w-0 rounded-xl border bg-background p-2" value={source} disabled={pending}
              onChange={e => { setSource(e.target.value); setWithInvite(false); setManual(""); }}>
              <option value="reader">일반 공유</option>
              {data.source && <option value="creator">{data.source.id === work ? "내 작품 소개" : `교차 추천 · ${data.source.name} 제작자`}</option>}
              {data.official && <option value="official">아른 공식 소개</option>}
            </select>
          </label>
        )}
        {maker && (
          <div className="text-sm">
            <label className="flex min-h-9 items-center gap-2 font-medium">
              <input type="checkbox" className="size-4 accent-primary" checked={withInvite || pending} disabled={pending}
                onChange={e => {
                  setManual("");
                  if (!e.target.checked) return setWithInvite(false);
                  start(async () => {
                    try {
                      if (await prepareSceneInvite(maker.id)) return setWithInvite(true);
                      toast.error("내 공개 작품을 다시 확인해 주세요.");
                    } catch { toast.error("초대를 준비하지 못했어요. 다시 시도해 주세요."); }
                  });
                }} />
              친구 초대 함께 보내기
            </label>
            <p className="text-xs leading-relaxed text-muted-foreground">출처 표시에 보상은 없어요. 초대를 추가하면 내 공개 닉네임이 표시되고 상대가 직접 등록해야 초대 혜택 대상이 돼요.</p>
          </div>
        )}
        {manual && <textarea className="w-full rounded-lg border p-2 text-sm" aria-label="직접 복사할 내용" readOnly onFocus={e => e.target.select()} value={manual} />}
        <div className="flex gap-2">
          <Button className="h-11 flex-1" variant="outline" disabled={pending} onClick={() => share(true)}><Copy />복사하기</Button>
          <Button className="h-11 flex-1" disabled={pending} onClick={() => share(false)}><Share2 />공유하기</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function SharedQuestion({ scene, other }: { scene: ShareScene; other?: ShareScene }) {
  const { selectScene, sceneId } = useStart();
  const [response, setResponse] = useState<number>();
  const { prompt, options } = cardQuestion(scene, other);
  return (
    <section className="space-y-2 rounded-card border border-primary/25 p-4" data-track-mask>
      <h2 className="font-bold">{prompt}</h2>
      {options.map((option, i) => {
        const id = i === 1 && other ? other.id : scene.id;
        const selected = response === i && sceneId === id;
        return (
          <Button key={i} variant="outline" aria-pressed={selected}
            className="h-auto min-h-11 w-full justify-start whitespace-normal text-left aria-pressed:border-primary aria-pressed:text-primary"
            onClick={() => { setResponse(i); selectScene(id); trackEvent("scene_choice", { option: i }); }}>
            {selected ? <Check /> : i === 0 ? "A" : "B"} {option}
          </Button>
        );
      })}
      <p aria-live="polite" className="text-xs leading-relaxed text-muted-foreground">
        {response !== undefined && sceneId === (response === 1 && other ? other.id : scene.id)
          ? other ? "선택한 장면을 열었어요. 아래에서 대화를 시작하세요." : response === 0 ? "먼저 건네고 싶은 한마디를 대화방에 적어 보세요." : "눈에 들어온 풍경이나 행동을 대화방에 적어 보세요."
          : "선택은 상대에게 전해지지 않아요. 대화방에서 직접 답장을 써 보세요."}
      </p>
    </section>
  );
}
