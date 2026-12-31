import { StyleSheet, Text, View } from "react-native";
import { attendance } from "@areun/mobile-contracts";
import { useLoad, type Call } from "./load";
import { Bone, Button, c, Card, Empty, Heading, Icon, number } from "./ui";

const WEEK = 7;

/** 오늘의 출석 보상과 도장판. 값은 모두 서버의 운영 설정에서 온다. */
export function Attendance({ call, chats }: { call: Call; chats: () => void }) {
  const { data: info, failed, reload } = useLoad(async () => attendance.parse(await call("/attendance")), "attendance");
  if (!info) return (
    <View style={s.page}>
      <Heading>출석</Heading>
      {failed ? <Empty icon="stamp" title="출석을 불러오지 못했어요"><Button small kind="line" icon="restore" title="다시 불러오기" press={() => void reload()} /></Empty> : <Bone h={360} r={16} />}
    </View>
  );
  const { state, reward, days, stamps, next, free } = info;
  const today = {
    done: `오늘 출석했어요. ${number(reward)}크라운을 받았어요.`,
    ready: `오늘 첫 대화를 보내면 출석으로 인정하고 ${number(reward)}크라운을 먼저 드려요.`,
    verify: "이메일을 인증한 계정만 출석할 수 있어요.",
    off: "오늘은 아직 출석하지 않았어요.",
  }[state];
  return (
    <View style={s.page}>
    <Heading>출석</Heading>
    <Card style={s.card}>
      <Text style={s.title}>{stamps ? `출석 도장 ${stamps.filled}/${stamps.total}` : "오늘의 출석"}</Text>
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
                    {done ? <Icon name="check" size={15} color={c.brand} /> : <Text style={s.day}>{day}</Text>}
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
    </Card>
    {state === "ready" && <Button title="대화하고 출석하기" press={chats} />}
    </View>
  );
}

const s = StyleSheet.create({
  page: { gap: 18 },
  card: { gap: 12 },
  title: { fontSize: 17, fontWeight: "700", color: c.ink },
  text: { fontSize: 15, lineHeight: 22, color: c.ink },
  note: { fontSize: 13, lineHeight: 20, color: c.sub },
  board: { gap: 5 },
  week: { flexDirection: "row", gap: 5 },
  slot: { flex: 1 },
  stamp: { aspectRatio: 1, borderRadius: 9, borderWidth: 1, borderColor: c.line, backgroundColor: c.bg, alignItems: "center", justifyContent: "center" },
  bonus: { borderColor: "#dca7c2", borderStyle: "dashed" },
  done: { backgroundColor: c.muted, borderColor: "#dca7c2", borderStyle: "solid" },
  day: { fontSize: 12, color: c.sub },
  extra: { fontSize: 10, fontWeight: "600", color: c.brand },
});
