"use strict";

window.openMedia = function openMedia(dialog, api, roomId, msg) {
  const notice = document.createElement("p");
  const preview = document.createElement("div");
  preview.className = "preview";
  const list = document.createElement("div");
  list.className = "rows";
  const keys = new Map(),
    quotes = new Map();
  let url;
  function clear() {
    if (url) URL.revokeObjectURL(url);
    url = undefined;
    preview.replaceChildren();
  }
  dialog.addEventListener("close", clear, { once: true });
  notice.className = "hint";
  notice.textContent = "누르면 쓸 크라운을 먼저 알려 드려요.";
  notice.setAttribute("role", "status");
  dialog.append(notice);
  function reportImage(blob, ref) {
    const panel = document.createElement("div");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "이미지 신고";
    panel.append(button);
    preview.append(panel);
    button.onclick = async () => {
      const select = document.createElement("select");
      select.setAttribute("aria-label", "이미지 신고 사유");
      for (const [id, label] of Object.entries({
        sexual: "음란·선정적 내용",
        minor_sexual: "미성년자 성적 묘사",
        violence: "폭력·자해 조장",
        hate: "혐오·차별·괴롭힘",
        copyright: "저작권·초상권 침해",
        personal_info: "개인정보 노출",
        spam: "스팸·광고",
      })) {
        const option = document.createElement("option");
        option.value = id;
        option.textContent = label;
        select.append(option);
      }
      const review = document.createElement("button");
      review.type = "button";
      review.className = "primary";
      review.textContent = "신고 내용 확인";
      panel.replaceChildren(select, review);
      review.onclick = async () => {
        review.disabled = true;
        select.disabled = true;
        try {
          const hash = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
          const version = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
          const body = { target: { kind: "image", id: ref, version }, reason: select.value, selectedIds: [] };
          const { previewProof } = await api("/reports/preview", body);
          if (!panel.isConnected || !dialog.open) return;
          const summary = document.createElement("p");
          summary.textContent = "이 이미지 사본과 신고 사유만 전달해요. 대화나 다른 장면은 포함되지 않아요.";
          const confirm = document.createElement("button");
          confirm.type = "button";
          confirm.className = "primary";
          confirm.textContent = "신고 접수";
          panel.replaceChildren(select, summary, confirm);
          confirm.onclick = async () => {
            confirm.disabled = true;
            try {
              const result = await api("/reports", { ...body, previewProof });
              if (!panel.isConnected || !dialog.open) return;
              panel.remove();
              notice.textContent = result.duplicated ? "이미 접수한 이미지예요." : "이미지 신고를 접수했어요.";
            } catch {
              if (panel.isConnected) panel.replaceChildren("다시 확인해 주세요.", button);
            }
          };
        } catch {
          if (panel.isConnected) panel.replaceChildren("다시 확인해 주세요.", button);
        }
      };
    };
  }
  const options = [
    ["scene", "장면 보기"],
    ["voice", "대사 듣기"],
    ["suggest", "답변 추천"],
  ];
  const buttons = options.map(([type, label]) => {
    const button = document.createElement("button");
    button.type = "button";
    // 값을 확인한 항목만 강조하고 오른쪽에 차감액을 보인다.
    const show = (price) => {
      const cost = document.createElement("span");
      cost.textContent = price ?? "";
      button.className = price ? "ready" : "";
      button.replaceChildren(label, cost);
    };
    show();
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
          show(cost ? cost + "크라운 사용" : "무료");
          notice.textContent = cost ? "한 번 더 누르면 크라운을 쓰고 만들어요." : "이번에는 무료예요. 한 번 더 눌러 주세요.";
          return;
        }
        quotes.delete(type);
        show();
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
          notice.textContent = "고른 답변은 입력칸에 넣어 드려요.";
          const options = document.createElement("div");
          options.className = "rows";
          for (const text of result.suggestions) {
            const pick = document.createElement("button");
            pick.type = "button";
            pick.textContent = text;
            pick.onclick = () => {
              dialog.close();
              window.dispatchEvent(new CustomEvent("areun-suggest", { detail: text }));
            };
            options.append(pick);
          }
          preview.append(options);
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
          media.alt = "AI로 만든 장면";
        }
        preview.append(media);
        if (!audio) reportImage(blob, result.mediaRef);
        notice.textContent = audio ? "AI로 합성한 대사예요." : "AI로 만든 장면이에요.";
      } catch (error) {
        if (["stale", "insufficient_balance", "consent_required"].includes(error.message)) {
          quotes.delete(type);
          keys.delete(type);
          show();
        }
        notice.textContent =
          error.message === "insufficient_balance"
            ? "이 기능에 쓸 수 있는 크라운이 부족해요."
            : error.message === "consent_required"
              ? "설정에서 이 기능을 켜 주세요."
              : "지금은 이 답변의 자료를 열 수 없어요.";
      } finally {
        buttons.forEach((control) => (control.disabled = false));
      }
    };
    list.append(button);
    return button;
  });
  dialog.append(list, preview);
};
