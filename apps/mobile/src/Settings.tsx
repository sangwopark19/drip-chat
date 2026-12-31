import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { consents, profile } from "@areun/mobile-contracts";
import type { z } from "zod";
import { VerifyAge } from "./Account";
import type { Call } from "./load";
import { Terms } from "./Terms";
import { Button, Card, Group, Heading, Note, Row, sheet, Tabs, themeNames, themes, useTheme } from "./ui";

export type Option = z.infer<typeof consents>["items"][number];
export type Profile = z.infer<typeof profile>;
type Band = NonNullable<Profile["band"]>;
const bands: Record<Band, string> = { under15: "만 15세 미만", "15_18": "만 15~18세", "19_plus": "만 19세 이상" };
const labels: Record<Option["topic"], string> = {
  chat_memory: "대화와 기억", image: "이미지 생성", voice: "음성 합성", ad: "아른 광고 알림", night: "야간 광고 알림 (21시~08시)",
};
/** 설정에서 켜고 끌 때 어디에 무엇을 보내는지 보여 준다. */
function disclosure({ topic, purposes, recipients, fields }: Option) {
  const use = purposes.join(", ");
  return [use !== labels[topic] && use, recipients.length && "받는 곳 · " + recipients.join(", "), fields.length && "보내는 정보 · " + fields.join(", ")].filter(Boolean).join("\n");
}

/** 첫 대화 전에 연령대를 고른다. 약관 동의는 가입·로그인 때 받으므로, 기록이 없거나 대화 기능을 끈 회원에게만 여기서 묻는다. */
export function Ready({ age, chat, intent, busy, begin, later, call }: {
  age: Profile; chat?: Option; intent: boolean; busy: boolean; later: () => void; call: Call;
  begin: (band: Band | undefined, agree: boolean) => void;
}) {
  const s = useS();
  const [picked, pick] = useState<Band>();
  const asking = !age.band, agree = chat?.action !== "allow", off = agree && !!chat?.action;
  const blocked = !asking && !age.canAct;
  const title = blocked ? "연령 확인이 필요해요" : asking || !agree ? "대화를 시작하기 전에" : off ? "대화와 기억이 꺼져 있어요" : "필수 약관에 동의해 주세요";
  return (
    <View style={s.ready}>
      <View style={s.head}>
        <Heading>{title}</Heading>
        {blocked && <Note>{`만 ${age.minAge}세 이상인지 확인하기 전에는 기존 대화만 읽을 수 있어요.`}</Note>}
      </View>
      {asking && (
        <Group title="연령대">
          <View accessibilityRole="radiogroup" style={s.bands}>
            {(Object.keys(bands) as Band[]).map((band) => {
              const on = picked === band;
              return (
                <Pressable key={band} accessibilityRole="radio" accessibilityState={{ checked: on }} style={[s.band, on && s.bandOn]} onPress={() => pick(band)}>
                  <View style={[s.dot, on && s.dotOn]} />
                  <Text style={s.name}>{bands[band]}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text lineBreakStrategyIOS="hangul-word" style={s.small}>대화·댓글·제작은 만 {age.minAge}세부터 이용할 수 있고, 고른 뒤에는 본인확인으로만 바꿀 수 있어요.</Text>
        </Group>
      )}
      {!blocked && agree && <Terms />}
      <View style={s.actions}>
        {blocked ? <VerifyAge call={call} /> : (
          <Button title={off ? "켜고 대화 시작하기" : agree ? (intent ? "동의하고 대화 시작하기" : "동의하고 시작하기") : intent ? "대화 시작하기" : "확인"} busy={busy} disabled={asking && !picked}
            press={() => begin(asking ? picked : undefined, agree)} />
        )}
        <Button kind={blocked ? "soft" : "text"} title={blocked ? "작품 둘러보기" : "나중에 할게요"} disabled={busy} press={later} />
      </View>
    </View>
  );
}

export function Settings({ age, options, reply, lock, busy, call, consent, setReply, setLock, choose, account, blocks }: {
  age: Profile | null; options: Option[]; reply: boolean; lock: boolean; busy: boolean; call: Call;
  consent: (option: Option, allow: boolean) => void; setReply: (on: boolean) => void; setLock: (on: boolean) => void;
  choose: () => void; account: () => void; blocks: () => void;
}) {
  const s = useS(), theme = useTheme();
  const adOn = options.find((o) => o.topic === "ad")?.action === "allow";
  const rows = (topics: Option["topic"][]) => {
    const found = options.filter((o) => topics.includes(o.topic));
    return found.map((o, i) => (
      <Row key={o.topic} title={labels[o.topic]} hint={disclosure(o)} on={o.action === "allow"} last={i === found.length - 1}
        disabled={busy || (o.topic === "night" && !adOn)} toggle={(on) => consent(o, on)} />
    ));
  };
  return (
    <View style={s.page}>
      <Heading>설정</Heading>
      <Group title="내 정보">
        {age && <Row icon="user" title="연령대" value={age.band ? bands[age.band] : "선택하기"} press={age.band ? undefined : choose} />}
        <Row icon="lock" title="계정" press={account} />
        <Row icon="ban" title="차단 목록" press={blocks} last />
      </Group>
      <Card title="화면">
        <Text style={s.name}>화면 테마</Text>
        <Tabs pill items={themes.map((item) => themeNames[item])} value={themeNames[theme.choice]}
          change={(name) => theme.choose(themes.find((item) => themeNames[item] === name) ?? theme.choice)} />
      </Card>
      {age?.band && !age.canAct && (
        <Card>
          <Text lineBreakStrategyIOS="hangul-word" style={s.small}>만 {age.minAge}세 이상인지 확인하기 전에는 기존 대화만 읽을 수 있어요.</Text>
          <VerifyAge call={call} />
        </Card>
      )}
      <Card title="AI 기능">
        <View style={s.rows}>{rows(["chat_memory", "image", "voice"])}</View>
      </Card>
      <Card title="알림">
        <View style={s.rows}>
          <Row title="답변 완료 알림" hint="답변이 도착하면 알려 드려요." on={reply} toggle={setReply} disabled={busy} />
          {rows(["ad", "night"])}
        </View>
      </Card>
      <Card title="보안">
        <View style={s.rows}>
          <Row title="생체인증 잠금" hint="앱을 다시 열 때 얼굴이나 지문으로 확인해요." on={lock} toggle={setLock} disabled={busy} last />
        </View>
      </Card>
    </View>
  );
}

const useS = sheet((c) => ({
  page: { gap: 16 }, ready: { gap: 24 }, actions: { gap: 10 }, head: { gap: 6 },
  // 카드의 마지막 줄 아래에는 카드 안쪽 여백만 남긴다.
  rows: { marginBottom: -10 },
  bands: { gap: 8, marginTop: 4, marginBottom: 10 },
  band: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10, borderWidth: 1, borderColor: c.line, borderRadius: 16, backgroundColor: c.card },
  bandOn: { borderColor: c.brand },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: c.field, backgroundColor: c.card },
  dotOn: { borderWidth: 5.5, borderColor: c.brand },
  name: { flexShrink: 1, fontSize: 15, lineHeight: 22, fontWeight: "600", color: c.ink },
  small: { fontSize: 13, lineHeight: 19, color: c.sub },
}));
