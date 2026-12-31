import { startAdPixels } from "@/lib/ads/pixels";
import { startTracker } from "@/lib/analytics/tracker";
import { startBackGuard } from "@/lib/back-guard";
import { startWebApp } from "@/lib/web-app";

// 저장하지 않은 글이 있을 때 뒤로 가기를 멈추는 자리. 라우터와 아래 수집기보다 먼저 등록해야 멈춘 이동을 둘 다 모른다.
startBackGuard();

// 방문 분석 수집기. 실패해도 앱 동작에는 영향을 주지 않는다.
try {
  startTracker();
} catch (err) {
  console.warn("[analytics] 수집기를 켜지 못했어요", err);
}

// 광고 전환 추적(Meta 픽셀·Google 태그). 매체 ID 환경 변수가 없으면 아무것도 넣지 않는다. 주소 변경은 위 수집기가 알려 준다.
try {
  startAdPixels();
} catch (err) {
  console.warn("[ads] 광고 전환 추적을 켜지 못했어요", err);
}

// 홈 화면에 추가할 수 있다는 브라우저 신호는 화면이 그려지기 전에 올 수 있어 여기서 받아 둔다.
try {
  startWebApp();
} catch (err) {
  console.warn("[web-app] 설치 안내를 준비하지 못했어요", err);
}
