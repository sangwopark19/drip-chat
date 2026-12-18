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

window.openStudio = async function openStudio(root, api) {
  const page = document.createElement("div");
  root.replaceChildren(page);
  const element = (tag, text, parent = page) => {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  };
  const button = (label, onClick, parent) => {
    const b = element("button", label, parent);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  };
  const explain = (error) =>
    ({
      unchanged: "수정한 내용이 없어요.",
      stale: "다른 곳에서 수정했어요. 목록에서 최신 내용을 다시 열어 주세요.",
      identity_required: "제작자 본인확인이 필요해요.",
      age_required: "제작 전 연령 확인이 필요해요.",
      unsafe_input: "일반 작품에 사용할 수 있는 글인지 확인해 주세요. 외부 링크는 넣을 수 없어요.",
      invalid_image: "한 변이 160픽셀 이상인 2MB 이하의 JPG, PNG, WebP 사진을 골라 주세요.",
      consent_required: "마이에서 이미지 전송 동의를 확인해 주세요.",
      image_not_approved: "일반 작품 표지로 확인하지 못했어요. 다른 이미지를 골라 주세요.",
      invalid_input: "제목과 소개, 인물 설정, 첫 상황과 대사, 태그를 확인해 주세요.",
    })[error.code || error.message] || "연결을 확인하고 다시 시도해 주세요.";
  const status = {
    draft: "임시 저장",
    pending: "검토 중",
    approved: "승인",
    rejected: "반려",
    limited: "공개 제한",
    stale: "다시 검토 필요",
  };
  let catalog;

  async function list() {
    const view = document.createElement("div");
    page.replaceChildren(view);
    element("h1", "작품 제작", view);
    const note = element("p", "작품을 불러오고 있어요.", view);
    try {
      catalog = await api("/studio");
      note.textContent = catalog.canCreate
        ? "일반 작품을 임시 저장하고 첫 장면까지 준비해 보세요."
        : "제작을 시작하려면 연령과 제작자 본인확인을 마쳐 주세요.";
      if (catalog.canCreate)
        button("새 작품 만들기", () => edit({ draftId: crypto.randomUUID(), rev: 0, data: {}, editable: true }), view);
      if (catalog.webItems?.length) {
        element("h2", "기존 작품 소개 수정", view);
        for (const item of catalog.webItems) button(item.name, () => copy(item), view);
      }
      if (catalog.items.length) element("h2", "내 작품", view);
      for (const item of catalog.items) {
        button(
          (item.name || "제목 없는 작품") + " · " + (status[item.status] || "확인 중"),
          async () => {
            try {
              const draft = await api("/studio/drafts/" + item.draftId);
              if (view.isConnected) edit(draft);
            } catch (error) {
              note.textContent = explain(error);
            }
          },
          view,
        );
      }
    } catch (error) {
      note.textContent = explain(error);
      button("다시 불러오기", list, view);
    }
  }

  function copy(item) {
    const view = element("div");
    page.replaceChildren(view);
    button("내 작품", list, view);
    element("h1", item.name, view);
    element(
      "p",
      "보이는 소개만 수정해요. 표지·세계관·장면·서식과 기존 공개 범위는 유지돼요. 수정하면 다시 검토해요.",
      view,
    );
    const tagline = element("input", "", element("label", "한 줄 소개", view));
    tagline.value = item.tagline;
    tagline.maxLength = 40;
    let description;
    if (item.description !== null) {
      description = element("textarea", "", element("label", "작품 소개", view));
      description.rows = 6;
      description.value = item.description;
      description.maxLength = 3000;
    }
    const notice = element("p", "", view);
    notice.setAttribute("role", "status");
    const send = button(
      "수정 및 검토 요청",
      async () => {
        send.disabled = true;
        try {
          await api(
            "/studio/copy/" + item.id,
            { version: item.version, rev: item.rev, tagline: tagline.value, description: description?.value },
            "PUT",
          );
          if (view.isConnected) {
            view.replaceChildren();
            element("p", "소개를 수정하고 검토를 요청했어요.", view);
            button("내 작품", list, view);
          }
        } catch (error) {
          notice.textContent = explain(error);
          send.disabled = false;
        }
      },
      view,
    );
  }

  function edit(draft) {
    const view = document.createElement("div");
    page.replaceChildren(view);
    const { data, draftId, editable } = draft;
    let rev = draft.rev;
    const fields = {};
    const back = button("내 작품", list, view);
    element("h1", editable ? (rev ? "이어서 쓰기" : "새 작품") : status[draft.status] || "작품 확인", view);
    if (draft.reason) element("p", "공개 제한 사유 · " + draft.reason, view);
    let coverId = data.coverId,
      picker;
    if (catalog.canUpload) {
      const cover = element("div", "", view);
      const show = () => {
        cover.replaceChildren();
        const img = element("img", "", cover);
        img.width = 180;
        img.alt = "표지 미리 보기";
        window.loadCover(img, "/studio/covers/" + coverId);
      };
      if (coverId) show();
      if (editable) {
        element("p", "일반 작품의 표지로 쓸 사진을 골라 주세요. 선택하면 AI 안전 검사를 거쳐 임시 저장해요.", view);
        picker = element("input", "", view);
        picker.type = "file";
        picker.accept = "image/jpeg,image/png,image/webp";
        picker.setAttribute("aria-label", "표지 사진 선택");
        picker.onchange = async () => {
          const file = picker.files[0];
          if (!file) return;
          controls.forEach((c) => (c.disabled = true));
          note.textContent = "표지를 확인하고 있어요.";
          try {
            if (file.size > 2097152) throw Error("invalid_image");
            const bytes = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onerror = () => reject(Error("invalid_image"));
              reader.onload = () => resolve(reader.result.split(",")[1]);
              reader.readAsDataURL(file);
            });
            if (!view.isConnected) return;
            const result = await api("/studio/covers", { bytes });
            if (!view.isConnected) return;
            coverId = result.coverId;
            show();
            note.textContent = "표지를 확인했어요. 작품에 반영하려면 저장해 주세요.";
          } catch (error) {
            note.textContent = explain(error);
          } finally {
            picker.value = "";
            controls.forEach((c) => (c.disabled = false));
          }
        };
      }
    }
    const field = (key, label, length, rows, initial = "") => {
      const container = element("label", label, element("p", "", view));
      const input = element(rows ? "textarea" : "input", "", container);
      input.maxLength = length;
      if (rows) input.rows = rows;
      input.value = data[key] ?? initial;
      input.disabled = !editable;
      fields[key] = input;
    };
    const choice = (key, label, options) => {
      const container = element("label", label, element("p", "", view));
      const input = element("select", "", container);
      options.forEach((option) => {
        const node = element("option", option.name, input);
        node.value = option.id;
        node.selected = (key === "visibility" ? draft.visibility : data[key]) === option.id;
      });
      input.disabled = !editable;
      fields[key] = input;
    };
    field("name", "작품 제목", 20);
    field("description", "독자에게 보이는 소개", 3000, 3);
    field("systemPrompt", "인물 설정 · 독자에게 비공개", 10000, 5);
    element("h2", "첫 장면", view);
    field("title", "장면 이름", 15, 0, "첫 만남");
    field("situation", "첫 상황", 2000, 3);
    field("firstMessage", "첫 대사", 500, 3);
    field("tags", "태그 · 쉼표로 구분", 210);
    if (Array.isArray(data.tags)) fields.tags.value = data.tags.join(", ");
    choice("categoryId", "카테고리", catalog.categories);
    choice("recommendedModel", "권장 모델", catalog.models);
    if (!editable) return;
    choice("visibility", "등록 후 공개 범위", [
      { id: "public", name: "전체 공개" },
      { id: "link", name: "링크 공개" },
    ]);
    const note = element("p", "", view);
    note.setAttribute("role", "status");
    const save = button("임시 저장", () => persist(false), view);
    const submit = button("검토 요청", () => persist(true), view);
    const controls = [back, save, submit, ...Object.values(fields)];
    if (picker) controls.push(picker);
    async function persist(publish) {
      if (save.disabled) return;
      const values = Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value.trim()]));
      if (coverId) values.coverId = coverId;
      if (publish && catalog.canUpload && !coverId) {
        note.textContent = "표지를 먼저 골라 주세요.";
        return;
      }
      const visibility = values.visibility;
      delete values.visibility;
      values.tags = values.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean);
      if (publish && (!values.tags.length || Object.values(values).includes(""))) {
        note.textContent = "검토 요청 전 모든 항목을 채워 주세요.";
        return;
      }
      controls.forEach((control) => (control.disabled = true));
      note.textContent = "저장 중이에요.";
      try {
        const result = await api("/studio/drafts/" + draftId, { rev, data: values }, "PUT");
        rev = result.rev;
        note.textContent = "임시 저장했어요.";
        if (publish && view.isConnected) {
          await api("/studio/submissions", { draftId, rev, visibility });
          view.replaceChildren();
          element("h1", "검토를 요청했어요", view);
          element("p", "승인이 끝나면 선택한 범위에 맞춰 작품이 공개돼요.", view);
          button("내 작품", list, view);
        }
      } catch (error) {
        note.textContent = explain(error);
      } finally {
        controls.forEach((control) => (control.disabled = false));
      }
    }
  }

  await list();
};
