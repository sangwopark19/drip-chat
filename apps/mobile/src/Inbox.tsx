import { useState } from "react";
import { Switch, Pressable, StyleSheet, Text, View } from "react-native";
import { z } from "zod";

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
const blocked = z.object({ items: z.array(z.object({ kind: z.enum(["character", "user"]), ref: z.string() })) });
type Props = {
  call: (path: string, body?: unknown, method?: string, key?: string) => Promise<unknown>;
  open: (id: string) => void;
};
export function Inbox({ call, open }: Props) {
  const [list, set] = useState<z.infer<typeof inbox>["items"]>();
  const [blocks, update] = useState<z.infer<typeof blocked>["items"]>();
  const [following, choose] = useState<z.infer<typeof creators>["items"]>();
  const [note, notify] = useState("");
  const attempt = (fn: () => Promise<void>) => {
    notify("");
    fn().catch(() => notify("지금은 열 수 없어요. 새로고침해 주세요."));
  };
  const loadBlocks = async () => update(blocked.parse(await call("/blocks")).items);
  const loadFollowing = async () => choose(creators.parse(await call("/preferences/creators")).items);
  return (
    <View style={s.stack}>
      <Pressable style={s.button} onPress={() => attempt(async () => set(inbox.parse(await call("/inbox")).items))}>
        <Text style={s.title}>알림함</Text>
      </Pressable>
      {list?.length === 0 && <Text>새 알림이 없어요.</Text>}
      {list?.map((item) =>
        item.kind === "ad" ? (
          <View key={item.deliveryId}>
            <Text>(광고) 아른 · {adLabels[item.category]} 소식이 있어요.</Text>
            <Pressable
              style={s.button}
              onPress={() =>
                attempt(async () => {
                  await call("/push/unsubscribe", { optOutProof: item.optOutProof });
                  set(undefined);
                  notify("광고 수신거부를 처리했어요.");
                })
              }
            >
              <Text>무료 수신거부</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            key={item.deliveryId}
            style={s.button}
            onPress={() =>
              attempt(async () => {
                const target = z
                  .object({ screen: z.literal("room"), roomId: z.uuid() })
                  .parse(await call("/resolve", { deliveryId: item.deliveryId }));
                open(target.roomId);
              })
            }
          >
            <Text>답변이 도착했어요. 대화 열기 ›</Text>
          </Pressable>
        ),
      )}
      <Pressable style={s.button} onPress={() => attempt(loadFollowing)}>
        <Text style={s.title}>팔로우한 제작자 신작 알림</Text>
      </Pressable>
      {following && <Text>일반 작품 신작만 받아요. 광고 알림에도 동의해야 해요.</Text>}
      {following?.length === 0 && <Text>알림을 신청할 수 있는 제작자가 없어요.</Text>}
      {following?.map((c) => (
        <View key={c.id}>
          <Text>‘{c.title}’ 제작자</Text>
          <Switch
            value={c.selected}
            onValueChange={(enabled) =>
              attempt(async () => {
                await call("/preferences/creators/" + c.id, enabled ? {} : undefined, enabled ? "PUT" : "DELETE");
                await loadFollowing();
              })
            }
          />
        </View>
      ))}
      <Pressable style={s.button} onPress={() => attempt(loadBlocks)}>
        <Text style={s.title}>차단 관리</Text>
      </Pressable>
      {blocks?.length === 0 && <Text>차단한 대상이 없어요.</Text>}
      {blocks?.map((x) => (
        <Pressable
          key={x.ref}
          style={s.button}
          onPress={() =>
            attempt(async () => {
              await call("/blocks/" + x.kind + "/" + x.ref, undefined, "DELETE");
              await loadBlocks();
            })
          }
        >
          <Text>{x.kind === "user" ? "제작자" : "작품"} 차단 해제</Text>
        </Pressable>
      ))}
      {!!note && <Text accessibilityRole="alert">{note}</Text>}
    </View>
  );
}
const s = StyleSheet.create({
  stack: { gap: 12 },
  button: { minHeight: 48, borderRadius: 14, backgroundColor: "#f6f2fb", justifyContent: "center", alignItems: "center" },
  title: { fontSize: 16, fontWeight: "700", color: "#7044b3" },
});
