"use strict";
(() => {
  const root = document.querySelector("main"),
    notice = document.getElementById("notice");
  let channel,
    csrf,
    active = false;
  // iOS 앱은 AI 전송 동의를 받아야 하므로 동의 화면으로 보낸다. Android는 묻지 않고, 끈 기능을 설정에서 켜도록 알린다.
  const setup = ["age_required", ...(/Android/.test(navigator.userAgent) ? [] : ["consent_required"])];
  const lifecycle = new AbortController(), pendingCalls = new Set();
  let deadline = 0, renewTimer, expiryTimer, paused, resume, bound, onLeave, exchanging = false;
  const uuid = () => crypto.randomUUID();
  function commandKey() {
    const time = Date.now().toString(16).padStart(12, "0");
    const random = uuid();
    return time.slice(0, 8) + "-" + time.slice(8) + "-7" + random.slice(15);
  }
  function post(type, payload = {}) {
    if (lifecycle.signal.aborted && !["NAV_BACK", "PAINTED", "SHADE"].includes(type)) return;
    window.ReactNativeWebView.postMessage(JSON.stringify({ ...channel, v: 1, type, payload, id: uuid() }));
  }
  // iOS는 키보드가 떠도 문서 높이가 줄지 않고 위로 밀린다. 웹 대화방처럼 보이는 영역의 자리와 높이를 CSS에 알려 머리와 입력칸을 맞춘다.
  // 앱의 웹뷰에서는 innerHeight도 함께 줄어 줄지 않는 문서 높이와 비교한다.
  const seen = window.visualViewport;
  let fitted = 0;
  function fit() {
    const page = document.documentElement, full = page.clientHeight, top = Math.max(0, seen.offsetTop);
    const keyboard = seen.scale === 1 && full - seen.height > 80;
    page.toggleAttribute("data-typing", keyboard);
    for (const [name, value] of [["top", top], ["height", seen.height], ["bottom", Math.max(0, full - top - seen.height)]])
      page.style.setProperty("--view-" + name, keyboard ? value + "px" : "");
    // 키보드만큼 창이 줄면 쓰던 칸이 창 아래로 숨는다. 높이가 바뀔 때만 맞춰 이용자가 직접 넘긴 자리는 건드리지 않는다.
    if (keyboard && fitted !== seen.height && document.activeElement?.matches("dialog :is(input,textarea)"))
      document.activeElement.scrollIntoView({ block: "nearest" });
    fitted = seen.height;
  }
  seen?.addEventListener("resize", fit);
  seen?.addEventListener("scroll", fit);
  // 창이나 안쪽 화면(검색·작품 편집)이 열리고 닫히는 것을 앱에 알린다. 그동안 기기의 뒤로 가기는 화면을 나가지 않고 안쪽부터 닫는다.
  let paneled = false, shaded = false, layered = false;
  function panel(open) {
    paneled = open;
    post("PANEL", {open: paneled || shaded || layered});
  }
  new MutationObserver(() => {
    const dialog = document.querySelector("dialog[open]");
    const layer = !!document.querySelector(':is([role="dialog"],[role="alertdialog"])[data-state="open"]');
    if (!channel || (shaded === !!dialog && layered === layer)) return;
    layered = layer;
    if (shaded !== !!dialog) {
      shaded = !!dialog;
      post("SHADE", {top: shaded, bottom: shaded && !dialog.classList.contains("sheet")});
    }
    panel(paneled);
  }).observe(document.body, {subtree: true, childList: true, attributeFilter: ["open"]});
  // 앱의 이용권은 한 화면만 쓴다. 다른 화면이 열린 동안 새 요청을 멈추고, 앱이 RENEW로 새 이용권을 주면 이어 간다.
  function sleep() {
    clearTimeout(renewTimer);
    paused ??= new Promise(done => { resume = done; });
  }
  window.viewPause = () => paused;
  // 갱신 중에는 사용자가 입력한 폼을 유지하고 API만 잠시 멈춘다.
  function releaseCalls() {
    resume?.();
    paused = resume = undefined;
  }
  function retire() {
    if (lifecycle.signal.aborted) return;
    active = false;
    csrf = undefined;
    // 멈춘 화면은 BACK을 처리하지 못한다. 앱이 바로 나갈 수 있게 먼저 닫혔다고 알린다.
    if (paneled || shaded || layered) post("PANEL", {open: false});
    lifecycle.abort();
    clearTimeout(renewTimer);
    clearTimeout(expiryTimer);
    releaseCalls();
    for (const dialog of document.querySelectorAll("dialog")) dialog.close();
    stopped("돌아가기", () => post("NAV_BACK"));
    notice.textContent = "화면을 다시 열어 주세요.";
  }
  /** 내용을 더 보일 수 없을 때 안내(notice) 아래에 다음 행동 하나만 남긴다. */
  function stopped(label, next) {
    root.removeAttribute("data-surface");
    const panel = node("div", "", "stopped");
    panel.append(button(label, next));
    root.replaceChildren(panel);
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
      consent_required: "설정에서 ‘대화와 기억’을 켜 주세요.",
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
      // 잠든 사이 이용권이 다른 화면으로 넘어간 조회는 깨어난 뒤 다시 읽는다.
      if (error.message === "expired" && paused && method === "GET" && live()) return api(path, body, method, key, signal);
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
  let stepBack, landExplore;
  async function explore(data) {
    const { items } = await api("/works");
    if (!active) return;
    window.openExplore(root, {
      items, guest: bound.guest, modern: !!data.landing, ranking: data.landing === "rank",
      registerBack: (fn) => { stepBack = fn; },
      registerLand: (fn) => { landExplore = fn; },
      reload: async () => (await api("/works")).items,
      state: (detail, ranking, nested) => {
        if (!data.landing) return;
        post("EXPLORE", {detail, ranking});
        panel(nested);
      },
      login: () => post("LOGIN"),
      // 알림함은 네이티브 화면이다. 종 버튼을 아는 앱(data-shell)의 회원에게만 준다.
      inbox: document.documentElement.dataset.shell === "2" && !bound.guest ? () => post("INBOX") : undefined,
      async start(w, sceneKey, fresh) {
        notice.textContent = "";
        try {
          const { intent } = await api("/intents", {workId:w.workId, version:w.version, sceneKey});
          if (bound.guest) return post("LOGIN", {intent});
          try {
            post("OPEN_ROOM", {roomId:(await api("/rooms", {intent, mode:fresh ? "new" : "resume"})).roomId});
            return true;
          } catch (e) {
            if (["expired", ...setup].includes(e.message)) post("LOGIN", {intent});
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
  /** 내용을 고르는 창은 아래에서 올라오고("sheet"), 한 번 더 확인하는 창("")은 가운데에 뜬다. */
  function modal(title, style = "sheet") {
    const d = node("dialog", "", style);
    d.tabIndex = -1;
    d.setAttribute("aria-label", title);
    root.append(d);
    const head = node("header"), close = button("", () => d.close(), "close");
    close.setAttribute("aria-label", "닫기");
    head.append(node("h2", title), close);
    d.append(head);
    d.onclose = () => d.remove();
    d.showModal();
    // 닫기 버튼에 초점 테두리가 뜨지 않게 창 자체를 읽게 한다.
    d.focus();
    return d;
  }
  /** 취소와 실행 한 쌍. 실행 버튼을 오른쪽에 둔다. */
  function choices(d, label, run, style = "primary") {
    const row = node("div", "", "actions");
    row.append(button("취소", () => d.close()), button(label, run, style));
    return row;
  }
  function choice(type, text) {
    const label = node("label", "", "choice"), box = node("input");
    box.type = type;
    label.append(box, node("span", text));
    return [label, box];
  }
  function report(msg, messages, title) {
    const d = modal("답변 신고"),
      picked = new Set(),
      plain = (m) => window.areunRoom.plain(m.text, title, m.role);
    let reason;
    d.append(node("blockquote", plain(msg)));
    for (const [id, name] of Object.entries({
      sexual: "선정적 내용",
      violence: "폭력·자해 조장",
      hate: "혐오·괴롭힘",
      personal_info: "개인정보 노출",
      spam: "스팸·광고",
    })) {
      const [label, radio] = choice("radio", name);
      radio.name = "reason";
      radio.onchange = () => {
        reason = id;
        next.disabled = false;
      };
      d.append(label);
    }
    const pos = messages.indexOf(msg);
    const around = messages.slice(Math.max(pos - 2, 0), pos + 3).filter((m) => m !== msg);
    if (around.length) d.append(node("h3", "함께 보낼 대화 (선택)"));
    for (const line of around) {
      const [label, box] = choice("checkbox", plain(line));
      box.onchange = () => (box.checked ? picked.add(line.id) : picked.delete(line.id));
      d.append(label);
    }
    const row = choices(d, "다음", async () => {
      const body = {
        target: { kind: "message", id: msg.id, version: msg.version },
        reason,
        selectedIds: [...picked],
      };
      const { items, previewProof } = await api("/reports/preview", body);
      const review = modal("보낼 내용 확인");
      review.append(
        node("p", "아래 대화와 사유만 신고 담당자에게 전달해요.", "hint"),
        ...items.map((x) => node("blockquote", plain(x))),
        choices(review, "신고하기", async () => {
          await api("/reports", { ...body, previewProof });
          review.close();
          d.close();
          notice.textContent = "신고를 접수했어요.";
        }),
      );
    });
    const next = row.lastChild;
    next.disabled = true;
    d.append(row);
  }
  async function room(id, size) {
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
    // 서버는 답변이 끝날 때 보낸 글을 함께 저장한다. 그동안 보여 줄 내 글과, 다시 생성하는 동안 가릴 이전 답변이다.
    let sent = null,
      replacing = null;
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
      panel,
      work: () => api("/works/" + data.workId),
      community: () => window.openCommunity(modal("댓글과 팔로우"), api, data.workId).catch(problem),
      memory() {
        const d = modal("메모리북");
        d.append(data.memory ? node("blockquote", data.memory) : node("p", "대화가 쌓이면 중요한 내용을 여기에 정리해요.", "hint"));
        const pass = data.memoryPlus;
        if (!pass) return;
        const status = pass.active ? (pass.enabled ? "켜짐" : "꺼짐") : "이용권 필요";
        d.append(node("h3", "메모리+ · " + status));
        d.append(node("p", "이 방에서 최근 20개 메시지보다 오래된 대화 중 관련 내용 최대 5개를 함께 기억해요. 앱에서는 추가 크라운이 들지 않아요.", "hint"));
        if (!pass.active && !pass.enabled) return;
        d.append(node("p", "켜기와 끄기는 웹에도 적용돼요." +
          (pass.webExtra ? " 현재 웹 설정에서는 켜면 웹 답변마다 " + pass.webExtra + "크라운이 추가돼요." : ""), "hint"));
        const row = node("div", "", "actions");
        row.append(button(pass.enabled ? "세부기억 끄기" : "세부기억 켜기", async () => {
          d.close();
          await api(path + "/memory", {enabled: !pass.enabled, webExtra: pass.webExtra}, "PUT");
          await reload();
          notice.textContent = pass.enabled ? "세부기억을 껐어요." : "세부기억을 켰어요.";
        }, pass.enabled ? "" : "primary"));
        d.append(row);
      },
      block(type) {
        const title = type === "user" ? "제작자" : "작품";
        const d = modal(title + " 차단", "");
        d.append(
          node("p", (type === "user" ? "이 제작자의 작품과" : "이 작품과") + " 관련 대화를 숨길까요? 마이에서 차단을 해제할 수 있어요."),
          choices(d, "차단하기", async () => {
            await api("/blocks/" + type + "/" + (type === "user" ? data.creatorId : data.workId), {}, "PUT");
            d.close();
            post("NAV_BACK");
          }, "danger"),
        );
      },
      media(messageId) {
        const message = data.messages.find(m => m.id === messageId);
        if (message) window.openMedia(modal("장면과 음성"), api, id, message);
      },
      report(messageId) {
        const message = data.messages.find(m => m.id === messageId);
        if (message) report(message, data.messages, data.title);
      },
      confirm(kind, target) {
        if (data.activeGeneration || sending || data.base === null) return;
        const label = kind === "continue" ? "이어 쓰기" : "다시 생성";
        const confirm = modal(label, "");
        const { base, seq } = data;
        const free = usesFree();
        confirm.append(
          node("p", free ? perks.free.name + " 무료 답변 1회를 사용해요." : "AI 답변에 " + base + "크라운을 사용해요."),
          choices(confirm, label, () => {
            confirm.close();
            if (data.base !== base || data.seq !== seq || usesFree() !== free) throw Error("stale");
            return sendTurn(kind, target);
          }),
        );
      },
      submit: (text) => sendTurn("submit", undefined, text),
      stop: () => sendTurn("stop"),
      textSize: (size) => post("TEXT_SIZE", { size }),
      attendance: () => window.openAttendance(modal("출석"), perks),
      chooseFree(value) {
        choseFree = value;
        render();
      },
    }, size);
    stepBack = () => view.back();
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
      if (active && data) view.render({ data, pending, sent, replacing, receipt, sending, perks, earned, free: usesFree() });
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
        // 보내기 직전에 읽던 목록이 늦게 온 경우다. 답변은 아직 쓰는 중이므로 곧 다시 읽는다.
        if (status.status === "streaming") {
          timeout = setTimeout(() => reload().catch(problem), 500);
          return;
        }
        if (status.receipt?.free)
          receipt = status.receipt.free === "returned" ? "답변이 짧게 끊겨 무료 횟수를 돌려드렸어요" : "무료 답변으로 받았어요";
        else if (status.receipt) receipt = "이번 답변 " + status.receipt.net + "크라운 사용";
        else if (status.status === "failed") {
          if (sent) dispatchEvent(new CustomEvent("areun-draft", { detail: sent.text }));
          notice.textContent = status.refunded
            ? "답변을 제공하지 못해 크라운을 돌려드렸어요."
            : "답변을 제공하지 못했어요." + (sentFree ? " 무료 횟수는 돌려드렸어요." : "");
        }
        lastTurn = sent = replacing = null;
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
      const message = kind === "submit" ? { id: uuid(), text } : undefined;
      if (!stop) {
        sent = message ?? null;
        replacing = kind === "regenerate" ? target : null;
      }
      render();
      if (!stop) scrollTo(0, document.body.scrollHeight);
      let accepted = false;
      try {
        if (stop) {
          await api(path + "/turns/" + data.activeGeneration + "/stop", { generationId: data.activeGeneration });
        } else {
          const key = commandKey(),
            generationId = "g-" + uuid();
          const freeReply = usesFree() || undefined;
          sentFree = !!freeReply;
          try {
            await api(path + "/turns", { generationId, kind, target, contextRev: data.seq, message, freeReply }, "POST", key);
          } catch (e) {
            if (setup.includes(e.message)) {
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
        if (!stop && !accepted) sent = replacing = null;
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
    // 앱에서 화면 테마를 바꾸면 열려 있는 문서도 바로 따라간다. 테마를 고를 수 있는 앱의 문서(data-shell)만 받는다.
    if (data.type === "THEME") {
      const page = document.documentElement;
      if (!page.dataset.shell || !["dark", "light"].includes(data.theme)) return;
      page.classList.toggle("dark", data.theme === "dark");
      page.classList.toggle("light", data.theme === "light");
      return;
    }
    if (data.type === "BACK" && active) return stepBack?.();
    if (data.type === "LAND" && active) return landExplore?.(data.landing === "rank");
    if (data.type === "PAUSE") {
      onLeave?.();
      return retire();
    }
    if (data.type === "SLEEP") return active ? sleep() : undefined;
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
    await show(view, data);
  }
  async function show(view, data) {
    try {
      if (view.screen === "room") await room(view.params.roomId, data.size);
      else if (view.screen === "explore") await explore(data);
      else if (view.screen === "studio") await window.openStudio(root, api, lifecycle.signal, {
        panel, registerBack: (fn) => { stepBack = fn; },
      });
    } catch (error) {
      problem(error);
      if (!live()) return;
      const reason = notice.textContent;
      if (view.screen === "explore") stopped("다시 시도", () => show(view, data));
      else retire();
      notice.textContent = reason;
    } finally {
      // 앱이 덮어 둔 뼈대는 내용이나 오류 안내가 실제로 그려진 뒤에 걷는다.
      requestAnimationFrame(() => requestAnimationFrame(() => post("PAINTED")));
    }
  }
  addEventListener("pagehide", () => {
    onLeave?.();
    retire();
  });
  for (const target of [window, document]) target.addEventListener("message", (e) => receive(e).catch(problem));
})();
