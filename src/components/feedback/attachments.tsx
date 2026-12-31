"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, Paperclip, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FILE_ACCEPT, feedbackFileType, fileSize, MAX_FILES } from "@/lib/feedback/options";
import { cn } from "@/lib/utils";

function FilePreview({ file }: { file: File }) {
  const imageRef = useRef<HTMLImageElement>(null);
  const isImage = feedbackFileType(file.name)?.startsWith("image/");
  useEffect(() => {
    if (!isImage || !imageRef.current) return;
    const url = URL.createObjectURL(file);
    imageRef.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file, isImage]);
  if (!isImage) return <FileText aria-hidden className="size-5 text-muted-foreground" />;
  // 로컬 파일을 서버에 보내기 전에 브라우저의 blob URL로 보여 준다.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={imageRef} alt="" className="size-full object-cover" />;
}

export function FeedbackAttachments({ files, add, remove, disabled }: {
  files: File[]; add: (files: File[]) => void; remove: (index: number) => void; disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Paperclip aria-hidden className="size-4 text-muted-foreground" /> 첨부파일
        <span className="text-xs font-normal text-muted-foreground">{files.length}/{MAX_FILES}</span>
      </div>
      <input ref={input} type="file" multiple accept={FILE_ACCEPT} hidden disabled={disabled} aria-label="첨부파일 선택" onChange={(e) => {
        add(Array.from(e.target.files ?? []));
        e.target.value = "";
      }} />
      <button type="button" disabled={disabled} onClick={() => input.current?.click()}
        aria-label="이미지 또는 파일 선택" aria-describedby="feedback-file-help"
        onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); if (!disabled) add(Array.from(e.dataTransfer.files)); }}
        className={cn("flex min-h-16 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-foreground/20 bg-background/35 px-3 py-3 text-sm transition hover:border-primary/60 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring", dragging && "border-primary bg-primary/10")}>
        <Upload aria-hidden className="size-4 text-primary" />
        <span><strong className="font-semibold">파일 선택</strong><span className="hidden text-muted-foreground sm:inline"> 또는 여기에 끌어다 놓기</span></span>
      </button>
      <p id="feedback-file-help" className="text-xs leading-relaxed text-muted-foreground">
        JPG, PNG, GIF, WebP, PDF, TXT, LOG, MD, CSV, JSON · 합계 4MB
      </p>
      {files.length > 0 && <ul className="grid gap-2 sm:grid-cols-2">
        {files.map((file, index) => (
          <li key={`${file.name}-${index}`} className="flex min-w-0 items-center gap-2 rounded-xl border bg-background/50 p-2">
            <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted"><FilePreview file={file} /></span>
            <div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{file.name}</p><span className="text-xs text-muted-foreground">{fileSize(file.size)}</span></div>
            <Button type="button" variant="ghost" size="icon-lg" disabled={disabled} aria-label={`${file.name} 제거`} onClick={() => remove(index)}><X /></Button>
          </li>
        ))}
      </ul>}
    </div>
  );
}
