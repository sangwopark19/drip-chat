import { StyleSheet, View } from "react-native";
import { sheet } from "./theme";
import { Bone } from "./ui";

/** 웹 화면이 첫 내용을 그릴 때까지 같은 자리에 보이는 뼈대. 빈 화면이 번쩍이지 않는다. */
export function ViewSkeleton({ kind }: { kind: "explore" | "room" | "studio" }) {
  const s = useS();
  return (
    <View pointerEvents="none" accessible accessibilityLabel="불러오는 중" style={s.cover}>
      {kind === "room" ? (
        <>
          <View style={s.bar}><Bone w={24} h={24} r={12} /><Bone w={28} h={28} r={14} /><Bone w={120} h={18} /></View>
          <View style={s.room}>
            <View style={s.name}><Bone w={28} h={28} r={14} /><Bone w={64} h={14} /></View>
            <Bone w="84%" h={96} r={18} />
            <Bone w="58%" h={44} r={18} style={s.mine} />
            <View style={s.name}><Bone w={28} h={28} r={14} /><Bone w={64} h={14} /></View>
            <Bone w="76%" h={72} r={18} />
          </View>
          <Bone h={52} r={26} style={s.input} />
        </>
      ) : kind === "studio" ? (
        <View style={s.page}><Bone w={180} h={26} /><Bone h={48} r={24} /><Bone h={120} r={16} /><Bone h={48} r={24} /></View>
      ) : (
        <>
          <View style={s.bar}><Bone w={96} h={20} /></View>
          <View style={s.page}>
            <View style={s.line}>{[52, 58, 66, 58].map((w, i) => <Bone key={i} w={w} h={36} r={18} />)}</View>
            <Bone h={380} r={12} />
            <Bone w="46%" h={24} />
            <Bone w="82%" />
          </View>
        </>
      )}
    </View>
  );
}
const useS = sheet((c) => ({
  cover: { ...StyleSheet.absoluteFill, overflow: "hidden", backgroundColor: c.bg },
  bar: { height: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16 },
  page: { gap: 16, paddingHorizontal: 16, paddingTop: 10 },
  line: { flexDirection: "row", gap: 8 },
  room: { flex: 1, gap: 12, padding: 16 },
  name: { flexDirection: "row", alignItems: "center", gap: 8 },
  mine: { alignSelf: "flex-end", marginVertical: 6 },
  input: { marginHorizontal: 12, marginBottom: 12, width: "auto" },
}));
