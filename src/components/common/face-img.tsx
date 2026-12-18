import { faceStyle, type FaceFrame } from "@/lib/face-frame";
import { cn } from "@/lib/utils";
import { AvatarImg } from "./avatar-img";

/**
 * 캐릭터 그림을 원 안에 얼굴 위치(face)대로 보여 준다. 그림이 없으면 이름 첫 글자 원.
 * 조정하지 않은 그림은 기본 위치(세로 위 끝)다. className에는 크기(size-9 등)를 준다.
 * 원(span)이 잘라야 확대한 그림이 밖으로 넘치지 않는다. isolate는 Safari가 둥근 모서리 밖의 transform을 자르게 한다.
 */
export function FaceImg({ src, name, face, className }: { src?: string | null; name?: string; face?: FaceFrame; className?: string }) {
  if (!src) return <AvatarImg name={name} className={className} />;
  return (
    <span className={cn("relative isolate inline-block shrink-0 overflow-hidden rounded-full bg-muted align-middle", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className="absolute inset-0 size-full object-cover" style={faceStyle(face)} />
    </span>
  );
}
