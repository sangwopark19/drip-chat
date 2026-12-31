import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { attendance } from "@areun/mobile-contracts";
import { useLoad, type Call } from "./load";
import { Bone, Button, Card, Empty, Heading, Icon, number, sheet, useTheme } from "./ui";

const WEEK = 7;

/** 오늘의 출석 보상과 도장판. 값은 모두 서버의 운영 설정에서 온다. 웹 checkin-card.tsx와 같은 순서다. */
export function Attendance({ call, chats }: { call: Call; chats: () => void }) {
  const s = useS();
  const { data: info, failed, reload } = useLoad(async () => attendance.parse(await call("/attendance")), "attendance");
  if (!info) return (
    <View style={s.page}>
      <Heading>출석</Heading>
      {failed ? <Empty title="출석을 불러오지 못했어요"><Button kind="line" icon="restore" title="다시 불러오기" press={() => void reload()} /></Empty> : <Bone h={400} r={16} />}
    </View>
  );
  const { state, reward, days, stamps, next, free } = info;
  const today = {
    done: `오늘 출석했어요. ${number(reward)}크라운을 받았어요.`,
    ready: `오늘 첫 대화를 보내면 출석으로 인정하고 ${number(reward)}크라운을 먼저 드려요.`,
    verify: "이메일을 인증한 계정만 출석할 수 있어요.",
    off: "오늘은 아직 출석하지 않았어요.",
  }[state];
  // 자세한 조건은 아래 출석 안내에 있다. 여기에는 남은 횟수와 다음 보너스만 짧게 잇는다.
  const extras = [
    free && `무료 답변 ${state !== "done" ? `${free.limit}회` : free.left ? `${free.left}회 남음` : "다 썼어요"}`,
    next && `${next.inDays}일 더 오면 +${number(next.bonus)}`,
  ].filter(Boolean).join(" · ");
  return (
    <View style={s.page}>
      <Heading>출석</Heading>
      <Card style={s.card}>
        <View style={s.top}>
          {/* 대화로 하는 출석을 쓰지 않으면(off) 할 수 없는 버튼을 보이지 않는다. */}
          {state === "ready" && <Button icon="stamp" title="대화하고 출석하기" press={chats} />}
          <Text lineBreakStrategyIOS="hangul-word" style={s.today}>{today}</Text>
          {!!extras && <Text lineBreakStrategyIOS="hangul-word" style={[s.note, s.center]}>{extras}</Text>}
        </View>
        {stamps && <Board stamps={stamps} today={state === "done" ? 0 : stamps.filled + 1} />}
        <Guide>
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
        </Guide>
      </Card>
    </View>
  );
}

type Stamps = { filled: number; total: number; bonuses: { day: number; bonus: number }[] };
/** 도장판. today는 오늘 출석하면 찍을 칸이고, 이미 출석했으면 0이다. */
function Board({ stamps, today }: { stamps: Stamps; today: number }) {
  const s = useS(), { c } = useTheme();
  return (
    <View style={s.board}>
      <View accessible accessibilityLabel={`출석 도장 ${stamps.filled}/${stamps.total}`} style={s.head}>
        <Text style={s.note}>출석 도장</Text>
        <Text style={s.note}>{stamps.filled}/{stamps.total}</Text>
      </View>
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
                {done ? <Icon name="check" size={14} color={c.bg} /> : bonus ? <Icon name="gift" size={14} color={c.ink} />
                  : <Text maxFontSizeMultiplier={1.1} style={s.day}>{day}</Text>}
                {/* 폭 360에서 세 자리까지 12로 들어간다. 더 좁거나 큰 수면 줄여서 칸 안에 둔다. */}
                {!!bonus && <Text numberOfLines={1} maxFontSizeMultiplier={1.1} adjustsFontSizeToFit style={[s.extra, done && s.onDone]}>+{number(bonus)}</Text>}
                {day === today && <View pointerEvents="none" style={s.ring} />}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** 접어 둔 긴 안내. 누르면 펼친다. */
function Guide({ children }: { children: ReactNode }) {
  const s = useS();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={2} onPress={() => setOpen(!open)} style={({ pressed }) => [s.fold, pressed && s.pressed]}>
        <Text style={s.note}>출석 안내</Text>
        <View style={open && s.up}><Icon name="down" size={16} /></View>
      </Pressable>
      {open && <View style={s.guide}>{children}</View>}
    </View>
  );
}

const useS = sheet((c) => ({
  page: { gap: 12 },
  card: { gap: 16 },
  top: { gap: 8 },
  today: { fontSize: 15, lineHeight: 22, textAlign: "center", color: c.ink },
  note: { fontSize: 13, lineHeight: 19, color: c.sub, fontVariant: ["tabular-nums"] },
  center: { textAlign: "center" },
  board: { gap: 6 },
  head: { flexDirection: "row", justifyContent: "space-between", gap: 8, marginBottom: 2 },
  week: { flexDirection: "row", gap: 6 },
  slot: { flex: 1 },
  stamp: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" },
  // 본문색 40%
  bonus: { borderColor: c.ink + "66", borderStyle: "dashed" },
  done: { backgroundColor: c.ink, borderColor: c.ink, borderStyle: "solid" },
  // 칸 바깥 1 띄우고 두르는 고리 2. 안쪽 여백 기준이라 테두리 1을 더 뺀다. 칸 사이 6 안에 들어간다.
  ring: { position: "absolute", top: -4, right: -4, bottom: -4, left: -4, borderWidth: 2, borderRadius: 15, borderColor: c.brand },
  day: { fontSize: 12, lineHeight: 16, color: c.sub },
  extra: { alignSelf: "stretch", fontSize: 12, lineHeight: 16, fontWeight: "600", textAlign: "center", color: c.ink },
  onDone: { color: c.bg },
  fold: { minHeight: 44, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 8 },
  up: { transform: [{ rotate: "180deg" }] },
  guide: { gap: 6 },
  pressed: { opacity: 0.55 },
}));
