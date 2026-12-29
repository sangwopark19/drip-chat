import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import type { recent } from "@areun/mobile-contracts";
import type { z } from "zod";
import { roomCover } from "./client";
import { ago, Avatar, Button, c, confirm, Empty, Group, Heading, Icon, Note, RowBones } from "./ui";

export type RoomItem = z.infer<typeof recent>["items"][number];
const RESUME = 3;

export function RoomAvatar({ item, size }: { item: RoomItem; size?: number }) {
  const [uri, setUri] = useState<string>();
  const workId = item.art?.workId, id = item.art?.id;
  useEffect(() => {
    if (!workId || !id) return;
    const request = new AbortController();
    void roomCover(workId, id, request.signal).then((src) => {
      if (!request.signal.aborted) setUri(src);
    }).catch(() => {});
    return () => request.abort();
  }, [workId, id]);
  return <Avatar name={item.title} uri={uri} size={size} />;
}

/** 웹 채팅 목록의 한 줄: 이름과 시각, 장면, 마지막 한마디. picked를 주면 여는 대신 고르는 줄이 된다. */
export function RoomRow({ item, open, last, picked }: { item: RoomItem; open: (id: string) => void; last?: boolean; picked?: boolean }) {
  const { title, scene, last: line, lastAt, activeGeneration } = item;
  return (
    <Pressable accessibilityRole={picked === undefined ? "button" : "checkbox"} accessibilityState={{ checked: picked }} accessibilityLabel={[title, scene, line?.line].filter(Boolean).join(", ")}
      style={({ pressed }) => [s.row, !last && s.line, pressed && s.pressed]} onPress={() => open(item.roomId)}>
      {picked !== undefined && <Tick on={picked} />}
      <RoomAvatar key={item.art?.id} item={item} />
      <View style={s.text}>
        <View style={s.top}>
          <Text numberOfLines={1} style={s.name}>{title}</Text>
          {lastAt && <Text style={s.time}>{ago(lastAt)}</Text>}
        </View>
        {!!scene && <Text numberOfLines={1} style={s.scene}>{scene}</Text>}
        {activeGeneration ? <Text style={s.writing}>답변을 쓰고 있어요…</Text> : line ? (
          <View style={s.quote}>
            {line.mine && <Text style={s.mine}>나</Text>}
            <Text numberOfLines={1} style={s.said}>{line.quoted ? `“${line.line}”` : line.line}</Text>
          </View>
        ) : <Text style={s.said}>{item.position ? "읽던 곳부터 이어보기" : "대화 이어보기"}</Text>}
      </View>
    </Pressable>
  );
}

function Tick({ on }: { on: boolean }) {
  return <View style={[s.tick, on && s.ticked]}>{on && <Icon name="check" size={14} color="#fff" />}</View>;
}

export function Chats({ rooms, loaded, busy, open, reload, explore, remove }: {
  rooms: RoomItem[]; loaded: boolean; busy: boolean; open: (id: string) => void; reload: () => void; explore: () => void;
  /** 고른 방을 지운다. 목록에서 빠지면 done을 부른다. */
  remove: (ids: string[], done: () => void) => void;
}) {
  const [query, search] = useState("");
  const [editing, edit] = useState(false);
  const [chosen, choose] = useState<string[]>([]);
  const key = query.trim().toLowerCase();
  const found = key ? rooms.filter((r) => [r.title, r.scene].some((text) => text?.toLowerCase().includes(key))) : rooms;
  // 고른 뒤 검색하거나 목록이 바뀌어도, 지금 보이는 방만 지운다.
  const picks = found.filter((r) => chosen.includes(r.roomId)).map((r) => r.roomId);
  const all = !!found.length && picks.length === found.length;
  const toggle = (id: string) => choose((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  const finish = () => {
    edit(false);
    choose([]);
  };
  async function erase() {
    if (await confirm(`대화방 ${picks.length}개를 삭제할까요?`, "선택한 대화방의 대화와 기억이 모두 사라지며 되돌릴 수 없어요.", "삭제", true)) remove(picks, finish);
  }
  const list = (items: RoomItem[]) => items.map((item, i) => (
    <RoomRow key={item.roomId} item={item} last={i === items.length - 1} open={editing ? toggle : open} picked={editing ? chosen.includes(item.roomId) : undefined} />
  ));
  return (
    <View style={s.page}>
      <Heading right={loaded && !!rooms.length && (
        <Pressable accessibilityRole="button" hitSlop={10} style={({ pressed }) => [s.edit, pressed && s.pressed]} onPress={editing ? finish : () => edit(true)}>
          <Text style={s.editText}>{editing ? "완료" : "편집"}</Text>
        </Pressable>
      )}>채팅</Heading>
      {!loaded ? (busy ? <RowBones avatar /> : (
        <Empty icon="chat" title="대화 목록을 불러오지 못했어요"><Button small kind="line" icon="restore" title="다시 불러오기" press={reload} /></Empty>
      )) : !rooms.length ? (
        <Empty icon="chat" title="아직 시작한 대화가 없어요"><Button title="캐릭터 둘러보기" press={explore} style={s.wide} /></Empty>
      ) : (
        <>
          <View style={s.search}>
            <Icon name="search" size={16} />
            <TextInput accessibilityLabel="대화 검색" placeholder="이름, 시작 설정으로 검색" placeholderTextColor={c.hint} returnKeyType="search"
              autoCorrect={false} style={s.input} value={query} onChangeText={search} />
            {!!query && <Pressable accessibilityRole="button" accessibilityLabel="검색어 지우기" hitSlop={12} onPress={() => search("")}><Icon name="close" size={16} /></Pressable>}
          </View>
          {editing && !!found.length && (
            <View style={s.bar}>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: all }} hitSlop={10} style={s.all} onPress={() => choose(all ? [] : found.map((r) => r.roomId))}>
                <Tick on={all} />
                <Text style={s.allText}>전체 선택</Text>
              </Pressable>
              <Button small kind="danger" title={picks.length ? `${picks.length}개 삭제` : "삭제"} busy={busy} disabled={!picks.length} press={() => void erase()} />
            </View>
          )}
          {key || editing ? (found.length ? <View>{list(found)}</View> : <Note style={s.none}>‘{query.trim()}’에 맞는 대화가 없어요</Note>) : (
            <>
              <Section title="이어서 대화하기">{list(rooms.slice(0, RESUME))}</Section>
              {rooms.length > RESUME && <Section title="지난 대화">{list(rooms.slice(RESUME))}</Section>}
            </>
          )}
        </>
      )}
    </View>
  );
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <Group><Text accessibilityRole="header" style={s.section}>{title}</Text>{children}</Group>;
}

const s = StyleSheet.create({
  page: { gap: 18 },
  search: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: c.field, backgroundColor: c.card, paddingHorizontal: 14, gap: 10, flexDirection: "row", alignItems: "center" },
  input: { flex: 1, minHeight: 46, paddingVertical: 0, fontSize: 16, color: c.ink },
  edit: { minHeight: 34, justifyContent: "center", paddingHorizontal: 4 },
  editText: { fontSize: 14, fontWeight: "600", color: c.ink },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 12, backgroundColor: c.muted, paddingHorizontal: 12, paddingVertical: 8 },
  all: { flexDirection: "row", alignItems: "center", gap: 10 },
  allText: { fontSize: 14, color: c.ink },
  tick: { width: 20, height: 20, borderRadius: 6, borderWidth: 1, borderColor: c.field, backgroundColor: c.card, alignItems: "center", justifyContent: "center" },
  ticked: { borderColor: c.brand, backgroundColor: c.brand },
  section: { fontSize: 15, fontWeight: "600", color: c.sub, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line },
  pressed: { opacity: 0.55 },
  text: { flex: 1, gap: 4 },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: "600", color: c.ink },
  time: { fontSize: 12, color: c.sub },
  scene: { fontSize: 14, color: c.ink },
  quote: { flexDirection: "row", alignItems: "center", gap: 6 },
  said: { flexShrink: 1, fontSize: 13, color: c.sub },
  writing: { fontSize: 13, fontWeight: "500", color: c.brand },
  mine: { overflow: "hidden", borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1, fontSize: 10, fontWeight: "600", color: c.sub, backgroundColor: c.muted },
  none: { paddingVertical: 48, alignItems: "center" },
  wide: { alignSelf: "stretch", marginTop: 10 },
});
