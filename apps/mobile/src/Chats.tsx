import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import type { recent } from "@areun/mobile-contracts";
import type { z } from "zod";
import { roomCover } from "./client";
import { ago, Button, confirm, Cover, Empty, Heading, Icon, Note, RowBones, sheet, useTheme, useToast } from "./ui";

export type RoomItem = z.infer<typeof recent>["items"][number];
/** 웹 lib/chat-list.ts와 같은 값. 방이 이만큼 이하면 한눈에 보여 검색칸을 접는다. */
const FEW_ROOMS = 5;

/** 방이 열려 있는 작품의 표지. 채팅 목록과 마이의 “하던 대화”가 함께 쓴다. */
export function RoomCover({ item, w, h }: { item: RoomItem; w?: number; h?: number }) {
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
  return <Cover name={item.title} uri={uri} w={w} h={h} />;
}

/** 이름 끝소리에 맞춰 “와/과”를 붙인다. 한글로 끝나지 않으면 “와”로 둔다. 앱은 웹의 lib/josa.ts를 가져올 수 없다. */
function withAnd(name: string) {
  const end = name.charCodeAt(name.length - 1) - 0xac00;
  return name + (end >= 0 && end <= 11171 && end % 28 ? "과" : "와");
}

/** 웹 채팅 목록의 한 줄: 표지, 이름과 시각, 마지막 한마디. picked를 주면 여는 대신 고르는 줄이 되고 ⋮가 빠진다. */
function RoomRow({ item, open, picked, erase, erasing, busy }: {
  item: RoomItem; open: (id: string) => void; picked?: boolean; erase: () => void; erasing: boolean; busy: boolean;
}) {
  const s = useS(), { c } = useTheme();
  const { title, last, lastAt, activeGeneration } = item;
  const said = last && (last.mine ? "나: " : "") + (last.quoted ? `“${last.line}”` : last.line);
  const line = activeGeneration ? "답변을 쓰고 있어요…" : said || "대화를 시작해 보세요";
  return (
    <View style={s.item}>
      <Pressable accessibilityRole={picked === undefined ? "button" : "checkbox"} accessibilityState={{ checked: picked }} accessibilityLabel={[title, line, lastAt && ago(lastAt)].filter(Boolean).join(", ")}
        style={({ pressed }) => [s.row, pressed && s.pressed]} onPress={() => open(item.roomId)}>
        {picked !== undefined && <Tick on={picked} />}
        <RoomCover key={item.art?.id} item={item} />
        <View style={s.text}>
          <View style={s.top}>
            <Text numberOfLines={1} style={s.name}>{title}</Text>
            {lastAt && <Text style={s.time}>{ago(lastAt)}</Text>}
          </View>
          <Text numberOfLines={1} style={activeGeneration ? s.writing : said ? s.said : s.fresh}>{line}</Text>
        </View>
      </Pressable>
      {/* 메뉴에 둘 일이 삭제 하나뿐이라 누르면 바로 확인창을 띄운다. */}
      {picked === undefined && (
        <Pressable accessibilityRole="button" accessibilityLabel={`${title} 대화방 삭제`} accessibilityState={{ disabled: busy, busy: erasing }} hitSlop={2} disabled={busy}
          style={({ pressed }) => [s.more, pressed && s.pressed]} onPress={erase}>
          {erasing ? <ActivityIndicator size="small" color={c.sub} /> : <Icon name="more" size={20} />}
        </Pressable>
      )}
    </View>
  );
}

function Tick({ on }: { on: boolean }) {
  const s = useS(), { c } = useTheme();
  return <View style={[s.tick, on && s.ticked]}>{on && <Icon name="check" size={14} color={c.onBrand} />}</View>;
}

export function Chats({ rooms, loaded, busy, open, reload, explore, remove }: {
  rooms: RoomItem[]; loaded: boolean; busy: boolean; open: (id: string) => void; reload: () => void; explore: () => void;
  /** 고른 방을 지운다. 목록에서 빠지면 done을 부른다. */
  remove: (ids: string[], done: () => void) => void;
}) {
  const s = useS(), { c } = useTheme(), toast = useToast();
  const [query, search] = useState("");
  const [editing, edit] = useState(false);
  const [chosen, choose] = useState<string[]>([]);
  // ⋮로 지우는 중인 방. 실패하면 busy가 풀리면서 도는 표시도 함께 멈춘다.
  const [erasing, mark] = useState<string>();
  const key = query.trim().toLowerCase();
  const found = key ? rooms.filter((r) => r.title.toLowerCase().includes(key)) : rooms;
  // 고른 뒤 검색하거나 목록이 바뀌어도, 지금 보이는 방만 지운다.
  const picks = found.filter((r) => chosen.includes(r.roomId)).map((r) => r.roomId);
  const all = !!found.length && picks.length === found.length;
  const toggle = (id: string) => choose((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  const finish = () => {
    edit(false);
    choose([]);
  };
  const erase = (ids: string[]) => remove(ids, () => {
    finish();
    toast(`대화방 ${ids.length}개를 삭제했어요`);
  });
  async function erasePicks() {
    if (await confirm(`대화방 ${picks.length}개를 삭제할까요?`, "선택한 대화방의 대화와 기억이 모두 사라지며 되돌릴 수 없어요.", "삭제", true)) erase(picks);
  }
  async function eraseOne({ roomId, title }: RoomItem) {
    if (!(await confirm("대화방을 삭제할까요?", `${withAnd(title)} 나눈 대화가 모두 사라지며 되돌릴 수 없어요.`, "삭제", true))) return;
    mark(roomId);
    erase([roomId]);
  }
  return (
    <View style={s.page}>
      <View style={s.head}>
        <Heading right={loaded && !!rooms.length && <Button kind="text" title={editing ? "완료" : "편집"} press={editing ? finish : () => edit(true)} style={s.edit} />}>채팅</Heading>
      </View>
      {!loaded ? (busy ? <RowBones cover /> : (
        <Empty title="대화 목록을 불러오지 못했어요"><Button kind="line" icon="restore" title="다시 불러오기" press={reload} /></Empty>
      )) : !rooms.length ? (
        <Empty title="아직 시작한 대화가 없어요"><Button title="작품 둘러보기" press={explore} /></Empty>
      ) : (
        <>
          {(rooms.length > FEW_ROOMS || !!query) && (
            <View style={s.search}>
              <Icon name="search" size={16} />
              <TextInput accessibilityLabel="대화 검색" placeholder="이름으로 찾기" placeholderTextColor={c.hint} selectionColor={c.brand} keyboardAppearance={c.dark ? "dark" : "light"}
                returnKeyType="search" autoCorrect={false} style={s.input} value={query} onChangeText={search} />
              {!!query && <Pressable accessibilityRole="button" accessibilityLabel="검색어 지우기" hitSlop={2} style={s.clear} onPress={() => search("")}><Icon name="close" size={16} /></Pressable>}
            </View>
          )}
          {editing && !!found.length && (
            <View style={s.bar}>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: all }} hitSlop={2} style={s.all} onPress={() => choose(all ? [] : found.map((r) => r.roomId))}>
                <Tick on={all} />
                <Text style={s.allText}>전체 선택</Text>
              </Pressable>
              <Button kind="danger" title={picks.length ? `${picks.length}개 삭제` : "삭제"} busy={busy} disabled={!picks.length} press={() => void erasePicks()} />
            </View>
          )}
          {found.length ? (
            <View>
              {found.map((item) => (
                <RoomRow key={item.roomId} item={item} open={editing ? toggle : open} picked={editing ? chosen.includes(item.roomId) : undefined}
                  erase={() => void eraseOne(item)} erasing={busy && erasing === item.roomId} busy={busy} />
              ))}
            </View>
          ) : <Note style={s.none}>‘{query.trim()}’에 맞는 대화가 없어요</Note>}
        </>
      )}
    </View>
  );
}

const useS = sheet((c) => ({
  page: { gap: 8 },
  // 목록을 읽은 뒤 “편집”이 나타나도 아래가 밀리지 않게 자리를 잡아 둔다.
  head: { minHeight: 44, justifyContent: "center" },
  edit: { marginRight: -12, paddingHorizontal: 12 },
  search: { minHeight: 44, borderRadius: 999, borderWidth: 1, borderColor: c.field, backgroundColor: c.card, paddingLeft: 14, gap: 10, flexDirection: "row", alignItems: "center" },
  input: { flex: 1, minHeight: 42, paddingVertical: 0, fontSize: 16, color: c.ink },
  clear: { width: 44, height: 42, alignItems: "center", justifyContent: "center" },
  // 웹은 muted 바탕이지만 어두운 벌에서 옅은 위험 버튼의 글자 대비가 4.5에 못 미쳐 카드 바탕을 쓴다.
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, paddingLeft: 12, paddingRight: 4, paddingVertical: 4 },
  all: { flexShrink: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 },
  allText: { flexShrink: 1, fontSize: 14, lineHeight: 20, color: c.ink },
  tick: { width: 20, height: 20, borderRadius: 6, borderWidth: 1, borderColor: c.field, backgroundColor: c.card, alignItems: "center", justifyContent: "center" },
  ticked: { borderColor: c.brand, backgroundColor: c.brand },
  item: { flexDirection: "row", alignItems: "center" },
  row: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  more: { width: 44, height: 44, marginRight: -8, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.55 },
  text: { flex: 1, gap: 4 },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { flex: 1, fontSize: 15, lineHeight: 22, fontWeight: "700", color: c.ink },
  time: { fontSize: 12, lineHeight: 16, color: c.hint },
  said: { fontSize: 15, lineHeight: 22, color: c.sub },
  fresh: { fontSize: 13, lineHeight: 19, color: c.sub },
  writing: { fontSize: 13, lineHeight: 19, fontWeight: "500", color: c.brand },
  none: { paddingVertical: 48, alignItems: "center" },
}));
