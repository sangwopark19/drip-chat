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
    root.replaceChildren(notice, button("뒤로", () => post("NAV_BACK")));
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
      free_reply_gone: "지금은 무료 답변을 쓸 수 없어요. 다시 확인해 주세요.",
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
  async function api(path, body, method = body ? "POST" : "GET", key) {
    if (paused) await paused;
    if (!active || !live()) throw Error("expired");
    const request = send(path, body, method, key);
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
  async function send(path, body, method, key) {
    const finalPosition = path.endsWith("/position") && body?.foreground === false;
    const res = await fetch("/api/mobile/v1" + path, {
      ...(finalPosition ? { keepalive: true } : { signal: lifecycle.signal }),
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
  }
  async function explore() {
    const { items } = await api("/works");
    const query = node("input");
    query.placeholder = "작품 찾기";
    query.type = "search";
    const list = node("div");
    root.replaceChildren(node("h1", "오늘의 이야기"), query, list);
    query.oninput = () => {
      list.replaceChildren();
      for (const w of items.filter((w) => w.title.includes(query.value.trim()))) {
        const card = node("article");
        if (w.coverId) {
          const cover = node("img");
          cover.width = 160;
          cover.alt = w.title + " 표지";
          card.append(cover);
          window.loadCover(cover, "/works/" + w.workId + "/cover/" + w.coverId);
        }
        card.append(node("h2", w.title), node("p", w.description));
        for (const scene of w.scenes)
          card.append(
            button(scene.label + "  ›", async () => {
              const { intent } = await api("/intents", { workId: w.workId, version: w.version, sceneKey: scene.key });
              try {
                post("OPEN_ROOM", { roomId: (await api("/rooms", { intent, mode: "resume" })).roomId });
              } catch (e) {
                if (["expired", "consent_required", "age_required"].includes(e.message)) post("LOGIN", { intent });
                else throw e;
              }
            }),
          );
        card.append(button("댓글과 팔로우", () => window.openCommunity(modal("댓글과 팔로우"), api, w.workId)));
        list.append(card);
      }
      if (!list.children.length) list.append(node("p", "조건에 맞는 일반 작품이 없어요."));
    };
    query.oninput();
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
    const header = node("header"),
      log = node("section"),
      form = node("form"),
      input = node("textarea"),
      submit = node("button", "전송"),
      hint = node("small"),
      perk = node("div", null, "perk");
    // 출석과 무료 답변. 불러오지 못하면 숨기고 기본 답변만 쓴다. choseFree는 이용자가 직접 고른 값이다.
    let perks = null,
      choseFree = false,
      sentFree = false,
      earned = 0,
      shown;
    const count = (value) => value.toLocaleString("ko-KR");
    let data,
      rendered = -1,
      composing = false,
      sending = false,
      writing = false,
      queued = false,
      timeout,
      lastTurn,
      revision = 0;
    const lines = new Map();
    const pending = node("p");
    pending.setAttribute("aria-live", "polite");
    pending.hidden = true;
    input.placeholder = "메시지 입력";
    input.maxLength = 2000;
    submit.type = "submit";
    input.oncompositionstart = () => {
      composing = true;
    };
    input.oncompositionend = () => {
      composing = false;
    };
    perk.hidden = true;
    perk.setAttribute("aria-live", "polite");
    const attend = button("출석", () => window.openAttendance(modal("출석"), perks));
    attend.hidden = true;
    // 대화를 아래까지 내린 상태에서도 거절 이유와 새 값이 보이도록 안내를 입력칸 위에 둔다.
    form.append(notice, perk, input, submit);
    root.replaceChildren(header, hint, log, pending, form);
    function usesFree() {
      const free = perks?.free;
      if (!free || !(data?.base > 0)) return false;
      return free.own ? free.ready && free.left > 0 : choseFree;
    }
    function showPerks() {
      const free = data?.base > 0 ? perks?.free : null;
      const offer = free && (choseFree || (free.ready && free.left > 0));
      const state = JSON.stringify([perks, choseFree, data?.base, earned]);
      // 값이 그대로면 누르는 중인 버튼을 바꾸지 않는다.
      if (shown === state) return;
      shown = state;
      attend.hidden = !perks || (perks.state === "off" && !perks.stamps);
      const rows = [];
      if (earned) rows.push(node("small", "오늘 출석했어요. 보상 " + count(earned) + "크라운을 받았어요.", "earned"));
      if (perks?.state === "ready")
        rows.push(node("small", "오늘 첫 대화를 보내면 출석 보상 " + count(perks.reward) + "크라운을 먼저 드려요."));
      if (offer && free.own) rows.push(node("small", free.name + " 무료 답변 · 오늘 " + free.left + "회 남음"));
      else if (free?.own && perks.state === "done")
        rows.push(node("small", "오늘 무료 답변을 모두 썼어요. 이제 답변 1회에 " + count(data.base) + "크라운이에요."));
      else if (offer) {
        const group = node("div");
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", "답변 고르기");
        for (const [value, label] of [
          [false, "기본 · " + count(data.base) + "크라운"],
          [true, free.name + " 무료 · " + free.left + "회 남음"],
        ]) {
          const option = button(label, () => {
            choseFree = value;
            showPerks();
            describe();
          });
          option.setAttribute("aria-pressed", String(choseFree === value));
          group.append(option);
        }
        rows.push(group);
      }
      perk.replaceChildren(...rows);
      perk.hidden = !rows.length;
    }
    async function loadPerks() {
      perks = await api("/attendance").catch(() => null);
      if (!perks?.free) choseFree = false;
      if (active) showPerks();
    }
    function describe() {
      hint.textContent = data.activeGeneration
        ? "AI가 답변을 쓰고 있어요."
        : data.base === null
          ? "지금은 기존 대화만 읽을 수 있어요."
          : usesFree()
            ? "AI 대화 · " + perks.free.name + " 무료 답변"
            : "AI 대화 · 한 번에 " + data.base + "크라운";
    }
    async function position(foreground = true) {
      if (!data || !active) return;
      if (writing) {
        queued = true;
        return;
      }
      const anchor = [...lines].find(([, n]) => n.getBoundingClientRect().bottom > header.offsetHeight);
      if (!anchor) return;
      writing = true;
      try {
        const offset = Math.round(anchor[1].getBoundingClientRect().top - header.offsetHeight);
        const last = log.lastElementChild;
        const readSeq = last && last.getBoundingClientRect().bottom < form.getBoundingClientRect().top + 5 ? data.seq : 0;
        await api(path + "/position", { messageId: anchor[0], offset, seq: data.seq, readSeq, foreground }, "PUT");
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
      if (version !== revision) return;
      if (!active) return;
      const first = !data;
      data = next;
      const follow = first || document.documentElement.scrollHeight - innerHeight - scrollY < 120;
      if (rendered !== data.seq) {
        rendered = data.seq;
        header.replaceChildren(
          button("‹", async () => {
            await position(false).catch(() => {});
            post("NAV_BACK");
          }),
          node("strong", data.title),
          attend,
          button("설정", () => {
            const d = modal("대화 설정");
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
                button(title + " 차단", async () => {
                  await api("/blocks/" + type + "/" + target, {}, "PUT");
                  d.close();
                  post("NAV_BACK");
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
          }),
        );
        lines.clear();
        log.replaceChildren();
        for (const m of data.messages) {
          const row = node("div", null, m.role);
          row.append(node("p", m.text));
          if (m.role === "assistant")
            row.append(
              button("신고", () => report(m, data.messages)),
              button("장면과 음성", () => window.openMedia(modal("장면과 음성"), api, id, m)),
            );
          if (m.role === "assistant" && m === data.messages.at(-1)) {
            for (const [label, kind] of [
              ["이어 쓰기", "continue"],
              ["다시 생성", "regenerate"],
            ]) {
              row.append(
                button(label, () => {
                  if (data.activeGeneration || sending || data.base === null) return;
                  const confirm = modal(label);
                  confirm.append(
                    node("p", usesFree() ? perks.free.name + " 무료 답변 1회를 사용해요." : "AI 답변에 " + data.base + "크라운을 사용해요."),
                    button("취소", () => confirm.close()),
                    button(
                      label,
                      () => {
                        confirm.close();
                        return sendTurn(kind, kind === "regenerate" ? m.id : undefined);
                      },
                      "primary",
                    ),
                  );
                }),
              );
            }
          }
          log.append(row);
          lines.set(m.id, row);
        }
        const saved = first && data.position;
        if (saved && lines.has(saved.messageId))
          scrollBy(0, lines.get(saved.messageId).getBoundingClientRect().top - header.offsetHeight - saved.offset);
        else if (follow) scrollTo(0, document.body.scrollHeight);
        void position().catch(problem);
      }
      submit.textContent = data.activeGeneration ? "중단" : "전송";
      describe();
      showPerks();
      if (next.activeGeneration && next.activeGeneration === lastTurn) {
        const partial = await api(path + "/turns/" + lastTurn);
        if (!active || version !== revision) return;
        const visible = partial.status === "streaming" && !partial.clear ? partial.text || "" : "";
        if (pending.textContent !== visible) {
          pending.textContent = visible;
          pending.hidden = !visible;
          if (follow && visible) scrollTo(0, document.body.scrollHeight);
        }
      } else {
        pending.hidden = true;
        pending.textContent = "";
      }
      if (lastTurn && !next.activeGeneration) {
        const status = await api(path + "/turns/" + lastTurn);
        if (status.receipt?.free)
          hint.textContent = (status.receipt.free === "returned" ? "답변이 짧게 끊겨 무료 횟수를 돌려드렸어요" : "무료 답변으로 받았어요") + " · AI 대화";
        else if (status.receipt) hint.textContent = "이번 답변 " + status.receipt.net + "크라운 사용 · AI 대화";
        else if (status.status === "failed")
          notice.textContent = status.refunded
            ? "답변을 제공하지 못해 크라운을 돌려드렸어요."
            : "답변을 제공하지 못했어요." + (sentFree ? " 무료 횟수는 돌려드렸어요." : "");
        lastTurn = null;
        // 실패하거나 짧게 끊겨 돌아온 횟수까지 다시 센다.
        void loadPerks();
      }
      if (version === revision) timeout = setTimeout(() => reload().catch(problem), data.activeGeneration ? 500 : 8000);
    }
    form.onsubmit = (event) => {
      event.preventDefault();
      return sendTurn("submit");
    };
    async function sendTurn(kind, target) {
      if (composing || sending || !data || (!data.activeGeneration && data.base === null)) return;
      sending = true;
      input.readOnly = true;
      submit.disabled = true;
      notice.textContent = "";
      earned = 0;
      const before = perks?.state;
      try {
        if (data.activeGeneration)
          await api(path + "/turns/" + data.activeGeneration + "/stop", { generationId: data.activeGeneration });
        else if (kind !== "submit" || input.value.trim()) {
          const key = commandKey(),
            generationId = "g-" + uuid();
          const message = kind === "submit" ? { id: uuid(), text: input.value } : undefined;
          const freeReply = usesFree() || undefined;
          sentFree = !!freeReply;
          try {
            await api(path + "/turns", { generationId, kind, target, contextRev: data.seq, message, freeReply }, "POST", key);
          } catch (e) {
            if (["age_required", "consent_required"].includes(e.message)) {
              post("LOGIN");
              return;
            }
            if (e.message === "temporary" || e instanceof TypeError) await api("/commands/" + key);
            else throw e;
          }
          lastTurn = generationId;
          if (kind === "submit") input.value = "";
          await loadPerks();
        }
        await reload();
      } catch (e) {
        const gone = e.message === "free_reply_gone" && data.base > 0;
        if (gone) choseFree = false;
        else problem(e);
        await loadPerks();
        // 무료로 알고 보냈지만 횟수가 없으면 보내지 않은 채 새 값을 알리고, 이용자가 다시 보낼 때만 차감한다.
        if (gone) {
          describe();
          notice.textContent =
            (perks?.free?.left === 0 ? "오늘 무료 답변을 모두 썼어요." : "지금은 무료 답변을 쓸 수 없어요.") +
            " 지금 다시 보내면 답변 1회에 " + count(data.base) + "크라운이 차감돼요.";
        }
      } finally {
        if (before === "ready" && perks?.state === "done") earned = perks.reward;
        if (active) showPerks();
        sending = false;
        input.readOnly = false;
        submit.disabled = false;
      }
    }
    input.onkeydown = (e) => {
      if (
        e.key === "Enter" &&
        !e.shiftKey &&
        !composing &&
        !e.isComposing &&
        e.keyCode !== 229 &&
        matchMedia("(pointer:fine)").matches
      ) {
        e.preventDefault();
        form.requestSubmit();
      }
    };
    let save;
    addEventListener(
      "scroll",
      () => {
        clearTimeout(save);
        save = setTimeout(() => void position().catch(problem), 180);
      },
      { passive: true },
    );
    onLeave = () => {
      void position(false).catch(() => {});
      clearTimeout(timeout);
    };
    setInterval(() => {
      if (active) void position(!document.hidden).catch(problem);
    }, 15000);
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
    else if (view.screen === "explore") await explore();
    else if (view.screen === "studio") await window.openStudio(root, api);
  }
  addEventListener("pagehide", () => {
    onLeave?.();
    retire();
  });
  for (const target of [window, document]) target.addEventListener("message", (e) => receive(e).catch(problem));
})();
