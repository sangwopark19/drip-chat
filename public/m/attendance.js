"use strict";
// 출석 도장판과 오늘의 보상. 값은 모두 /attendance 응답(서버 운영 설정)에서 온다.
window.openAttendance = function openAttendance(dialog, info) {
  const count = (value) => value.toLocaleString("ko-KR");
  const node = (tag, text, style) => {
    const item = document.createElement(tag);
    if (text) item.textContent = text;
    if (style) item.className = style;
    return item;
  };
  // 웹 출석 카드와 같은 그림(lucide의 check, gift)
  const icon = (...paths) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    for (const d of paths) {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      svg.append(path);
    }
    return svg;
  };
  const check = () => icon("M20 6 9 17l-5-5");
  const gift = () => icon("M4 7h16a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1", "M12 7v14", "M20 11v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8", "M7.5 7a1 1 0 0 1 0-5A4.8 8 0 0 1 12 7a4.8 8 0 0 1 4.5-5 1 1 0 0 1 0 5");
  const { state, reward, days, stamps, next, free } = info;
  const today = {
    done: "오늘 출석했어요. " + count(reward) + "크라운을 받았어요.",
    ready: "오늘 첫 대화를 보내면 출석으로 인정하고 " + count(reward) + "크라운을 먼저 드려요.",
    verify: "이메일을 인증한 계정만 출석할 수 있어요.",
    off: "오늘은 아직 출석하지 않았어요.",
  };
  dialog.append(node("p", today[state]));
  if (stamps) {
    // 오늘 출석하면 찍을 칸. 어제 판을 다 채웠으면 웹처럼 빈 판의 첫 칸에서 시작한다.
    const target = state === "done" ? 0 : (stamps.filled % stamps.total) + 1;
    const filled = target === 1 ? 0 : stamps.filled;
    const board = node("ol", null, "stamps");
    board.setAttribute("aria-label", "출석 도장 " + stamps.total + "개 중 " + filled + "개");
    for (let day = 1; day <= stamps.total; day++) {
      const bonus = stamps.bonuses.find((b) => b.day === day)?.bonus;
      const done = day <= filled;
      const cell = node("li", null, [done ? "done" : bonus && "bonus", day === target && "today"].filter(Boolean).join(" "));
      cell.append(done ? check() : bonus ? gift() : String(day));
      if (bonus) cell.append(node("b", "+" + count(bonus)));
      cell.setAttribute("aria-label", day + "번째 도장 " + (done ? "완료" : "전") + (bonus ? ", 보너스 " + count(bonus) + "크라운" : ""));
      board.append(cell);
    }
    const label = node("div", null, "board");
    label.append(node("strong", "출석 도장 " + filled + "/" + stamps.total), node("small", "하루 빠져도 이어져요"));
    dialog.append(label, board);
  }
  if (next)
    dialog.append(
      node(
        "p",
        (state === "done" ? "" : "오늘 출석한 뒤 ") + next.inDays + "일 더 출석하면 " + next.day + "번째 도장 보너스 " + count(next.bonus) + "크라운을 더 드려요.",
        "hint",
      ),
    );
  const spent = free && state === "done" && !free.left;
  if (free)
    dialog.append(
      node("h3", free.name + " 무료 답변 · " + (spent ? "모두 썼어요" : state === "done" ? free.left + "회 남음" : "하루 " + free.limit + "회")),
      node(
        "p",
        spent
          ? "출석한 날마다 " + free.limit + "회 드려요."
          : (free.own ? "대화할 때 자동으로 써요." : "대화 입력칸 위에서 골라 쓸 수 있어요.") + " 출석한 날 자정까지, 웹과 앱을 합친 횟수예요.",
        "hint",
      ),
    );
  dialog.append(node("p", "보상 크라운은 받은 날부터 " + days + "일 동안 쓸 수 있어요.", "hint"));
};
