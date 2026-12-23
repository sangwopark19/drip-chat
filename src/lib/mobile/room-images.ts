import type { BodyImages } from "@/lib/chat-markdown";
import type { FaceFrame } from "@/lib/face-frame";

export type RoomArt = {
  coverId?: string;
  face?: FaceFrame;
  speakers?: { name: string; coverId?: string; face?: FaceFrame }[];
  assets?: { code: string; emotion: string; coverId: string }[];
};

/** 정산과 앱은 같은 코드와 장수 제한을 쓴다. 화면에서는 실제 받은 파일의 임시 주소만 허용한다. */
export function roomBodyImages(assets: RoomArt["assets"] = [], files?: ReadonlyMap<string, string>): BodyImages {
  return {
    codesOnly: true,
    allowedPrefixes: [],
    max: 1,
    codeBoundaries: assets.map(a => a.code),
    assets: assets.flatMap(({ code, coverId: id, emotion: alt }) => {
      const url = files?.get(id);
      return files && !url ? [] : [{ code, id, alt, url: url ?? "" }];
    }),
  };
}
