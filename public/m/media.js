"use strict";

window.openMedia = function openMedia(dialog, api, roomId, msg) {
  const notice = document.createElement("p");
  const preview = document.createElement("div");
  const keys = new Map(),
    quotes = new Map();
  let url;
  function clear() {
    if (url) URL.revokeObjectURL(url);
    url = undefined;
    preview.replaceChildren();
  }
  dialog.addEventListener("close", clear, { once: true });
  notice.textContent = "장면과 음성은 사용 전 차감액을 확인할 수 있어요.";
  notice.setAttribute("role", "status");
  dialog.append(notice);
  const options = [
    ["scene", "장면 보기"],
    ["voice", "대사 듣기"],
    ["suggest", "답변 추천"],
  ];
  const buttons = options.map(([type, label]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.onclick = async () => {
      buttons.forEach((control) => (control.disabled = true));
      clear();
      notice.textContent = "확인하고 있어요.";
      try {
        if (!keys.has(type)) keys.set(type, crypto.randomUUID());
        const { jobId, quote, cost } = await api(
          "/rooms/" + roomId + "/media",
          {
            type,
            quote: quotes.get(type),
            messageId: msg.id,
            version: msg.version,
          },
          "POST",
          keys.get(type),
        );
        if (quote) {
          quotes.set(type, quote);
          keys.delete(type);
          button.textContent = label + " · " + cost + "크라운 사용";
          notice.textContent = cost
            ? "차감액을 확인한 뒤 같은 버튼을 다시 눌러 주세요."
            : "이번에는 무료예요. 한 번 더 눌러 주세요.";
          return;
        }
        quotes.delete(type);
        button.textContent = label;
        let result;
        for (let i = 0; i < 150; i++) {
          if (!dialog.open || !dialog.isConnected) return;
          result = await api("/jobs/" + jobId);
          if (result.status !== "pending") break;
          notice.textContent = "AI가 만들고 있어요.";
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
        if (!dialog.open || !dialog.isConnected) return;
        if (result.status === "rejected") keys.delete(type);
        if (result.status !== "done") throw Error("restricted");
        if (type === "suggest") {
          notice.textContent = "추천 답변이에요.";
          for (const text of result.suggestions) {
            const p = document.createElement("p");
            p.textContent = text;
            preview.append(p);
          }
          return;
        }
        const audio = type === "voice";
        const res = await fetch("/api/mobile/v1/media/" + encodeURIComponent(result.mediaRef), {
          headers: {
            "X-Contract": "1",
            "X-App-Build": document.documentElement.dataset.build ?? "1",
            "X-App-Id": "ai.areun.mobile",
          },
          cache: "no-store",
          credentials: "same-origin",
          redirect: "error",
        });
        if (
          !res.ok ||
          !(audio ? ["audio/wav", "audio/mpeg"] : ["image/png", "image/webp"]).includes(res.headers.get("content-type"))
        )
          throw Error("restricted");
        const blob = await res.blob();
        if (!dialog.open || !dialog.isConnected) return;
        url = URL.createObjectURL(blob);
        const media = document.createElement(audio ? "audio" : "img");
        media.src = url;
        if (audio) media.controls = true;
        else {
          media.width = 220;
          media.alt = "AI로 만든 장면";
        }
        preview.append(media);
        notice.textContent = audio ? "AI로 합성한 대사예요." : "AI로 만든 장면이에요.";
      } catch (error) {
        if (["stale", "insufficient_balance", "consent_required"].includes(error.message)) {
          quotes.delete(type);
          keys.delete(type);
          button.textContent = label;
        }
        notice.textContent =
          error.message === "insufficient_balance"
            ? "이 기능에 쓸 수 있는 크라운이 부족해요."
            : error.message === "consent_required"
              ? "마이에서 선택한 기능의 AI 전송 동의를 확인해 주세요."
              : "지금은 이 답변의 자료를 열 수 없어요.";
      } finally {
        buttons.forEach((control) => (control.disabled = false));
      }
    };
    dialog.append(button);
    return button;
  });
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "닫기";
  close.onclick = () => dialog.close();
  dialog.append(preview, close);
};
