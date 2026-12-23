// 전용 웹뷰에 이미 발급된 API만 사용한다. 화면이 바뀌면 지연 응답이 이전 DOM 밖으로 나가지 않는다.
window.loadCover = async function loadCover(img, path) {
  try {
    const res = await fetch("/api/mobile/v1" + path, {
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: {
        "X-App-Build": document.documentElement.dataset.build ?? "1",
        "X-Contract": "1",
        "X-App-Id": "ai.areun.mobile",
      },
    });
    if (!res.ok || res.headers.get("content-type") !== "image/webp") throw Error("cover");
    const blob = await res.blob();
    if (!img.isConnected) return;
    const url = URL.createObjectURL(blob);
    img.onload = img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  } catch {
    img.remove();
  }
};
