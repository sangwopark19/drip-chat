"use strict";
window.openCommunity = async function openCommunity(dialog, api, workId) {
  const root = "/works/" + workId;
  const node = (tag, text) => {
    const item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    return item;
  };
  const title = node("h2", "댓글과 팔로우"),
    close = node("button", "닫기"),
    status = node("p", "댓글을 불러오고 있어요.");
  const list = node("div"),
    controls = node("div"),
    editor = node("div");
  status.setAttribute("role", "status");
  close.type = "button";
  close.onclick = () => dialog.close();
  dialog.replaceChildren(title, close, controls, status, list, editor);
  let busy = false,
    composing = false,
    parentId,
    choice;
  const input = node("textarea"),
    submit = node("button", "댓글 등록"),
    clear = node("button", "답글 취소");
  input.placeholder = "댓글을 입력하세요";
  input.setAttribute("aria-label", "공개 댓글");
  input.maxLength = 500;
  input.oncompositionstart = () => {
    composing = true;
  };
  input.oncompositionend = () => {
    composing = false;
  };
  const target = node("small");
  function reply(row) {
    parentId = row?.id;
    target.textContent = row ? "답글을 남길 댓글 · " + row.content.slice(0, 36) : "공개 댓글 · 500자까지";
    clear.hidden = !row;
  }
  clear.onclick = () => reply();
  function button(label, fn) {
    const b = node("button", label);
    b.type = "button";
    b.onclick = fn;
    return b;
  }
  async function run(fn) {
    if (busy || !dialog.open) return;
    busy = true;
    submit.disabled = true;
    input.disabled = true;
    try {
      await fn();
    } catch (err) {
      if (!dialog.open) return;
      if (["expired", "restricted", "unavailable", "stale"].includes(err.message)) {
        dialog.replaceChildren(close, status);
        status.textContent =
          err.message === "expired" ? "로그인 후 이용해 주세요." : "지금은 볼 수 없는 작품이에요. 다시 열어 주세요.";
        return;
      }
      status.textContent =
        {
          age_required: "연령을 확인한 뒤 댓글을 남겨 주세요.",
          unsafe_content: "댓글 내용을 수정해 주세요.",
          rate_limited: "댓글을 잠시 후에 다시 남겨 주세요.",
          key_conflict: "작성 내용을 다시 확인해 주세요.",
        }[err.message] || "처리 결과를 확인할 수 없어요. 다시 시도해 주세요.";
    } finally {
      busy = false;
      submit.disabled = false;
      input.disabled = false;
    }
  }
  async function load() {
    const data = await api(root + "/comments");
    if (!dialog.open) return;
    controls.replaceChildren();
    function report(kind, label, row) {
      const pane = node("div"),
        reason = node("select"),
        detail = node("textarea");
      reason.setAttribute("aria-label", "신고 사유");
      for (const [value, text] of Object.entries({
        minor_sexual: "미성년자 성적 묘사",
        sexual: "음란·선정적 내용",
        violence: "폭력·자해 조장",
        hate: "혐오·차별·괴롭힘",
        copyright: "저작권·초상권 침해",
        personal_info: "개인정보 노출",
        spam: "스팸·광고",
        other: "기타",
      })) {
        const option = node("option", text);
        option.value = value;
        reason.append(option);
      }
      detail.maxLength = 500;
      detail.placeholder = "설명 (기타 선택 시 필수)";
      pane.append(
        node("h2", label + " 신고"),
        reason,
        detail,
        button("취소", () => pane.remove()),
        button("신고 접수", () =>
          run(async () => {
            if (reason.value === "other" && !detail.value.trim()) {
              status.textContent = "기타 사유를 적어 주세요.";
              return;
            }
            const res = await api(root + "/reports", {
              kind,
              version: data.version,
              commentId: row?.id,
              content: row?.content,
              reason: reason.value,
              detail: detail.value.trim(),
            });
            pane.remove();
            status.textContent = res.duplicated ? "이미 접수한 신고예요." : "신고를 접수했어요.";
          }),
        ),
      );
      controls.replaceChildren(...[...controls.children].filter((el) => el.tagName === "BUTTON"), pane);
      reason.focus();
    }
    if (data.canReport)
      controls.append(
        button("작품 신고", () => report("character", "작품")),
        button("제작자 신고", () => report("creator", "제작자")),
      );
    if (data.canFollow) {
      const toggle = node("button");
      let following = data.following;
      const label = () => {
        toggle.textContent = following ? "제작자 팔로우 해제" : "제작자 팔로우";
      };
      toggle.onclick = () =>
        run(async () => {
          const next = await api(
            root + "/follow",
            following ? undefined : { version: data.version },
            following ? "DELETE" : "PUT",
          );
          following = next.following;
          label();
          status.textContent = following
            ? "팔로우했어요. 신작 알림은 설정에서 별도로 선택해 주세요."
            : "팔로우를 해제했어요.";
        });
      label();
      controls.append(toggle);
    }
    list.replaceChildren();
    status.textContent = data.items.length ? "" : "첫 댓글을 남겨 보세요.";
    for (const row of data.items) {
      const item = node("article");
      const author = row.mine ? "나" : row.creator ? "제작자" : "독자";
      item.append(
        node(
          "small",
          (row.parentId ? "↳ " : "") + author + " · " + new Date(row.createdAt).toLocaleDateString("ko-KR"),
        ),
        node("p", row.content),
      );
      if (data.canComment && !row.parentId)
        item.append(
          button("답글", () => {
            if (!busy) {
              reply(row);
              input.focus();
            }
          }),
        );
      if (!row.mine)
        item.append(
          button("댓글 신고", () => report("comment", "댓글", row)),
          button("사용자 신고", () => report("commenter", "사용자", row)),
          button("사용자 차단", () =>
            run(async () => {
              await api(root + "/reports", {
                version: data.version,
                kind: "block",
                commentId: row.id,
                content: row.content,
              });
              reply();
              await load();
              status.textContent = "사용자를 차단했어요.";
            }),
          ),
        );
      list.append(item);
    }
    if (!data.canComment) {
      editor.replaceChildren(node("p", "연령 확인 후 만 15세부터 댓글을 남길 수 있어요."));
      return;
    }
    reply();
    editor.replaceChildren(target, input, clear, submit);
    submit.onclick = () =>
      run(async () => {
        const content = input.value.trim();
        if (!content || composing) return;
        const draft = { content, version: data.version, parentId };
        const body = JSON.stringify(draft);
        if (!choice || choice.body !== body) choice = { body, key: crypto.randomUUID() };
        const result = await api(root + "/comments", draft, "POST", choice.key);
        if (!dialog.open) return;
        choice = undefined;
        input.value = "";
        await load();
        status.textContent = result.duplicate ? "등록한 댓글을 확인했어요." : "댓글을 등록했어요.";
      });
  }
  await run(load);
};
