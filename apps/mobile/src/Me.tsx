import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Constants from "expo-constants";
import { attendance, readerWallet } from "@areun/mobile-contracts";
import { production } from "./client";
import { RoomCover, type RoomItem } from "./Chats";
import { useLoad, type Call } from "./load";
import type { Profile } from "./Settings";
import { ago, Avatar, Bone, Button, Card, Group, Heading, Icon, number, Row, sheet, useTheme } from "./ui";

export type MePage = "설정" | "지갑" | "출석" | "알림함" | "신작 알림" | "차단 관리" | "최근";
export function Me({ call, profile, rooms, go, history, open, signOut }: {
  call: Call; profile: Profile | null; rooms: RoomItem[]; go: (page: MePage) => void;
  /** 지갑의 내역을 연다. */
  history: () => void; open: (id: string) => void; signOut: () => void;
}) {
  const s = useS(), { c } = useTheme();
  const wallet = useLoad(async () => readerWallet.parse(await call("/wallet")), "wallet");
  const stamps = useLoad(async () => attendance.parse(await call("/attendance")), "attendance");
  const { data: money } = wallet, { data: today } = stamps;
  const name = profile?.name || "내 계정";
  const balance = money && number(money.paid + money.bonus + money.dev);
  const missing = !money && wallet.failed && "잔액을 불러오지 못했어요. 눌러서 지갑을 열어 주세요.";
  return (
    <View style={s.page}>
      <View style={s.top}>
        <Heading>마이</Heading>
        <View style={s.owner}>
          <Avatar name={name} size={56} />
          <Text numberOfLines={1} style={s.name}>{name}</Text>
          <Button kind="line" icon="settings" title="설정" press={() => go("설정")} style={s.settings} />
        </View>
        <Card style={s.wallet}>
          <Pressable accessibilityRole="button" accessibilityLabel={missing ? `보유 크라운, ${missing}` : `보유 크라운${balance ? " " + balance : ""}, 충전하기`}
            onPress={() => go("지갑")} style={({ pressed }) => [s.crown, pressed && s.pressed]}>
            <View style={s.tag}><Icon name="coins" size={16} color={c.brand} /><Text style={s.tagText}>크라운</Text><Icon name="right" size={14} /></View>
            {balance ? <Text style={s.balance}>{balance}</Text>
              : missing ? <Text lineBreakStrategyIOS="hangul-word" style={s.missing}>{missing}</Text> : <Bone w={96} h={24} style={s.bone} />}
          </Pressable>
          {today && (today.state !== "off" || today.stamps) && (
            <Button kind="line" icon="stamp" title={today.state === "done" ? "출석 완료" : "출석"} press={() => go("출석")} />
          )}
        </Card>
      </View>
      {rooms.length > 0 && (
        <View>
          <View style={s.recentHead}>
            <Text accessibilityRole="header" style={s.section}>하던 대화</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="하던 대화 전체보기" hitSlop={{ top: 2, bottom: 2, left: 12, right: 12 }} style={({ pressed }) => [s.all, pressed && s.pressed]} onPress={() => go("최근")}>
              <Text style={s.allText}>전체보기</Text>
            </Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.covers} style={s.bleed}>
            {rooms.slice(0, 10).map((room) => (
              <Pressable key={room.roomId} accessibilityRole="button" accessibilityLabel={room.title + " 대화 이어보기"} style={({ pressed }) => [s.cover, pressed && s.pressed]} onPress={() => open(room.roomId)}>
                <RoomCover key={room.art?.id} item={room} w={COVER} h={184} />
                <Text numberOfLines={1} style={s.coverName}>{room.title}</Text>
                {room.lastAt && <Text numberOfLines={1} style={s.coverTime}>{ago(room.lastAt)}</Text>}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
      <Group title="내 활동">
        <Row slim icon="bell" title="알림함" press={() => go("알림함")} />
        <Row slim icon="heart" title="팔로우한 제작자 신작 알림" press={() => go("신작 알림")} />
        <Row slim icon="receipt" title="충전과 구매 내역" press={history} />
        <Row slim icon="ban" title="차단 목록" press={() => go("차단 관리")} last />
      </Group>
      {production && (
        <Group title="안내">
          <Row slim icon="file" title="이용약관" press={() => void Linking.openURL("https://areun.ai/policy/terms").catch(() => {})} />
          <Row slim icon="shield" title="개인정보처리방침" press={() => void Linking.openURL("https://areun.ai/policy/privacy").catch(() => {})} last />
        </Group>
      )}
      <View style={s.foot}>
        <Text style={s.version}>아른 v{(Platform.OS === "android" && Constants.expoConfig?.android?.version) || Constants.expoConfig?.version}</Text>
        <Button kind="line" icon="logout" title="로그아웃" press={signOut} />
      </View>
    </View>
  );
}

const COVER = 138;
const useS = sheet((c) => ({
  page: { gap: 30 },
  top: { gap: 12 },
  owner: { flexDirection: "row", alignItems: "center", gap: 12 },
  name: { flex: 1, fontSize: 19, lineHeight: 25, fontWeight: "700", letterSpacing: -0.19, color: c.ink },
  settings: { paddingHorizontal: 16 },
  // 글자를 크게 쓰거나 잔액 안내가 길면 출석 버튼이 아래 줄로 내려간다.
  wallet: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 16, rowGap: 8, paddingVertical: 12 },
  crown: { flexGrow: 1, flexShrink: 1, minHeight: 44, justifyContent: "center" },
  tag: { flexDirection: "row", alignItems: "center", gap: 4 }, tagText: { fontSize: 13, lineHeight: 19, color: c.sub },
  balance: { fontSize: 24, lineHeight: 30, fontWeight: "700", color: c.ink, fontVariant: ["tabular-nums"] },
  missing: { fontSize: 13, lineHeight: 19, color: c.sub },
  bone: { marginVertical: 3 },
  recentHead: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingBottom: 4 },
  section: { flexShrink: 1, fontSize: 19, lineHeight: 25, fontWeight: "700", letterSpacing: -0.19, color: c.ink },
  all: { minHeight: 44, justifyContent: "center" }, allText: { fontSize: 13, lineHeight: 19, color: c.hint },
  bleed: { marginHorizontal: -16 }, covers: { gap: 12, paddingHorizontal: 16 },
  cover: { width: COVER },
  coverName: { paddingTop: 8, fontSize: 14, lineHeight: 19, fontWeight: "700", color: c.ink },
  coverTime: { paddingTop: 2, fontSize: 12, lineHeight: 16, color: c.sub },
  foot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line, paddingTop: 16 },
  version: { flexShrink: 1, fontSize: 12, lineHeight: 16, color: c.hint },
  pressed: { opacity: 0.6 },
}));
