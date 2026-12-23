import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { attendance, type Attendance as Info } from "@areun/mobile-contracts";

type Props = { call: (path: string) => Promise<unknown> };
const WEEK = 7;
const number = (n: number) => n.toLocaleString("ko-KR");

/** 오늘의 출석 보상과 도장판. 값은 모두 서버의 운영 설정에서 온다. 이 조회를 모르는 서버이거나 읽지 못하면 보이지 않는다. */
export function Attendance({ call }: Props) {
  const [info, setInfo] = useState<Info>();
  useEffect(() => {
    let live = true;
    call("/attendance")
      .then((data) => live && setInfo(attendance.parse(data)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [call]);
  if (!info || (info.state === "off" && !info.stamps)) return null;
  const { state, reward, days, stamps, next, free } = info;
  const today = {
    done: `오늘 출석했어요. ${number(reward)}크라운을 받았어요.`,
    ready: `오늘 첫 대화를 보내면 출석으로 인정하고 ${number(reward)}크라운을 먼저 드려요.`,
    verify: "이메일을 인증한 계정만 출석할 수 있어요.",
    off: "오늘은 아직 출석하지 않았어요.",
  }[state];
  return (
    <View style={s.card}>
      <Text style={s.title}>{stamps ? `출석 도장 ${stamps.filled}/${stamps.total}` : "출석"}</Text>
      <Text lineBreakStrategyIOS="hangul-word" style={s.text}>{today}</Text>
      {stamps && (
        <View style={s.board}>
          {Array.from({ length: Math.ceil(stamps.total / WEEK) }, (_, week) => (
            <View key={week} style={s.week}>
              {Array.from({ length: WEEK }, (_, i) => {
                const day = week * WEEK + i + 1;
                if (day > stamps.total) return <View key={day} style={s.slot} />;
                const done = day <= stamps.filled;
                const bonus = stamps.bonuses.find((b) => b.day === day)?.bonus;
                return (
                  <View
                    key={day}
                    accessible
                    accessibilityLabel={`${day}번째 도장 ${done ? "완료" : "전"}${bonus ? `, 보너스 ${number(bonus)}크라운` : ""}`}
                    style={[s.slot, s.stamp, !!bonus && s.bonus, done && s.done]}
                  >
                    <Text style={done ? s.check : s.day}>{done ? "✓" : day}</Text>
                    {!!bonus && <Text style={s.extra}>+{number(bonus)}</Text>}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      )}
      {next && (
        <Text lineBreakStrategyIOS="hangul-word" style={s.note}>
          {state === "done" ? "" : "오늘 출석한 뒤 "}
          {next.inDays}일 더 출석하면 {next.day}번째 도장 보너스 {number(next.bonus)}크라운을 더 드려요.
        </Text>
      )}
      {free && (
        <Text lineBreakStrategyIOS="hangul-word" style={s.note}>
          {state === "done" && !free.left
            ? `오늘 ${free.name} 무료 답변을 모두 썼어요. 출석한 날마다 ${free.limit}회 드려요.`
            : `${free.name} 무료 답변 ${state === "done" ? `${free.left}회 남음` : `하루 ${free.limit}회`} · 대화방에서 쓸 수 있어요. 출석한 날 자정까지, 웹과 앱을 합친 횟수예요.`}
        </Text>
      )}
      <Text lineBreakStrategyIOS="hangul-word" style={s.note}>보상 크라운은 받은 날부터 {days}일 동안 쓸 수 있어요.{stamps ? " 하루 빠져도 도장은 이어져요." : ""}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 18, backgroundColor: "#f6f1fe", padding: 18, gap: 10 },
  title: { fontSize: 17, fontWeight: "700", color: "#272331" },
  text: { fontSize: 15, lineHeight: 22, color: "#272331" },
  note: { fontSize: 14, lineHeight: 21, color: "#615a6f" },
  board: { gap: 5 },
  week: { flexDirection: "row", gap: 5 },
  slot: { flex: 1 },
  stamp: { aspectRatio: 1, borderRadius: 9, borderWidth: 1, borderColor: "#e0d8ea", backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  bonus: { borderColor: "#b79bdc", borderStyle: "dashed" },
  done: { backgroundColor: "#e6d9f8", borderColor: "#b79bdc", borderStyle: "solid" },
  day: { fontSize: 12, color: "#71647a" },
  check: { fontSize: 14, fontWeight: "700", color: "#7044b3" },
  extra: { fontSize: 10, fontWeight: "600", color: "#7044b3" },
});
