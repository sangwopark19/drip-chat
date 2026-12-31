import { createContext, useEffect, useMemo, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { FaceImg } from "@/components/common/face-img";
import type { ReplyFaceProps } from "@/components/chat/reply-content";
import { castKey, chatSpeakers, parseSpeakerMarkers } from "@/lib/cast-format";
import { shownAssetIds } from "@/lib/chat-markdown";
import { roomBodyImages, type RoomArt } from "@/lib/mobile/room-images";

type Manifest = RoomArt & {
  title: string;
  workId: string;
  opening?: { speaker?: string; situation: string; firstMessage: string };
  messages: { role: string; text: string }[];
};

function resolve(data: RoomArt & { title: string }, files: Map<string, string>) {
  const cast = (data.speakers ?? []).map(({ name, coverId }, i) => ({
    name, id: String(i), aliases: [], imageId: coverId,
  }));
  const faces = Array.from(files, ([id, url]) => ({ id, url, face: data.speakers?.find(s => s.coverId === id)?.face }));
  return {
    ...chatSpeakers(data.title, "나", cast, faces),
    /** 표지 주소. 아직 받는 중이면 undefined, 표지가 없거나 받지 못했으면 빈 글이다 */
    avatar: data.coverId ? files.get(data.coverId) : "",
    face: data.face,
    images: roomBodyImages(data.assets, files),
  };
}

export const RoomImages = createContext(resolve({ title: "" }, new Map()));

export function RoomFace({ url, name, face, className, children }: ReplyFaceProps) {
  return children ?? <FaceImg src={url} name={name} face={face} className={className} />;
}

/** 승인된 본문에서 실제로 사용한 파일만 내려받는다. 입력·생성 도중에 쓴 코드는 조회에 사용하지 않는다. */
function usedFiles({ coverId, speakers, assets, opening, messages }: Manifest) {
  const ids = new Set<string>();
  if (coverId) ids.add(coverId);
  if (!assets?.length && !speakers?.some(s => s.coverId)) return [...ids];
  const images = roomBodyImages(assets);
  const names = new Set([castKey(opening?.speaker ?? "")]);
  const read = (text: string) => {
    if (assets?.length && /img:/i.test(text)) for (const id of shownAssetIds(text, images)) ids.add(id);
    if (speakers?.length && text.includes("@")) {
      for (const item of parseSpeakerMarkers(text, speakers)) if (item.speaker) names.add(castKey(item.speaker));
    }
  };
  if (opening) { read(opening.situation); read(opening.firstMessage); }
  for (const message of messages) if (message.role === "assistant") read(message.text);
  for (const actor of speakers ?? []) if (actor.coverId && names.has(castKey(actor.name))) ids.add(actor.coverId);
  return [...ids];
}

function RoomFile({ work, id, setFiles }: {
  work: string; id: string; setFiles: Dispatch<SetStateAction<Map<string, string>>>;
}) {
  useEffect(() => {
    const read = (window as Window & { readCover?: (path: string, signal: AbortSignal) => Promise<Blob> }).readCover;
    if (!read) return;
    const controller = new AbortController();
    let url: string | undefined;
    read(`/works/${work}/cover/${id}`, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      const file = URL.createObjectURL(blob);
      url = file;
      setFiles(current => new Map(current).set(id, file));
    }).catch(() => {
      // 회수되었거나 읽을 수 없는 그림은 글로만 표시한다.
      if (!controller.signal.aborted) setFiles(current => new Map(current).set(id, ""));
    });
    return () => {
      controller.abort();
      if (url) {
        URL.revokeObjectURL(url);
        setFiles(current => {
          const next = new Map(current);
          next.delete(id);
          return next;
        });
      }
    };
  }, [work, id, setFiles]);
  return null;
}

/** 작품 판이 바뀌면 이 영역을 다시 마운트해 이전 임시 주소를 모두 폐기한다. */
export function RoomArtProvider({ data, children }: { data: Manifest; children: ReactNode }) {
  const [files, setFiles] = useState(new Map<string, string>());
  const ids = useMemo(() => usedFiles(data), [data]);
  const resources = useMemo(() => resolve(data, files), [data, files]);
  return (
    <RoomImages.Provider value={resources}>
      {ids.map(id => <RoomFile key={id} work={data.workId} id={id} setFiles={setFiles} />)}
      {children}
    </RoomImages.Provider>
  );
}
