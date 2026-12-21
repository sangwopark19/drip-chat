import { startAdPixels } from "@/lib/ads/pixels";
import { startTracker } from "@/lib/analytics/tracker";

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
