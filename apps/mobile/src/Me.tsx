import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Constants from "expo-constants";
import { attendance, readerWallet } from "@areun/mobile-contracts";
import { production } from "./client";
import { RoomAvatar, type RoomItem } from "./Chats";
import { useLoad, type Call } from "./load";
import type { Profile } from "./Settings";
import { Avatar, Bone, Button, c, Card, Group, Heading, Icon, number, Row } from "./ui";

export type MePage = "설정" | "계정" | "지갑" | "출석" | "알림함" | "신작 알림" | "차단 관리" | "최근";
export function Me({ call, profile, rooms, go, open, signOut }: {
  call: Call; profile: Profile | null; rooms: RoomItem[]; go: (page: MePage) => void; open: (id: string) => void; signOut: () => void;
}) {
  const wallet = useLoad(async () => readerWallet.parse(await call("/wallet")), "wallet");
  const stamps = useLoad(async () => attendance.parse(await call("/attendance")), "attendance");
  const { data: money } = wallet, { data: today } = stamps;
  const name = profile?.name || "내 계정";
  return (
    <View style={s.page}>
      <Heading>마이페이지</Heading>
      <View style={s.profile}>
        <View style={s.owner}>
          <Avatar name={name} size={64} />
          <View style={s.ownerText}>
            <Text numberOfLines={1} style={s.name}>{name}</Text>
            {!!profile?.email && <Text numberOfLines={1} style={s.email}>{profile.email}</Text>}
          </View>
        </View>
        <View style={s.pair}>
          <Button small kind="line" icon="user" title="계정 관리" press={() => go("계정")} style={s.half} />
          <Button small kind="line" icon="settings" title="설정" press={() => go("설정")} style={s.half} />
        </View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="보유 크라운, 충전하기" onPress={() => go("지갑")} style={({ pressed }) => pressed && s.pressed}>
        <Card style={s.wallet}>
          <View style={s.between}>
            <View style={s.tag}><Icon name="coins" size={16} color={c.brand} /><Text style={s.tagText}>보유 크라운</Text></View>
            <View style={s.charge}><Text style={s.chargeText}>충전</Text></View>
          </View>
          {money ? (
            <>
              <Text style={s.balance}>{number(money.paid + money.bonus + money.dev)}</Text>
              <Text style={s.split}>충전 {number(money.paid)} · 보너스 {number(money.bonus + money.dev)}</Text>
            </>
          ) : wallet.failed ? <Text style={s.split}>잔액을 불러오지 못했어요. 눌러서 지갑을 열어 주세요.</Text> : <><Bone w={120} h={30} style={s.boneTop} /><Bone w={170} h={12} style={s.boneTop} /></>}
        </Card>
      </Pressable>
      {today && (today.state !== "off" || today.stamps) && (
        <Pressable accessibilityRole="button" onPress={() => go("출석")} style={({ pressed }) => [s.stamp, pressed && s.pressed]}>
          <Icon name="stamp" size={20} color={c.brand} />
          <View style={s.stampText}>
            <Text style={s.stampTitle}>{today.stamps ? `출석 도장 ${today.stamps.filled}/${today.stamps.total}` : "출석"}</Text>
            <Text numberOfLines={1} style={s.split}>
              {today.state === "done" ? `오늘 ${number(today.reward)}크라운을 받았어요` : today.state === "ready" ? `오늘 첫 대화를 보내면 ${number(today.reward)}크라운` : today.state === "verify" ? "이메일을 인증하면 출석할 수 있어요" : "오늘은 아직 출석하지 않았어요"}
            </Text>
          </View>
          <Icon name="right" size={16} color={c.field} />
        </Pressable>
      )}
      {rooms.length > 0 && (
        <View style={s.recent}>
          <View style={s.between}>
            <Text accessibilityRole="header" style={s.section}>최근 대화</Text>
            <Pressable accessibilityRole="button" hitSlop={12} style={s.more} onPress={() => go("최근")}><Text style={s.moreText}>전체보기</Text><Icon name="right" size={14} /></Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.faces} style={s.bleed}>
            {rooms.slice(0, 10).map((room) => (
              <Pressable key={room.roomId} accessibilityRole="button" accessibilityLabel={room.title + " 대화 이어보기"} style={({ pressed }) => [s.face, pressed && s.pressed]} onPress={() => open(room.roomId)}>
                <RoomAvatar key={room.art?.id} item={room} size={64} />
                <Text numberOfLines={1} style={s.faceName}>{room.title}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
      <Group title="활동">
        <Row icon="bell" title="알림함" press={() => go("알림함")} />
        <Row icon="heart" title="팔로우한 제작자 신작 알림" press={() => go("신작 알림")} />
        <Row icon="receipt" title="충전과 구매 내역" press={() => go("지갑")} last />
      </Group>
      <Group title="안내 및 설정">
        {production && <Row icon="file" title="이용약관" press={() => void Linking.openURL("https://areun.ai/policy/terms").catch(() => {})} />}
        {production && <Row icon="shield" title="개인정보처리방침" press={() => void Linking.openURL("https://areun.ai/policy/privacy").catch(() => {})} />}
        <Row icon="ban" title="차단 관리" press={() => go("차단 관리")} />
        <Row icon="settings" title="설정" press={() => go("설정")} last />
      </Group>
      <View style={s.foot}>
        <Text style={s.version}>아른 v{(Platform.OS === "android" && Constants.expoConfig?.android?.version) || Constants.expoConfig?.version}</Text>
        <Button small kind="line" icon="logout" title="로그아웃" press={signOut} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { gap: 24 },
  profile: { gap: 14 },
  owner: { flexDirection: "row", alignItems: "center", gap: 14 },
  ownerText: { flex: 1, gap: 3 },
  name: { fontSize: 18, fontWeight: "700", color: c.ink },
  email: { fontSize: 13, color: c.sub },
  pair: { flexDirection: "row", gap: 8 }, half: { flex: 1, minHeight: 42, borderRadius: 21 },
  wallet: { gap: 4 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tag: { flexDirection: "row", alignItems: "center", gap: 6 }, tagText: { fontSize: 13, fontWeight: "500", color: c.sub },
  charge: { height: 32, borderRadius: 16, paddingHorizontal: 14, justifyContent: "center", backgroundColor: "#a62a69" },
  chargeText: { fontSize: 13, fontWeight: "600", color: "#fff" },
  balance: { fontSize: 28, lineHeight: 35, fontWeight: "800", letterSpacing: -0.8, color: c.ink, fontVariant: ["tabular-nums"] },
  split: { fontSize: 12, lineHeight: 18, color: c.sub, fontVariant: ["tabular-nums"] },
  boneTop: { marginTop: 5 },
  stamp: { marginTop: -12, flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, backgroundColor: c.muted },
  stampText: { flex: 1, gap: 2 }, stampTitle: { fontSize: 15, fontWeight: "600", color: c.ink },
  recent: { gap: 12 }, section: { fontSize: 16, fontWeight: "700", color: c.ink },
  more: { flexDirection: "row", alignItems: "center", gap: 2 }, moreText: { fontSize: 13, color: c.sub },
  bleed: { marginHorizontal: -18 }, faces: { gap: 14, paddingHorizontal: 18 },
  face: { width: 68, alignItems: "center", gap: 7 }, faceName: { fontSize: 12, color: c.ink },
  foot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line, paddingTop: 18 },
  version: { fontSize: 12, color: c.sub },
  pressed: { opacity: 0.6 },
});
