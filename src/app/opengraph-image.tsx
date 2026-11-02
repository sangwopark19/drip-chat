import { ImageResponse } from "next/og";
import { MARK_A_PATH, MARK_ARC_PATH, MARK_COLORS, MARK_VIEWBOX, WORDMARK_PATH, WORDMARK_VIEWBOX } from "@/components/brand/logo-paths";

/*
 * 링크 공유(카카오톡·X 등) 미리보기 이미지. og:image가 없으면 카카오톡이 페이지의 첫 배너(캐릭터 그림)를 집어 간다.
 * 하위 페이지도 이 이미지를 물려받는다. 미리보기가 정사각형으로 잘려도 보이도록 아이콘 위·워드마크 아래로 가운데에 모은다.
 */

export const alt = "아른";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const MARK_HEIGHT = 300;
const WORDMARK_HEIGHT = 88;

function aspect(viewBox: string) {
  const [, , w, h] = viewBox.split(" ").map(Number);
  return w / h;
}

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 44,
          background: "#ffffff",
        }}
      >
        <svg viewBox={MARK_VIEWBOX} width={MARK_HEIGHT * aspect(MARK_VIEWBOX)} height={MARK_HEIGHT}>
          <path fill={MARK_COLORS.a} fillRule="evenodd" d={MARK_A_PATH} />
          <path fill={MARK_COLORS.arc} d={MARK_ARC_PATH} />
        </svg>
        <svg viewBox={WORDMARK_VIEWBOX} width={WORDMARK_HEIGHT * aspect(WORDMARK_VIEWBOX)} height={WORDMARK_HEIGHT}>
          <path fill="#17171b" fillRule="evenodd" d={WORDMARK_PATH} />
        </svg>
      </div>
    ),
    size,
  );
}
