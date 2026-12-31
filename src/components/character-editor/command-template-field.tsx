"use client";

import { useMemo, useState } from "react";
import { CommandDocument } from "@/components/chat/command-document";
import { NO_BODY_IMAGES } from "@/lib/chat-markdown";
import { COMMAND_TEMPLATE_MAX, compileCommand, templateInstruction } from "@/lib/command-template";
import { Button } from "./button";
import { BoxedTextarea, InputBox } from "./field";

export const TEMPLATE_EXAMPLES = [
  { label: "게시글·댓글", html: `<div style="padding:12px;border:1px solid #b4aaca;border-radius:12px">
  <strong style="font-size:20px">{{제목}}</strong>
  <div style="margin-top:12px">{{본문}}</div>
  <hr><b>댓글</b>
  <div data-repeat style="margin-top:8px"><b style="color:#8f71ca">{{이름}}</b>{{내용}}</div>
</div>` },
  { label: "SNS", html: `<div style="border-left:3px solid #9275bd;padding:12px">
  <b>오늘의 소식</b>{{본문}}
  <details><summary>답글 보기</summary>
    <div data-repeat style="padding:8px"><strong>@{{이름}}</strong>{{내용}}</div>
  </details>
</div>` },
  { label: "메신저", html: `<div data-repeat style="margin-bottom:12px">
  <small>{{이름}}</small>
  <div style="background:#e6efff;color:#223552;border-radius:16px;padding:12px">{{내용}}</div>
</div>` },
  { label: "일기", html: `<div style="background:#fff7e8;color:#513a24;padding:16px;border-radius:12px">
  <div style="text-align:center;font-size:18px"><strong>{{제목}}</strong></div>
  <hr>{{본문}}
</div>` },
];

export function CommandTemplateField({ id, source, onChange }: { id: string; source: string; onChange: (s: string) => void }) {
  const { template, error, issues } = useMemo(() => compileCommand(source), [source]);
  const [example, setExample] = useState<string>();
  const sample = [
    template?.title && "# 오늘은 첫눈이 왔다",
    template?.body && "문을 열자 고요한 골목 위로 눈이 내려앉았다.",
    template?.body && template.repeat && "## 댓글",
    template?.repeat && "윤: 지금 밖에 나올래?\n서하: 응, 목도리만 챙기고!",
  ].filter(Boolean).join("\n");
  return (
    <div className="mb-3 flex min-w-0 flex-col gap-2 text-xs leading-relaxed" data-track-mask>
      <p>표시할 모양은 여기서 정하고 AI는 내용만 써요. 큰따옴표를 대사나 음성으로 바꾸지 않아요.</p>
      <div className="flex flex-wrap gap-x-1.5 gap-y-3">
        {TEMPLATE_EXAMPLES.map(({ label, html }) => (
          <Button type="button" size="sm" variant={source === html ? "secondary" : "outline"} key={label}
            onClick={() => {
              if (source && !TEMPLATE_EXAMPLES.some(item => item.html === source) && !window.confirm("지금 작성한 양식을 예시로 바꿀까요?")) return;
              onChange(html);
              setExample(undefined);
            }}>{label}</Button>
        ))}
      </div>
      <label htmlFor={"template-" + id} className="font-medium">HTML 양식</label>
      <InputBox count={source.length} max={COMMAND_TEMPLATE_MAX} invalid={!!error}>
        <BoxedTextarea id={"template-" + id} value={source} spellCheck={false} className="max-h-72 min-h-32 font-mono"
          onChange={e => onChange(e.target.value)} />
      </InputBox>
      <p className="text-muted-foreground">{"{{제목}}과 {{본문}}을 넣거나, <div data-repeat>{{이름}} {{내용}}</div>를 한 번 넣어 댓글·메시지마다 반복하세요. 양식은 합계 30,000자까지 쓸 수 있어요."}</p>
      {issues.length > 0 && <p role="status" className="text-muted-foreground">{issues.slice(0, 5).join(" · ")}</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {template && (
        <>
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-muted-foreground">AI에 전달할 형식과 예시 내용 수정</summary>
            <p className="my-2">{templateInstruction(template)}</p>
            <textarea aria-label="미리보기용 예시 내용" className="min-h-28 w-full rounded-lg border p-2 text-base sm:text-sm"
              value={example ?? sample} onChange={e => setExample(e.target.value)} />
            <Button type="button" size="sm" variant="ghost" onClick={() => setExample(undefined)}>예시 초기화</Button>
          </details>
          <strong>미리보기 · 예시 내용</strong>
          <CommandDocument layout={{ format: "custom", template }} text={example ?? sample} images={NO_BODY_IMAGES} className="text-sm" />
          <p className="text-muted-foreground">중단되거나 형식이 맞지 않으면 문서로 보여 줘요. 새 양식은 새로 만든 답변에만 적용돼요.</p>
        </>
      )}
    </div>
  );
}
