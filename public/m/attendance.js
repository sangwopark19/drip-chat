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
  const { state, reward, days, stamps, next, free } = info;
  const today = {
    done: "오늘 출석했어요. " + count(reward) + "크라운을 받았어요.",
    ready: "오늘 첫 대화를 보내면 출석으로 인정하고 " + count(reward) + "크라운을 먼저 드려요.",
    verify: "이메일을 인증한 계정만 출석할 수 있어요.",
    off: "오늘은 아직 출석하지 않았어요.",
  };
  dialog.className = "sheet";
  dialog.append(node("p", today[state]));
  if (stamps) {
    const board = node("ol", null, "stamps");
    board.setAttribute("aria-label", "출석 도장 " + stamps.total + "개 중 " + stamps.filled + "개");
    for (let day = 1; day <= stamps.total; day++) {
      const bonus = stamps.bonuses.find((b) => b.day === day)?.bonus;
      const done = day <= stamps.filled;
      const cell = node("li", done ? "✓" : String(day), done ? "done" : bonus ? "bonus" : "");
      if (bonus) cell.append(node("b", "+" + count(bonus)));
      cell.setAttribute("aria-label", day + "번째 도장 " + (done ? "완료" : "전") + (bonus ? ", 보너스 " + count(bonus) + "크라운" : ""));
      board.append(cell);
    }
    dialog.append(node("strong", "출석 도장 " + stamps.filled + "/" + stamps.total), node("small", " · 하루 빠져도 이어져요"), board);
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
      node("strong", free.name + " 무료 답변 · " + (spent ? "모두 썼어요" : state === "done" ? free.left + "회 남음" : "하루 " + free.limit + "회")),
      node(
        "p",
        spent
          ? "출석한 날마다 " + free.limit + "회 드려요."
          : (free.own ? "대화할 때 자동으로 써요." : "대화 입력칸 위에서 골라 쓸 수 있어요.") + " 출석한 날 자정까지, 웹과 앱을 합친 횟수예요.",
        "hint",
      ),
    );
  const close = node("button", "닫기");
  close.type = "button";
  close.onclick = () => dialog.close();
  dialog.append(node("p", "보상 크라운은 받은 날부터 " + days + "일 동안 쓸 수 있어요.", "hint"), close);
};
