import { startTracker } from "@/lib/analytics/tracker";

// 방문 분석 수집기. 실패해도 앱 동작에는 영향을 주지 않는다.
try {
  startTracker();
} catch (err) {
  console.warn("[analytics] 수집기를 켜지 못했어요", err);
}
