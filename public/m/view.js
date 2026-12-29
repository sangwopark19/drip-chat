"use strict";
(() => {
  const root = document.querySelector("main"),
    notice = document.getElementById("notice");
  let channel,
    csrf,
    active = false;
  const lifecycle = new AbortController(), pendingCalls = new Set();
  let deadline = 0, renewTimer, expiryTimer, paused, resume, bound, onLeave, exchanging = false;
  const uuid = () => crypto.randomUUID();
  function commandKey() {
    const time = Date.now().toString(16).padStart(12, "0");
    const random = uuid();
    return time.slice(0, 8) + "-" + time.slice(8) + "-7" + random.slice(15);
  }
  function post(type, payload = {}) {
    if (lifecycle.signal.aborted && type !== "NAV_BACK") return;
    window.ReactNativeWebView.postMessage(JSON.stringify({ ...channel, v: 1, type, payload, id: uuid() }));
  }
  // 갱신 중에는 사용자가 입력한 폼을 유지하고 API만 잠시 멈춘다.
  function releaseCalls() {
    resume?.();
    paused = resume = undefined;
  }
  function retire() {
    if (lifecycle.signal.aborted) return;
    active = false;
    csrf = undefined;
    lifecycle.abort();
    clearTimeout(renewTimer);
    clearTimeout(expiryTimer);
    releaseCalls();
    for (const dialog of document.querySelectorAll("dialog")) dialog.close();
    root.replaceChildren(button("뒤로", () => post("NAV_BACK")));
    notice.textContent = "화면을 다시 열어 주세요.";
  }
  function live() {
    if (deadline && Date.now() >= deadline) retire();
    return !lifecycle.signal.aborted;
  }
  function scheduleRenewal(expiresAt) {
    const next = Date.parse(expiresAt);
    const left = next - Date.now();
    if (!Number.isFinite(next) || next <= deadline || left < 1000) throw Error("expired");
    deadline = next;
    clearTimeout(renewTimer);
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(retire, left);
    renewTimer = setTimeout(async () => {
      if (!live()) return;
      paused = new Promise(done => { resume = done; });
      // 이전 쿠키로 시작한 명령의 응답까지 받은 뒤 다음 쿠키와 CSRF를 함께 교환한다.
      await Promise.allSettled(pendingCalls);
      if (live()) post("RENEW_VIEW");
    }, left - Math.min(60000, Math.floor(left / 5)));
  }
  function problem(e) {
    if (!live()) return;
    const errors = {
      insufficient_balance: "크라운이 부족해요.",
      consent_required: "대화와 기억 이용을 먼저 선택해 주세요.",
      age_required: "연령대를 먼저 확인해 주세요.",
      preview_changed: "내용이 바뀌었어요. 다시 확인해 주세요.",
      stale: "내용이 바뀌었어요. 다시 열어 주세요.",
    };
    if (["expired", "expired_ticket", "unavailable", "restricted"].includes(e.message)) {
      retire();
    }
    notice.textContent = errors[e.message] ?? "지금은 이용할 수 없어요. 잠시 후 다시 열어 주세요.";
  }
  function node(tag, text, style) {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (style) n.className = style;
    return n;
  }
  function button(label, click, style) {
    const b = node("button", label, style);
    b.type = "button";
    b.onclick = async () => {
      b.disabled = true;
      notice.textContent = "";
      try {
        await click();
      } catch (e) {
        problem(e);
      } finally {
        b.disabled = false;
      }
    };
    return b;
  }
  async function api(path, body, method = body ? "POST" : "GET", key, signal) {
    if (paused) await paused;
    if (!active || !live()) throw Error("expired");
    const request = send(path, body, method, key, signal);
    pendingCalls.add(request);
    try {
      const result = await request;
      if (!live()) throw Error("expired");
      return result;
    } catch (error) {
      if (error.message === "expired" && !bound?.guest) retire();
      throw error;
    } finally {
      pendingCalls.delete(request);
    }
  }
  async function send(path, body, method, key, signal) {
    const finalPosition = path.endsWith("/position") && body?.foreground === false;
    // 구형 WebView에서도 닫은 화면과 취소한 AI 요청을 함께 중단한다.
    const pending = !finalPosition && signal ? new AbortController() : undefined;
    const abort = () => pending?.abort();
    if (pending) {
      if (signal.aborted || lifecycle.signal.aborted) throw Error("cancelled");
      lifecycle.signal.addEventListener("abort", abort, { once: true });
      signal.addEventListener("abort", abort, { once: true });
    }
    try {
      const res = await fetch("/api/mobile/v1" + path, {
        ...(finalPosition ? { keepalive: true } : { signal: pending?.signal ?? lifecycle.signal }),
        method,
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        headers: {
          "X-App-Build": document.documentElement?.dataset?.build ?? "1",
          "X-App-Id": "ai.areun.mobile",
          "X-Contract": "1",
          "Content-Type": "application/json",
          ...(csrf ? { "X-CSRF": csrf } : {}),
          ...(body ? { "Idempotency-Key": key || uuid() } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const value = await res.json();
      if (!res.ok || value.v !== 1 || !value.data) throw Error(value.error?.code || "temporary");
      return value.data;
    } finally {
      if (pending) {
        lifecycle.signal.removeEventListener("abort", abort);
        signal.removeEventListener("abort", abort);
      }
    }
  }
  let backFromExplore;
  async function explore(data) {
    const { items } = await api("/works");
    if (!active) return;
    window.openExplore(root, {
      items, guest: bound.guest, modern: !!data.landing, ranking: data.landing === "rank",
      registerBack: (fn) => { backFromExplore = fn; },
      state: (detail, ranking) => { if (data.landing) post("EXPLORE", {detail, ranking}); },
      login: () => post("LOGIN"),
      async start(w, sceneKey) {
        notice.textContent = "";
        try {
          const { intent } = await api("/intents", {workId:w.workId, version:w.version, sceneKey});
          if (bound.guest) return post("LOGIN", {intent});
          try {
            post("OPEN_ROOM", {roomId:(await api("/rooms", {intent, mode:"resume"})).roomId});
          } catch (e) {
            if (["expired", "consent_required", "age_required"].includes(e.message)) post("LOGIN", {intent});
            else throw e;
          }
        } catch (error) { problem(error); }
      },
      community(w) {
        if (bound.guest) return post("LOGIN");
        window.openCommunity(modal("댓글과 팔로우"), api, w.workId).catch(problem);
      },
    }, lifecycle.signal);
  }
  function modal(title) {
    const d = node("dialog");
    root.append(d);
    d.append(node("h2", title));
    d.onclose = () => d.remove();
    d.showModal();
    return d;
  }
  function report(msg, messages) {
    const d = modal("답변 신고"),
      picked = new Set(),
      select = node("select");
    for (const [id, name] of Object.entries({
      sexual: "선정적 내용",
      violence: "폭력·자해 조장",
      hate: "혐오·괴롭힘",
      personal_info: "개인정보 노출",
      spam: "스팸·광고",
    })) {
      const o = node("option", name);
      o.value = id;
      select.append(o);
    }
    d.append(node("p", msg.text), select, node("p", "함께 보낼 내용만 직접 선택해 주세요."));
    const pos = messages.indexOf(msg);
    for (const line of messages.slice(Math.max(pos - 2, 0), pos + 3).filter((m) => m !== msg)) {
      const label = node("label"),
        box = node("input");
      box.type = "checkbox";
      label.append(box, line.text);
      box.onchange = () => (box.checked ? picked.add(line.id) : picked.delete(line.id));
      d.append(label);
    }
    d.append(
      button("취소", () => d.close()),
      button("미리보기", async () => {
        const body = {
          target: { kind: "message", id: msg.id, version: msg.version },
          reason: select.value,
          selectedIds: [...picked],
        };
        const { items, previewProof } = await api("/reports/preview", body);
        d.replaceChildren(
          node("h2", "보낼 내용 확인"),
          ...items.map((x) => node("p", x.text)),
          button("취소", () => d.close()),
          button(
            "신고 제출",
            async () => {
              await api("/reports", { ...body, previewProof });
              d.close();
              notice.textContent = "신고를 접수했어요.";
            },
            "primary",
          ),
        );
      }),
    );
  }
  async function room(id) {
    const path = "/rooms/" + id;
    let data,
      sending = false,
      writing = false,
      queued = false,
      timeout,
      save,
      lastTurn,
      revision = 0,
      pending = "",
      receipt = "";
    // 출석과 무료 답변. 불러오지 못하면 숨기고 기본 답변만 쓴다. choseFree는 이용자가 직접 고른 값이다.
    let perks = null,
      choseFree = false,
      sentFree = false,
      earned = 0;
    const count = (value) => value.toLocaleString("ko-KR");
    const container = node("div");
    root.setAttribute("data-surface", "room");
    container.setAttribute("data-areun-room", "");
    root.replaceChildren(container);
    const view = window.areunRoom.mount(container, {
      async back() {
        await position(false).catch(() => {});
        post("NAV_BACK");
      },
      panel: (open) => post("PANEL", {open}),
      work: () => api("/works/" + data.workId),
      community: () => window.openCommunity(modal("댓글과 팔로우"), api, data.workId).catch(problem),
      settings() {
        const d = modal("메모리북과 이용 관리");
        d.className = "room-options";
        d.append(node("p", data.memory || "저장된 기억이 없어요."));
        const pass = data.memoryPlus;
        if (pass) {
          const status = pass.active ? (pass.enabled ? "켜짐" : "꺼짐") : "이용권 필요";
          d.append(node("strong", "메모리+ · " + status));
          d.append(node("p", "이 방에서 최근 20개 메시지보다 오래된 대화 중 관련 내용 최대 5개를 함께 기억해요. 앱에서는 추가 크라운이 들지 않아요."));
          if (pass.active || pass.enabled) {
            d.append(node("p", "켜기와 끄기는 웹에도 적용돼요." +
              (pass.webExtra ? " 현재 웹 설정에서는 켜면 웹 답변마다 " + pass.webExtra + "크라운이 추가돼요." : "")));
            d.append(button(pass.enabled ? "세부기억 끄기" : "세부기억 켜기", async () => {
              d.close();
              await api(path + "/memory", {enabled: !pass.enabled, webExtra: pass.webExtra}, "PUT");
              await reload();
              notice.textContent = pass.enabled ? "세부기억을 껐어요." : "세부기억을 켰어요.";
            }));
          }
        }
        for (const [type, target, title] of [
          ["character", data.workId, "작품"],
          ["user", data.creatorId, "제작자"],
        ]) {
          d.append(
            button(title + " 차단", () => {
              const confirm = modal(title + " 차단");
              confirm.append(node("p","이 작품과 관련 대화를 숨길까요? 마이에서 차단을 해제할 수 있어요."),
                button("취소", () => confirm.close()),
                button("차단하기", async () => {
                  await api("/blocks/" + type + "/" + target, {}, "PUT");
                  confirm.close();
                  d.close();
                  post("NAV_BACK");
                }, "primary"));
            }),
          );
        }
        d.append(
          button("댓글과 팔로우", () => {
            d.close();
            return window.openCommunity(modal("댓글과 팔로우"), api, data.workId);
          }),
          button("닫기", () => d.close()),
        );
      },
      media(messageId) {
        const message = data.messages.find(m => m.id === messageId);
        if (message) window.openMedia(modal("장면과 음성"), api, id, message);
      },
      report(messageId) {
        const message = data.messages.find(m => m.id === messageId);
        if (message) report(message, data.messages);
      },
      confirm(kind, target) {
        if (data.activeGeneration || sending || data.base === null) return;
        const label = kind === "continue" ? "이어 쓰기" : "다시 생성";
        const confirm = modal(label);
        const { base, seq } = data;
        const free = usesFree();
        confirm.append(
          node("p", free ? perks.free.name + " 무료 답변 1회를 사용해요." : "AI 답변에 " + base + "크라운을 사용해요."),
          button("취소", () => confirm.close()),
          button(label, () => {
            confirm.close();
            if (data.base !== base || data.seq !== seq || usesFree() !== free) throw Error("stale");
            return sendTurn(kind, target);
          }, "primary"),
        );
      },
      submit: (text) => sendTurn("submit", undefined, text),
      stop: () => sendTurn("stop"),
      attendance: () => window.openAttendance(modal("출석"), perks),
      chooseFree(value) {
        choseFree = value;
        render();
      },
    });
    backFromExplore = () => view.back();
    function usesFree() {
      const free = perks?.free;
      if (!free || !(data?.base > 0)) return false;
      return free.own ? free.ready && free.left > 0 : choseFree;
    }
    async function loadPerks() {
      perks = await api("/attendance").catch(() => null);
      if (!perks?.free) choseFree = false;
      render();
    }
    function render() {
      if (active && data) view.render({ data, pending, receipt, sending, perks, earned, free: usesFree() });
    }
    async function position(foreground = true) {
      if (!data || !active) return;
      if (writing) {
        queued = true;
        return;
      }
      const anchor = view.position(data.seq);
      if (!anchor) return;
      writing = true;
      try {
        await api(path + "/position", { ...anchor, foreground }, "PUT");
      } finally {
        writing = false;
        if (queued) {
          queued = false;
          void position().catch(problem);
        }
      }
    }
    async function reload() {
      clearTimeout(timeout);
      const version = ++revision;
      const next = await api(path);
      if (version !== revision || !active) return;
      const first = !data;
      const changed = !data || data.seq !== next.seq;
      const follow = first || document.documentElement.scrollHeight - innerHeight - scrollY < 120;
      if (next.activeGeneration !== data?.activeGeneration) pending = "";
      if (changed) receipt = "";
      data = next;
      render();
      if (changed) {
        if (!(first && data.position && view.restore(data.position)) && follow && (!first || data.messages.length)) scrollTo(0, document.body.scrollHeight);
        void position().catch(problem);
      }
      if (next.activeGeneration && next.activeGeneration === lastTurn) {
        const partial = await api(path + "/turns/" + lastTurn);
        if (!active || version !== revision) return;
        const visible = partial.status === "streaming" && !partial.clear ? partial.text || "" : "";
        if (pending !== visible) {
          pending = visible;
          render();
          if (follow && visible) scrollTo(0, document.body.scrollHeight);
        }
      }
      if (lastTurn && !next.activeGeneration) {
        const status = await api(path + "/turns/" + lastTurn);
        if (!active || version !== revision) return;
        if (status.receipt?.free)
          receipt = status.receipt.free === "returned" ? "답변이 짧게 끊겨 무료 횟수를 돌려드렸어요" : "무료 답변으로 받았어요";
        else if (status.receipt) receipt = "이번 답변 " + status.receipt.net + "크라운 사용";
        else if (status.status === "failed")
          notice.textContent = status.refunded
            ? "답변을 제공하지 못해 크라운을 돌려드렸어요."
            : "답변을 제공하지 못했어요." + (sentFree ? " 무료 횟수는 돌려드렸어요." : "");
        lastTurn = null;
        render();
        // 실패하거나 짧게 끊겨 돌아온 횟수까지 다시 센다.
        void loadPerks();
      }
      if (version === revision) timeout = setTimeout(() => reload().catch(problem), data.activeGeneration ? 500 : 8000);
    }
    async function sendTurn(kind, target, text) {
      const stop = kind === "stop";
      if (!active || sending || !data || !!data.activeGeneration !== stop || (!stop && data.base === null)) return false;
      if (kind === "submit" && (!text?.trim() || text.length > 2000)) return false;
      sending = true;
      notice.textContent = "";
      earned = 0;
      const before = perks?.state;
      render();
      let accepted = false;
      try {
        if (stop) {
          await api(path + "/turns/" + data.activeGeneration + "/stop", { generationId: data.activeGeneration });
        } else {
          const key = commandKey(),
            generationId = "g-" + uuid();
          const message = kind === "submit" ? { id: uuid(), text } : undefined;
          const freeReply = usesFree() || undefined;
          sentFree = !!freeReply;
          try {
            await api(path + "/turns", { generationId, kind, target, contextRev: data.seq, message, freeReply }, "POST", key);
          } catch (e) {
            if (["age_required", "consent_required"].includes(e.message)) {
              post("LOGIN");
              return false;
            }
            if (e.message === "temporary" || e instanceof TypeError) await api("/commands/" + key);
            else throw e;
          }
          lastTurn = generationId;
          accepted = true;
          await loadPerks();
        }
        await reload();
      } catch (e) {
        const gone = e.message === "free_reply_gone" && data.base > 0;
        if (gone) {
          choseFree = false;
          receipt = "";
        } else problem(e);
        await loadPerks();
        // 무료로 알고 보냈지만 횟수가 없으면 보내지 않은 채 새 값을 알리고, 이용자가 다시 보낼 때만 차감한다.
        if (gone && active)
          notice.textContent =
            (perks?.free?.left === 0 ? "오늘 무료 답변을 모두 썼어요." : "지금은 무료 답변을 쓸 수 없어요.") +
            " 지금 다시 보내면 답변 1회에 " + count(data.base) + "크라운이 차감돼요.";
      } finally {
        if (before === "ready" && perks?.state === "done") earned = perks.reward;
        sending = false;
        render();
      }
      return accepted;
    }
    addEventListener(
      "scroll",
      () => {
        clearTimeout(save);
        save = setTimeout(() => void position().catch(problem), 180);
      },
      { passive: true, signal: lifecycle.signal },
    );
    onLeave = () => {
      void position(false).catch(() => {});
      clearTimeout(timeout);
    };
    const heartbeat = setInterval(() => {
      if (active) void position(!document.hidden).catch(problem);
    }, 15000);
    lifecycle.signal.addEventListener("abort", () => {
      clearTimeout(save);
      clearTimeout(timeout);
      clearInterval(heartbeat);
      view.unmount();
    }, { once: true });
    await reload();
    void loadPerks();
  }
  async function receive(event) {
    if (!live() || window !== window.top || typeof event.data !== "string" || event.data.length > 8192) return;
    const data = JSON.parse(event.data);
    if (!channel && data.type === "HELLO") {
      channel = { epoch: data.epoch, nonce: data.nonce };
      post("READY", { version: 1 });
      return;
    }
    if (!channel || channel.nonce !== data.nonce || channel.epoch !== data.epoch) return;
    if (data.type === "BACK" && active) return backFromExplore?.();
    if (data.type === "PAUSE") {
      onLeave?.();
      return retire();
    }
    const renew = data.type === "RENEW";
    if (exchanging || (renew ? !paused : active || data.type !== "INIT")) return;
    exchanging = true;
    let view;
    try {
      view = await send("/views/redeem", { nonce: channel.nonce, ticket: data.ticket }, "POST");
      if (!live()) return;
      if (!view.csrf || !Number.isInteger(view.epoch) || view.epoch !== data.sessionEpoch) return retire();
      if (renew && (view.screen !== bound.screen || view.params?.roomId !== bound.roomId ||
          bound.guest !== data.guest || (!bound.guest && view.epoch !== bound.epoch))) return retire();
      if (data.guest && view.screen !== "explore") return retire();
      bound = { screen: view.screen, roomId: view.params?.roomId, epoch: view.epoch, guest: data.guest };
      scheduleRenewal(view.expiresAt);
      csrf = view.csrf;
      active = true;
      releaseCalls();
    } catch {
      return retire();
    } finally {
      exchanging = false;
    }
    if (renew) return;
    if (view.screen === "room") await room(view.params.roomId);
    else if (view.screen === "explore") await explore(data);
    else if (view.screen === "studio") await window.openStudio(root, api, lifecycle.signal);
  }
  addEventListener("pagehide", () => {
    onLeave?.();
    retire();
  });
  for (const target of [window, document]) target.addEventListener("message", (e) => receive(e).catch(problem));
})();
