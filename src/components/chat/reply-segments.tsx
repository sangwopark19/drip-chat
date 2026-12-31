"use client";

import { useId, useState, type ComponentProps } from "react";
import { AvatarImg } from "@/components/common/avatar-img";
import { FaceImg } from "@/components/common/face-img";
import { stripSpeakerMarkers, type SpeakerRoster } from "@/lib/cast-format";
import type { BodyImages } from "@/lib/chat-markdown";
import { segmentReply } from "@/lib/chat-segments";
import type { FaceFrame } from "@/lib/face-frame";
import { cn } from "@/lib/utils";
import { ImageViewer } from "./image-viewer";
import { MessageBody } from "./message-body";
import type { ImageRating } from "./types";
import { ReplyContent, type ReplyFaceProps, type ResolveSpeaker } from "./reply-content";

export { StatusStrip, type ResolveSpeaker, type SpeakerInfo } from "./reply-content";

const NO_RATINGS: Record<string, ImageRating> = {};
const noop = () => {};

/** 누르면 이미지를 크게 보여 주는 얼굴. 원 안은 그림의 얼굴 위치(face)대로 보인다. 이미지가 없으면 이름 첫 글자 원. */
export function Face({ url, face, name, caption, className, children }: ReplyFaceProps) {
  const [open, setOpen] = useState(false);
  const faceId = useId();
  if (!url) return children ?? <AvatarImg name={name} className={className} />;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        // 분석 수집은 대화 화면에서 aria-label만 라벨로 쓴다. 캐릭터 이름이 수집되지 않게 고정 문구로 둔다.
        id={faceId}
        aria-label="캐릭터 이미지 크게 보기"
        aria-labelledby={children ? `${faceId}-name ${faceId}` : undefined}
        // 작은 얼굴도 보이는 크기는 그대로 두고 누름 자리만 가로세로 44px로 넓힌다.
        className="relative shrink-0 self-start rounded-full after:absolute after:inset-[min(0px,(100%-2.75rem)/2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {children ? <span id={`${faceId}-name`}>{children}</span> : <FaceImg src={url} face={face} name={name} className={className} />}
      </button>
      {open && (
        <ImageViewer
          images={[{ url, caption: caption || name }]}
          index={0}
          onIndexChange={noop}
          onClose={() => setOpen(false)}
          ratings={NO_RATINGS}
          onRated={noop}
        />
      )}
    </>
  );
}

export function ReplySegments(props: Omit<ComponentProps<typeof ReplyContent>, "faceComponent">) {
  return <ReplyContent {...props} faceComponent={Face} />;
}

/**
 * 대화방 첫 대사 (첫 메시지). 채팅 모드면 답변과 같이 지문·대사를 나누고, 소설 모드나 표시 없는 글이면 말풍선 하나(소설 모드는 말풍선 없이).
 * resolveSpeaker·speakerRoster를 넘기면 제작자가 첫 대사에 적은 화자 표시를 답변처럼 읽고, 소설 모드에서는 표시를 지운다.
 * 표시 없는 대사는 name·avatarUrl(시작 설정의 첫 대사 화자, 없으면 캐릭터 본인)로 그린다.
 */
export function OpeningReply({
  text,
  name,
  avatarUrl,
  avatarFace,
  storyMode,
  textClassName,
  images,
  resolveSpeaker,
  speakerRoster,
}: {
  text: string;
  name: string;
  avatarUrl?: string;
  /** 얼굴 원 안에 보일 부분 (그림의 face) */
  avatarFace?: FaceFrame;
  storyMode: boolean;
  textClassName?: string;
  images?: BodyImages;
  resolveSpeaker?: ResolveSpeaker;
  /** 화자 표시를 읽을 명단(speakerRoster(cast, 캐릭터 이름)) */
  speakerRoster?: SpeakerRoster;
}) {
  const speakers = resolveSpeaker ? (speakerRoster ?? []) : null;
  const segments = storyMode ? null : segmentReply(text, { source: "opening", images, speakers });
  if (segments)
    return <ReplySegments source="opening" segments={segments} character={{ name, imageUrl: avatarUrl, imageFace: avatarFace }} resolveSpeaker={resolveSpeaker} textClassName={textClassName} />;
  return (
    <div className="flex gap-3">
      <Face url={avatarUrl} face={avatarFace} name={name} className="mt-0.5 size-9" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-sm font-semibold">{name}</span>
        <div className={cn(!storyMode && "rounded-2xl rounded-tl-md bg-card px-4 py-3 ring-1 ring-border")}>
          <MessageBody text={speakers ? stripSpeakerMarkers(text, speakers) : text} className={textClassName} images={images} />
        </div>
      </div>
    </div>
  );
}
