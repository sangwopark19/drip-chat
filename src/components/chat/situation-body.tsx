import { stripSpeakerMarkers, type SpeakerRoster } from "@/lib/cast-format";
import { segmentReply } from "@/lib/chat-segments";
import { ReplySegments, type ResolveSpeaker, type SpeakerInfo } from "./reply-segments";
import type { BodyImages } from "@/lib/chat-markdown";
import { cn } from "@/lib/utils";
import { MessageBody } from "./message-body";

/**
 * 첫 상황(지문). 첫 대사와 같은 마크다운 렌더(표·코드 블록·줄바꿈·이미지 규칙)를 쓰고, 지문답게 흐리게 기울여 보여 준다.
 * HTML 문자열을 쓰지 않으므로 첫 대사와 같은 방식으로 안전하다.
 */
export function SituationBody({
  text, images, className, textClassName, character, speakers, resolveSpeaker, storyMode,
}: {
  text: string;
  images?: BodyImages;
  className?: string;
  textClassName?: string;
  character: SpeakerInfo;
  speakers: SpeakerRoster;
  resolveSpeaker: ResolveSpeaker;
  storyMode?: boolean;
}) {
  const segments = storyMode ? null : segmentReply(text, { source: "situation", images, speakers });
  if (segments?.some((part) => part.type === "dialogue")) {
    return (
      <div className="w-full">
        <ReplySegments source="situation" segments={segments} character={character} resolveSpeaker={resolveSpeaker} textClassName={textClassName} />
      </div>
    );
  }
  return <MessageBody text={stripSpeakerMarkers(text, speakers)} images={images} className={cn("italic text-muted-foreground [&_code]:not-italic [&_pre]:not-italic", className)} />;
}
