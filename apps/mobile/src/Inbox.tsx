import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { z } from "zod";
import { useLoad, type Call } from "./load";
import { ago, Button, Card, Empty, Heading, Icon, Note, Row, RowBones, sheet, useToast, type IconName } from "./ui";

const inbox = z.object({
  items: z.array(
    z.discriminatedUnion("kind", [
      z.object({ deliveryId: z.uuid(), kind: z.literal("reply") }),
      z.object({
        deliveryId: z.uuid(),
        kind: z.literal("ad"),
        optOutProof: z.string(),
        category: z.enum(["new", "event", "return", "recommend", "feature"]),
      }),
    ]),
  ),
});
const creators = z.object({ items: z.array(z.object({ id: z.string(), title: z.string(), selected: z.boolean() })) });
const adLabels = { new: "신작", event: "이벤트", return: "복귀 혜택", recommend: "추천 작품", feature: "새 기능" };
const blocked = z.object({ items: z.array(z.object({ kind: z.enum(["character", "user"]), ref: z.string(), name: z.string().optional(), createdAt: z.string().optional() })) });

// 세 화면 모두 여는 즉시 읽고, 실패하면 그 자리에서 다시 시도한다.
function useList<T>(read: () => Promise<T>) {
  const list = useLoad(read);
  const [note, notify] = useState("");
  const [busy, setBusy] = useState(false);
  const act = (work: () => Promise<unknown>) => {
    setBusy(true);
    notify("");
    work().catch(() => notify("처리하지 못했어요. 잠시 후 다시 해 주세요.")).finally(() => setBusy(false));
  };
  return { ...list, note, notify, busy, act };
}
function Body({ title, right, list, empty, children }: { title: string; right?: ReactNode; list: { data?: unknown; failed: boolean; note: string; reload: () => void }; empty?: ReactNode; children?: ReactNode }) {
  const s = useS();
  return (
    <View style={s.page}>
      <Heading right={right}>{title}</Heading>
      {!!list.note && <Note>{list.note}</Note>}
      {list.data ? empty || children : list.failed
        ? <Empty title="불러오지 못했어요"><Button kind="line" icon="restore" title="다시 불러오기" press={list.reload} /></Empty>
        : <RowBones count={4} />}
    </View>
  );
}

/** 알림 한 줄. 웹 알림 화면처럼 그림을 옅은 원에 담는다. children은 제목 아래에 놓는 버튼이다. */
function Notice({ icon, title, hint, last, disabled, press, children }: { icon: IconName; title: string; hint?: string; last: boolean; disabled?: boolean; press?: () => void; children?: ReactNode }) {
  const s = useS();
  const body = (
    <>
      <View style={s.circle}><Icon name={icon} /></View>
      <View style={s.text}>
        <Text lineBreakStrategyIOS="hangul-word" style={s.title}>{title}</Text>
        {!!hint && <Text lineBreakStrategyIOS="hangul-word" style={s.hint}>{hint}</Text>}
        {children}
      </View>
    </>
  );
  const style = [s.row, !last && s.line];
  return press ? (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={press} style={({ pressed }) => [style, pressed && s.pressed]}>{body}</Pressable>
  ) : <View style={style}>{body}</View>;
}

export function Inbox({ call, open, settings }: { call: Call; open: (id: string) => void; settings: () => void }) {
  const s = useS();
  const list = useList(async () => inbox.parse(await call("/inbox")).items);
  const items = list.data ?? [];
  return (
    <Body title="알림함" list={list} right={(
      <Pressable accessibilityRole="button" accessibilityLabel="알림 설정" hitSlop={2} style={({ pressed }) => [s.gear, pressed && s.pressed]} onPress={settings}><Icon name="gear" size={20} /></Pressable>
    )} empty={!items.length && (
      <Empty title="아직 받은 알림이 없어요"><Button kind="line" title="알림 설정" press={settings} /></Empty>
    )}>
      <View>
        {items.map((item, i) => item.kind === "ad" ? (
          <Notice key={item.deliveryId} icon="megaphone" title={`(광고) 아른 ${adLabels[item.category]} 소식이 있어요`} last={i === items.length - 1}>
            <Button small kind="line" title="무료 수신거부" disabled={list.busy} style={s.optOut} press={() => list.act(async () => {
              await call("/push/unsubscribe", { optOutProof: item.optOutProof });
              await list.reload();
              list.notify("광고 수신거부를 처리했어요.");
            })} />
          </Notice>
        ) : (
          <Notice key={item.deliveryId} icon="chat" title="답변이 도착했어요" hint="눌러서 대화를 이어 보세요." disabled={list.busy} last={i === items.length - 1}
            press={() => list.act(async () => {
              const target = z.object({ screen: z.literal("room"), roomId: z.uuid() }).parse(await call("/resolve", { deliveryId: item.deliveryId }));
              open(target.roomId);
            })} />
        ))}
      </View>
    </Body>
  );
}

export function Following({ call, explore }: { call: Call; explore: () => void }) {
  const s = useS();
  const list = useList(async () => creators.parse(await call("/preferences/creators")).items);
  // 방금 바꾼 스위치. 서버 응답을 기다리지 않고 바로 움직이고, 실패하면 되돌린다.
  const [changed, change] = useState<Record<string, boolean>>({});
  const flip = (id: string, on: boolean) => change((now) => ({ ...now, [id]: on }));
  const items = list.data ?? [];
  return (
    <Body title="신작 알림" list={list} empty={!items.length && (
      <Empty title="팔로우한 제작자가 없어요"><Button kind="line" title="작품 둘러보기" press={explore} /></Empty>
    )}>
      <Note>일반 작품 신작만 알려 드려요. 설정에서 광고 알림도 켜야 받을 수 있어요.</Note>
      <Card style={s.switches}>
        {items.map((creator, i) => (
          <Row key={creator.id} title={`‘${creator.title}’ 제작자`} on={changed[creator.id] ?? creator.selected} disabled={list.busy} last={i === items.length - 1}
            toggle={(enabled) => {
              flip(creator.id, enabled);
              list.act(async () => {
                try {
                  await call("/preferences/creators/" + creator.id, enabled ? {} : undefined, enabled ? "PUT" : "DELETE");
                } catch (error) {
                  flip(creator.id, !enabled);
                  throw error;
                }
                await list.reload();
              });
            }} />
        ))}
      </Card>
    </Body>
  );
}

const kinds = [["user", "제작자"], ["character", "캐릭터"]] as const;
export function Blocks({ call }: { call: Call }) {
  const s = useS(), toast = useToast();
  const list = useList(async () => blocked.parse(await call("/blocks")).items);
  const items = list.data ?? [];
  return (
    <Body title="차단 목록" list={list} empty={!items.length && <Empty title="차단한 대상이 없어요" />}>
      <Note>차단한 제작자의 캐릭터·댓글과 차단한 캐릭터는 목록과 검색에 보이지 않아요.</Note>
      {kinds.map(([kind, label]) => {
        const group = items.filter((item) => item.kind === kind);
        const count = <Text style={s.count}> {group.length}</Text>;
        // 차단한 것이 없는 쪽은 웹처럼 카드 대신 이름과 개수 한 줄만 둔다.
        if (!group.length) return <View key={kind} style={s.none}><Text accessibilityRole="header" style={s.noneTitle}>{label}{count}</Text></View>;
        return (
          <Card key={kind} style={s.group}>
            <Text accessibilityRole="header" style={s.groupTitle}>{label}{count}</Text>
            <View>
              {group.map((item, i) => (
                <Row key={item.ref} title={item.name ?? label} hint={item.createdAt && ago(item.createdAt) + " 차단"} last={i === group.length - 1}
                  right={<Button kind="line" title="차단 해제" label={(item.name ?? label) + " 차단 해제"} disabled={list.busy} style={s.unblock} press={() => list.act(async () => {
                    await call("/blocks/" + item.kind + "/" + item.ref, undefined, "DELETE");
                    await list.reload();
                    toast((item.name ? item.name + " " : "") + "차단을 해제했어요");
                  })} />} />
              ))}
            </View>
          </Card>
        );
      })}
    </Body>
  );
}

const useS = sheet((c) => ({
  page: { gap: 12 },
  gear: { width: 44, height: 44, marginRight: -12, alignItems: "center", justifyContent: "center" },
  row: { minHeight: 60, paddingVertical: 10, flexDirection: "row", gap: 12 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line },
  pressed: { opacity: 0.55 },
  circle: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: c.muted },
  text: { flex: 1, gap: 3 },
  title: { fontSize: 15, lineHeight: 22, fontWeight: "600", color: c.ink },
  hint: { fontSize: 13, lineHeight: 19, color: c.sub },
  optOut: { alignSelf: "flex-start", marginTop: 6, marginBottom: 4 },
  // 줄마다 위아래 여백이 있어 카드 안쪽 여백은 그만큼 줄인다.
  switches: { gap: 0, paddingVertical: 4 },
  group: { gap: 6, paddingBottom: 6 },
  groupTitle: { fontSize: 19, lineHeight: 25, fontWeight: "700", letterSpacing: -0.19, color: c.ink },
  count: { fontSize: 13, fontWeight: "400", letterSpacing: 0, color: c.sub, fontVariant: ["tabular-nums"] },
  none: { paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line },
  noneTitle: { fontSize: 15, lineHeight: 22, fontWeight: "700", color: c.ink },
  unblock: { paddingHorizontal: 16 },
}));
