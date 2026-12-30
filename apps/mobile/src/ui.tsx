import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import {
  ActivityIndicator, Alert, Animated, Image, Platform, Pressable, StyleSheet, Switch, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle,
} from "react-native";

const android = Platform.OS === "android";
/** 웹 globals.css의 라이트 토큰. 웹 색이 바뀌면 함께 고친다. */
export const c = {
  bg: "#fffcfa", card: "#ffffff", ink: "#241f26", sub: "#645a63", line: "#e3dadd", hair: "#ece5e7",
  brand: "#9a2963", tint: "#f7ebf0", muted: "#f5f1f0", field: "#aaa1ad", danger: "#ac2438", hint: "#8d8390",
};

// scripts/mobile/icons.mjs가 웹과 같은 lucide 원본에서 만든다.
const icons = {
  search: require("../assets/ui/search.png"), close: require("../assets/ui/close.png"),
  right: require("../assets/ui/right.png"), down: require("../assets/ui/down.png"), left: require("../assets/ui/left.png"),
  bell: require("../assets/ui/bell.png"), settings: require("../assets/ui/settings.png"), coins: require("../assets/ui/coins.png"),
  clock: require("../assets/ui/clock.png"), stamp: require("../assets/ui/stamp.png"), user: require("../assets/ui/user.png"),
  mail: require("../assets/ui/mail.png"), eye: require("../assets/ui/eye.png"), eyeOff: require("../assets/ui/eyeOff.png"),
  check: require("../assets/ui/check.png"), shield: require("../assets/ui/shield.png"), lock: require("../assets/ui/lock.png"),
  ban: require("../assets/ui/ban.png"), heart: require("../assets/ui/heart.png"), megaphone: require("../assets/ui/megaphone.png"),
  file: require("../assets/ui/file.png"), logout: require("../assets/ui/logout.png"), receipt: require("../assets/ui/receipt.png"),
  chat: require("../assets/ui/chat.png"), restore: require("../assets/ui/restore.png"), pen: require("../assets/ui/pen.png"),
  trash: require("../assets/ui/trash.png"), image: require("../assets/ui/image.png"), voice: require("../assets/ui/voice.png"),
  devices: require("../assets/ui/devices.png"), link: require("../assets/ui/link.png"), info: require("../assets/ui/info.png"),
  kakao: require("../assets/ui/kakao.png"), apple: require("../assets/ui/apple.png"), google: require("../assets/ui/google.png"),
} as const;
export type IconName = keyof typeof icons;
export function Icon({ name, size = 18, color = c.sub }: { name: IconName; size?: number; color?: string | null }) {
  return <Image accessible={false} source={icons[name]} style={[{ width: size, height: size }, color !== null && { tintColor: color }]} />;
}

export const number = (n: number) => n.toLocaleString("ko-KR");
export function ago(date: string) {
  const min = Math.floor((Date.now() - Date.parse(date)) / 60_000);
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  if (min < 1440) return `${Math.floor(min / 60)}시간 전`;
  if (min < 43_200) return `${Math.floor(min / 1440)}일 전`;
  return new Date(date).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" });
}

/** 되돌리기 어려운 일은 한 번 더 묻는다. */
export function confirm(title: string, description: string, action: string, danger = false) {
  return new Promise<boolean>((resolve) => {
    Alert.alert(
      title,
      description,
      [
        { text: "취소", onPress: () => resolve(false), style: "cancel" },
        { text: action, onPress: () => resolve(true), style: danger ? "destructive" : "default" },
      ],
      { cancelable: false },
    );
  });
}

/** 화면 제목. 웹 휴대폰 화면의 24px 제목과 같다. */
export function Heading({ children, serif, right }: { children: string; serif?: boolean; right?: ReactNode }) {
  return (
    <View style={s.headingRow}>
      <Text accessibilityRole="header" style={[s.heading, serif && s.serif]}>{children}</Text>
      {right}
    </View>
  );
}
export function Note({ children, tone, style }: { children: ReactNode; tone?: "danger"; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={style}>
      <Text lineBreakStrategyIOS="hangul-word" accessibilityRole={tone && "alert"} accessibilityLiveRegion="polite" style={[s.note, tone && s.danger]}>{children}</Text>
    </View>
  );
}

type ButtonProps = {
  title: string; press: () => void; busy?: boolean; disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>;
  /** main: 브랜드 채움, line: 테두리, soft: 옅은 바탕, danger: 되돌릴 수 없는 행동 */
  kind?: "main" | "line" | "soft" | "danger"; small?: boolean; label?: string;
};
export function Button({ title, press, busy, disabled, icon, kind = "main", small, style, label }: ButtonProps) {
  const ink = kind === "main" || kind === "danger" ? "#fff" : c.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      hitSlop={small ? 6 : 0} disabled={disabled || busy} onPress={press}
      style={({ pressed }) => [s.button, small && s.small, kind === "danger" ? s.dangerFill : s[kind], (disabled || pressed) && s.dim, style]}>
      {busy ? <ActivityIndicator size="small" color={ink} /> : icon && <Icon name={icon} size={small ? 14 : 18} color={ink} />}
      <Text numberOfLines={1} style={[s.buttonText, small && s.smallText, { color: ink }]}>{title}</Text>
    </Pressable>
  );
}

/** 라벨이 위에 있는 입력칸. 비밀번호는 보기 버튼을 붙인다. */
export function Field({ label, hint, right, secret, ...props }: TextInputProps & { ref?: Ref<TextInput>; label: string; hint?: string; right?: ReactNode; secret?: boolean }) {
  const [focused, focus] = useState(false), [shown, show] = useState(false);
  return (
    <View style={s.fieldBox}>
      <View style={s.between}>
        <Text style={s.label}>{label}</Text>
        {hint ? <Text style={s.hint}>{hint}</Text> : right}
      </View>
      <View style={[s.input, focused && s.focused, props.editable === false && s.dim]}>
        <TextInput accessibilityLabel={label} placeholderTextColor={c.hint} {...props} secureTextEntry={secret && !shown} style={s.inputText}
          onFocus={(e) => { focus(true); props.onFocus?.(e); }} onBlur={(e) => { focus(false); props.onBlur?.(e); }} />
        {secret && (
          <Pressable accessibilityRole="button" accessibilityLabel={shown ? "비밀번호 숨기기" : "비밀번호 보기"} hitSlop={10} onPress={() => show(!shown)}>
            <Icon name={shown ? "eyeOff" : "eye"} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

/** 웹 마이·설정의 상자 없는 줄 목록 */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <View accessibilityLabel={title}>
      {!!title && <Text accessibilityRole="header" style={s.groupTitle}>{title}</Text>}
      {children}
    </View>
  );
}
type RowProps = {
  icon?: IconName; title: string; hint?: string; value?: string; press?: () => void; last?: boolean; danger?: boolean;
  /** 켜고 끄는 줄 */
  on?: boolean; toggle?: (value: boolean) => void; disabled?: boolean; right?: ReactNode;
};
export function Row({ icon, title, hint, value, press, last, danger, on, toggle, disabled, right }: RowProps) {
  const body = (
    <>
      {icon && <Icon name={icon} color={danger ? c.danger : c.sub} />}
      <View style={s.rowText}>
        <Text style={[s.rowTitle, !!hint && s.strong, danger && s.danger]}>{title}</Text>
        {!!hint && <Text lineBreakStrategyIOS="hangul-word" style={s.rowHint}>{hint}</Text>}
      </View>
      {!!value && <Text style={s.rowValue}>{value}</Text>}
      {right}
      {toggle && (
        <Switch accessibilityLabel={title} value={!!on} disabled={disabled} onValueChange={toggle}
          // 안드로이드의 꺼진 스위치는 연한 색에서 배경에 묻히고, 못 바꾸는 상태도 흐려지지 않는다.
          style={android && disabled && s.locked}
          trackColor={{ true: c.brand, false: android ? c.field : c.line }} thumbColor="#fff" ios_backgroundColor={c.line} />
      )}
      {press && <Icon name="right" size={16} color={c.field} />}
    </>
  );
  const style = [s.row, !last && s.rowLine];
  return press ? (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={press} style={({ pressed }) => [style, pressed && s.pressed]}>{body}</Pressable>
  ) : <View style={style}>{body}</View>;
}

/** 밑줄 탭(로그인·상점)과 알약 세그먼트(알림함) */
export function Tabs<T extends string>({ items, value, change, pill, disabled }: { items: readonly T[]; value: T; change: (value: T) => void; pill?: boolean; disabled?: boolean }) {
  return (
    <View accessibilityRole="tablist" style={pill ? s.segments : s.tabs}>
      {items.map((item) => (
        <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: item === value }} disabled={disabled} onPress={() => change(item)}
          style={pill ? [s.segment, item === value && s.segmentOn] : [s.tab, item === value && s.tabOn]}>
          <Text style={[s.tabText, item === value && (pill ? s.ink : s.brand)]}>{item}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Avatar({ name, uri, size = 50 }: { name: string; uri?: string; size?: number }) {
  const box = { width: size, height: size, borderRadius: size / 2 };
  // 세로 표지는 얼굴이 위에 있다. 웹처럼 위쪽을 기준으로 자른다.
  const [tall, setTall] = useState(4 / 3);
  return uri ? (
    <View style={[s.avatar, s.face, box]}>
      <Image accessible={false} style={{ width: size, height: size * tall }} source={{ uri }}
        onLoad={({ nativeEvent: { source } }) => source.width > 0 && setTall(Math.max(1, source.height / source.width))} />
    </View>
  ) : (
    <View style={[s.avatar, box]}><Text style={[s.initial, { fontSize: size * 0.38 }]}>{Array.from(name.trim())[0] ?? "아"}</Text></View>
  );
}

export function Empty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}><Icon name={icon} size={24} color={c.brand} /></View>
      <Text style={s.emptyTitle}>{title}</Text>
      {!!children && <View style={s.emptyNext}>{children}</View>}
    </View>
  );
}

/** 불러오는 동안 자리를 지키는 옅은 상자. 값이 오면 같은 자리에 내용이 들어선다. */
export function Bone({ w = "100%", h = 14, r = 6, style }: { w?: number | `${number}%`; h?: number; r?: number; style?: StyleProp<ViewStyle> }) {
  const [glow] = useState(() => new Animated.Value(1));
  const loop = useRef<Animated.CompositeAnimation>(undefined);
  useEffect(() => {
    loop.current = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 0.45, duration: 750, useNativeDriver: true }),
      Animated.timing(glow, { toValue: 1, duration: 750, useNativeDriver: true }),
    ]));
    loop.current.start();
    return () => loop.current?.stop();
  }, [glow]);
  return <Animated.View accessible={false} style={[{ width: w, height: h, borderRadius: r, backgroundColor: "#eee7e8", opacity: glow }, style]} />;
}
export function RowBones({ count = 5, avatar }: { count?: number; avatar?: boolean }) {
  return (
    <View accessibilityLabel="불러오는 중" accessible>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={s.boneRow}>
          {avatar && <Bone w={50} h={50} r={25} />}
          <View style={s.boneText}><Bone w="42%" h={16} /><Bone w="78%" /></View>
        </View>
      ))}
    </View>
  );
}

export const serif = Platform.select({ ios: "AppleMyungjo", default: "serif" });
const s = StyleSheet.create({
  headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 34 },
  heading: { flexShrink: 1, fontSize: 24, lineHeight: 32, fontWeight: "700", letterSpacing: -0.6, color: c.ink },
  serif: { letterSpacing: -0.4 },
  note: { fontSize: 14, lineHeight: 21, color: c.sub },
  danger: { color: c.danger }, brand: { color: c.brand }, ink: { color: c.ink },
  button: { minHeight: 48, paddingHorizontal: 18, borderRadius: 12, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  small: { minHeight: 34, paddingHorizontal: 14, borderRadius: 17, gap: 5 },
  main: { backgroundColor: c.brand },
  line: { backgroundColor: c.card, borderWidth: 1, borderColor: c.line },
  soft: { backgroundColor: c.muted },
  dangerFill: { backgroundColor: c.danger },
  buttonText: { fontSize: 15, fontWeight: "600", flexShrink: 1 },
  smallText: { fontSize: 13 },
  dim: { opacity: 0.5 },
  fieldBox: { gap: 8 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  label: { fontSize: 14, fontWeight: "600", color: c.ink },
  hint: { fontSize: 12, color: c.sub },
  input: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, borderWidth: 1, borderRadius: 12, borderColor: c.field, backgroundColor: c.card },
  focused: { borderColor: c.brand },
  // 위아래로 조금 넘치게 두어 키보드가 올라올 때 테두리까지 함께 보이게 한다.
  inputText: { flex: 1, minHeight: 58, marginVertical: -7, paddingVertical: 0, fontSize: 16, color: c.ink },
  card: { borderRadius: 16, borderWidth: 1, borderColor: c.hair, backgroundColor: c.card, padding: 18, gap: 8 },
  groupTitle: { fontSize: 16, fontWeight: "700", letterSpacing: -0.3, color: c.ink, paddingBottom: 4 },
  row: { minHeight: 56, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 12 },
  locked: { opacity: 0.4 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line },
  pressed: { opacity: 0.55 },
  rowText: { flex: 1, gap: 3 },
  rowTitle: { fontSize: 15, lineHeight: 21, color: c.ink },
  strong: { fontWeight: "600" },
  rowHint: { fontSize: 13, lineHeight: 19, color: c.sub },
  rowValue: { maxWidth: "46%", fontSize: 13, color: c.sub, textAlign: "right" },
  tabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line },
  tab: { flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderColor: "transparent" },
  tabOn: { borderColor: c.brand },
  tabText: { fontSize: 15, fontWeight: "600", color: c.sub },
  segments: { flexDirection: "row", padding: 4, borderRadius: 24, backgroundColor: c.muted },
  segment: { flex: 1, minHeight: 38, alignItems: "center", justifyContent: "center", borderRadius: 20 },
  segmentOn: { backgroundColor: c.card, shadowColor: "#000", shadowOpacity: 0.07, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  avatar: { backgroundColor: c.tint, alignItems: "center", justifyContent: "center" },
  face: { justifyContent: "flex-start", overflow: "hidden" },
  initial: { fontWeight: "700", color: c.brand },
  empty: { alignItems: "center", gap: 10, paddingVertical: 56, paddingHorizontal: 20 },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: c.tint, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  emptyNext: { alignSelf: "stretch", alignItems: "center", gap: 10, marginTop: 8 },
  emptyTitle: { fontSize: 16, fontWeight: "600", color: c.ink, textAlign: "center" },
  boneRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  boneText: { flex: 1, gap: 9 },
});
