import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { z } from "zod";
import { useLoad, type Call } from "./load";
import { ago, Button, Empty, Heading, Note, Row, RowBones } from "./ui";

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
function Body({ title, list, empty, children }: { title: string; list: { data?: unknown; failed: boolean; note: string; reload: () => void }; empty?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <View style={s.page}>
      <Heading>{title}</Heading>
      {!!list.note && <Note>{list.note}</Note>}
      {list.data ? empty || <View>{children}</View> : list.failed
        ? <Empty icon="info" title="불러오지 못했어요"><Button small kind="line" icon="restore" title="다시 불러오기" press={list.reload} /></Empty>
        : <RowBones count={4} />}
    </View>
  );
}

export function Inbox({ call, open, settings }: { call: Call; open: (id: string) => void; settings: () => void }) {
  const list = useList(async () => inbox.parse(await call("/inbox")).items);
  const items = list.data ?? [];
  return (
    <Body title="알림함" list={list} empty={!items.length && (
      <Empty icon="bell" title="알림이 없어요"><Note>답변이 도착하면 여기에 모아 드려요.</Note><Button small kind="line" title="알림 설정" press={settings} /></Empty>
    )}>
      {items.map((item, i) => item.kind === "ad" ? (
        <Row key={item.deliveryId} icon="megaphone" title={`(광고) 아른 ${adLabels[item.category]} 소식이 있어요`} last={i === items.length - 1}
          right={<Button small kind="line" title="무료 수신거부" disabled={list.busy} press={() => list.act(async () => {
            await call("/push/unsubscribe", { optOutProof: item.optOutProof });
            await list.reload();
            list.notify("광고 수신거부를 처리했어요.");
          })} />} />
      ) : (
        <Row key={item.deliveryId} icon="chat" title="답변이 도착했어요" hint="눌러서 대화를 이어 보세요." disabled={list.busy} last={i === items.length - 1}
          press={() => list.act(async () => {
            const target = z.object({ screen: z.literal("room"), roomId: z.uuid() }).parse(await call("/resolve", { deliveryId: item.deliveryId }));
            open(target.roomId);
          })} />
      ))}
    </Body>
  );
}

export function Following({ call, explore }: { call: Call; explore: () => void }) {
  const list = useList(async () => creators.parse(await call("/preferences/creators")).items);
  const items = list.data ?? [];
  return (
    <Body title="신작 알림" list={list} empty={!items.length && (
      <Empty icon="heart" title="팔로우한 제작자가 없어요"><Button small kind="line" title="작품 둘러보기" press={explore} /></Empty>
    )}>
      <Note style={s.lead}>일반 작품 신작만 알려 드려요. 설정에서 광고 알림도 켜야 받을 수 있어요.</Note>
      {items.map((creator, i) => (
        <Row key={creator.id} title={`‘${creator.title}’ 제작자`} on={creator.selected} disabled={list.busy} last={i === items.length - 1}
          toggle={(enabled) => list.act(async () => {
            await call("/preferences/creators/" + creator.id, enabled ? {} : undefined, enabled ? "PUT" : "DELETE");
            await list.reload();
          })} />
      ))}
    </Body>
  );
}

export function Blocks({ call }: { call: Call }) {
  const list = useList(async () => blocked.parse(await call("/blocks")).items);
  const items = list.data ?? [];
  return (
    <Body title="차단 관리" list={list} empty={!items.length && <Empty icon="ban" title="차단한 대상이 없어요" />}>
      {items.map((item, i) => {
        const kind = item.kind === "user" ? "제작자" : "작품";
        return (
          <Row key={item.ref} title={item.name ?? kind} hint={[item.name && kind, item.createdAt && ago(item.createdAt) + " 차단"].filter(Boolean).join(" · ")} last={i === items.length - 1}
            right={<Button small kind="line" title="차단 해제" label={(item.name ?? kind) + " 차단 해제"} disabled={list.busy} press={() => list.act(async () => {
              await call("/blocks/" + item.kind + "/" + item.ref, undefined, "DELETE");
              await list.reload();
            })} />} />
        );
      })}
    </Body>
  );
}

const s = StyleSheet.create({ page: { gap: 18 }, lead: { paddingBottom: 8 } });
