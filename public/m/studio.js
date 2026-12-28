// 전용 웹뷰에 이미 발급된 API만 사용한다. 화면이 바뀌면 지연 응답이 이전 DOM 밖으로 나가지 않는다.
window.readCover = async function readCover(path, signal) {
  if (!/^\/(?:studio\/covers|works\/[a-f0-9-]{36}\/cover)\/[a-f0-9-]{36}$/i.test(path)) throw Error("cover");
  const res = await fetch("/api/mobile/v1" + path, {
    signal,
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
  return res.blob();
};

window.loadCover = async function loadCover(img, path) {
  try {
    const blob = await window.readCover(path);
    if (!img.isConnected) return;
    const url = URL.createObjectURL(blob);
    img.onload = img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  } catch {
    img.remove();
  }
};
