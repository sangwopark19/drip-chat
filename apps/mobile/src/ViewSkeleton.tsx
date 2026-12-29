import { StyleSheet, View } from "react-native";
import { Bone, c } from "./ui";

/** 웹 화면이 첫 내용을 그릴 때까지 같은 자리에 보이는 뼈대. 흰 화면이 번쩍이지 않는다. */
export function ViewSkeleton({ kind }: { kind: "explore" | "room" | "studio" }) {
  return (
    <View pointerEvents="none" accessible accessibilityLabel="불러오는 중" style={s.cover}>
      {kind === "room" ? (
        <>
          <View style={s.bar}><Bone w={24} h={24} r={12} /><Bone w={36} h={36} r={18} /><Bone w={120} h={18} /></View>
          <View style={s.room}><Bone w="88%" /><Bone w="72%" /><Bone w="80%" /><Bone w="55%" h={44} r={14} style={s.mine} /><Bone w="90%" /><Bone w="64%" /></View>
          <Bone h={52} r={26} style={s.input} />
        </>
      ) : kind === "studio" ? (
        <View style={s.page}><Bone w={180} h={26} /><Bone h={48} r={12} /><Bone h={120} r={12} /><Bone h={48} r={12} /></View>
      ) : (
        <>
          <View style={s.bar}><Bone w={96} h={22} /></View>
          <View style={s.page}>
            <View style={s.line}><Bone w={34} h={18} /><Bone w={46} h={18} /><Bone w={46} h={18} /></View>
            <Bone h={92} r={14} />
            <View style={s.line}>{[52, 58, 66, 58].map((w, i) => <Bone key={i} w={w} h={36} r={18} />)}</View>
            <View style={s.grid}>
              {[0, 1, 2, 3].map((i) => <View key={i} style={s.work}><Bone h={210} r={12} /><Bone w="70%" h={16} /><Bone w="92%" h={12} /></View>)}
            </View>
          </View>
        </>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFill, overflow: "hidden", backgroundColor: c.bg },
  bar: { height: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18 },
  page: { gap: 16, paddingHorizontal: 18, paddingTop: 10 },
  line: { flexDirection: "row", gap: 10 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, rowGap: 22 },
  work: { width: "48.5%", gap: 8 },
  room: { flex: 1, gap: 14, padding: 18 }, mine: { alignSelf: "flex-end", marginVertical: 8 },
  input: { marginHorizontal: 12, marginBottom: 12, width: "auto" },
});
