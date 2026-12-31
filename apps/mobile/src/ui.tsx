import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import {
  AccessibilityInfo, ActivityIndicator, Alert, Animated, Image, Platform, Pressable, StyleSheet, Switch, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle,
} from "react-native";
import { palettes, sheet, useTheme } from "./theme";

export { sheet, themeNames, themes, useTheme, type Palette, type ThemeChoice } from "./theme";
/** @deprecated 아직 옮기지 않은 화면용. 테마를 따르지 않는다. `useTheme().c`와 `sheet`를 쓴다. */
export const c = palettes.dark;
const android = Platform.OS === "android";
/** 보이는 높이가 44인 누름 자리에 안드로이드만 2씩 더해 48dp를 맞춘다. */
const reach = android ? 2 : 0;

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
  home: require("../assets/ui/home.png"), plus: require("../assets/ui/plus.png"), more: require("../assets/ui/more.png"),
  gift: require("../assets/ui/gift.png"), gear: require("../assets/ui/gear.png"),
  kakao: require("../assets/ui/kakao.png"), apple: require("../assets/ui/apple.png"), google: require("../assets/ui/google.png"),
} as const;
export type IconName = keyof typeof icons;
/** color를 안 주면 보조 글색, null이면 원래 색 그대로 그린다. */
export function Icon({ name, size = 18, color }: { name: IconName; size?: number; color?: string | null }) {
  const { c } = useTheme();
  return <Image accessible={false} source={icons[name]} style={[{ width: size, height: size }, color !== null && { tintColor: color ?? c.sub }]} />;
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
export function Heading({ children, right }: { children: string; right?: ReactNode }) {
  const s = useS();
  return (
    <View style={s.headingRow}>
      <Text accessibilityRole="header" style={s.heading}>{children}</Text>
      {right}
    </View>
  );
}
export function Note({ children, tone, style }: { children: ReactNode; tone?: "danger"; style?: StyleProp<ViewStyle> }) {
  const s = useS();
  return (
    <View style={style}>
      <Text lineBreakStrategyIOS="hangul-word" accessibilityRole={tone && "alert"} accessibilityLiveRegion="polite" style={[s.note, tone && s.danger]}>{children}</Text>
    </View>
  );
}

type ButtonProps = {
  title: string; press: () => void; busy?: boolean; disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>;
  /**
   * main: 화면에서 가장 중요한 하나(로즈 채움, 48). 한 화면에 하나만 둔다.
   * line: 보조(테두리), soft: 덜 중요한 채움, text: 글자만, danger: 되돌릴 수 없는 행동(옅은 위험 바탕). 모두 44.
   */
  kind?: "main" | "line" | "soft" | "text" | "danger";
  /** 줄 안처럼 자리가 좁을 때. 보이는 높이는 36이고 누름 자리는 44다. */
  small?: boolean; label?: string;
};
export function Button({ title, press, busy, disabled, icon, kind = "main", small, style, label }: ButtonProps) {
  const s = useS(), { c } = useTheme();
  const ink = kind === "main" ? c.onBrand : kind === "danger" ? c.danger : c.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      hitSlop={(small ? 4 : 0) + reach} disabled={disabled || busy} onPress={press}
      style={({ pressed }) => [s.button, kind === "main" && s.cta, small && s.small, kind === "danger" ? s.dangerFill : s[kind], (disabled || pressed) && s.dim, style]}>
      {busy ? <ActivityIndicator size="small" color={ink} /> : icon && <Icon name={icon} size={small ? 14 : 18} color={ink} />}
      <Text numberOfLines={1} style={[s.buttonText, kind === "main" && s.ctaText, small && s.smallText, { color: ink }]}>{title}</Text>
    </Pressable>
  );
}

/** 라벨이 위에 있는 입력칸. 비밀번호는 보기 버튼을 붙인다. */
export function Field({ label, hint, right, secret, ...props }: TextInputProps & { ref?: Ref<TextInput>; label: string; hint?: string; right?: ReactNode; secret?: boolean }) {
  const s = useS(), { c } = useTheme();
  const [focused, focus] = useState(false), [shown, show] = useState(false);
  return (
    <View style={s.fieldBox}>
      <View style={s.between}>
        <Text style={s.label}>{label}</Text>
        {hint ? <Text style={s.hint}>{hint}</Text> : right}
      </View>
      <View style={[s.input, focused && s.focused, props.editable === false && s.dim]}>
        <TextInput accessibilityLabel={label} placeholderTextColor={c.hint} selectionColor={c.brand} keyboardAppearance={c.dark ? "dark" : "light"} {...props}
          secureTextEntry={secret && !shown} style={s.inputText}
          onFocus={(e) => { focus(true); props.onFocus?.(e); }} onBlur={(e) => { focus(false); props.onBlur?.(e); }} />
        {secret && (
          <Pressable accessibilityRole="button" accessibilityLabel={shown ? "비밀번호 숨기기" : "비밀번호 보기"} hitSlop={13} onPress={() => show(!shown)}>
            <Icon name={shown ? "eyeOff" : "eye"} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

/** 테두리로 구분하는 상자. 되돌릴 수 없는 일이 든 카드는 danger로 테두리와 제목을 바꾼다. */
export function Card({ children, title, danger, style }: { children: ReactNode; title?: string; danger?: boolean; style?: StyleProp<ViewStyle> }) {
  const s = useS();
  return (
    <View style={[s.card, danger && s.cardDanger, style]}>
      {!!title && <Text accessibilityRole="header" style={[s.groupTitle, danger && s.danger]}>{title}</Text>}
      {children}
    </View>
  );
}

/** 웹 마이·설정의 상자 없는 줄 목록 */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  const s = useS();
  return (
    <View accessibilityLabel={title}>
      {!!title && <Text accessibilityRole="header" style={[s.groupTitle, s.groupGap]}>{title}</Text>}
      {children}
    </View>
  );
}
type RowProps = {
  icon?: IconName; title: string; hint?: string; value?: string; press?: () => void; last?: boolean; danger?: boolean;
  /** 마이의 메뉴 줄처럼 낮고(48) 이름이 보통 굵기인 줄 */
  slim?: boolean;
  /** 켜고 끄는 줄 */
  on?: boolean; toggle?: (value: boolean) => void; disabled?: boolean; right?: ReactNode;
};
export function Row({ icon, title, hint, value, press, last, danger, slim, on, toggle, disabled, right }: RowProps) {
  const s = useS(), { c } = useTheme();
  const body = (
    <>
      {icon && <Icon name={icon} color={danger ? c.danger : c.sub} />}
      <View style={s.rowText}>
        <Text style={[s.rowTitle, slim && s.plain, danger && s.danger]}>{title}</Text>
        {!!hint && <Text lineBreakStrategyIOS="hangul-word" style={s.rowHint}>{hint}</Text>}
      </View>
      {!!value && <Text style={s.rowValue}>{value}</Text>}
      {right}
      {toggle && (
        <Switch accessibilityLabel={title} value={!!on} disabled={disabled} onValueChange={toggle}
          // 안드로이드는 못 바꾸는 스위치가 흐려지지 않는다.
          style={android && disabled && s.locked}
          trackColor={{ true: c.brand, false: c.field }} thumbColor={on ? c.knobOn : c.knobOff} ios_backgroundColor={c.field} />
      )}
      {press && <Icon name="right" size={16} color={c.hint} />}
    </>
  );
  const style = [s.row, slim && s.rowSlim, !last && s.rowLine];
  return press ? (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={press} style={({ pressed }) => [style, pressed && s.pressed]}>{body}</Pressable>
  ) : <View style={style}>{body}</View>;
}

/**
 * 밑줄 탭과 칩. 밑줄 탭은 켜지면 글자가 본문색, 밑줄이 로즈다(상점). brand를 주면 글자도 로즈다(로그인).
 * pill은 고르는 칩 줄이다. 고른 칩은 로즈가 아니라 본문색 바탕에 바탕색 글자다.
 */
export function Tabs<T extends string>({ items, value, change, pill, brand, disabled }: { items: readonly T[]; value: T; change: (value: T) => void; pill?: boolean; brand?: boolean; disabled?: boolean }) {
  const s = useS();
  return (
    <View accessibilityRole="tablist" style={pill ? s.chips : s.tabs}>
      {items.map((item) => {
        const on = item === value;
        return (
          <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: on }} disabled={disabled} onPress={() => change(item)}
            hitSlop={pill ? 4 + reach : reach} style={pill ? [s.chip, on && s.chipOn] : [s.tab, on && s.tabOn]}>
            <Text style={pill ? [s.chipText, on && s.chipTextOn] : [s.tabText, on && (brand ? s.brand : s.ink)]}>{item}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** 사람(내 계정)의 둥근 얼굴. 작품 표지는 Cover를 쓴다. */
export function Avatar({ name, uri, size = 50 }: { name: string; uri?: string; size?: number }) {
  const s = useS();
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
/** 목록 속 작은 표지. 웹처럼 3:4에 가까운 상자, 모서리 12, 위쪽 기준으로 자른다. */
export function Cover({ name, uri, w = 56, h = 75 }: { name: string; uri?: string; w?: number; h?: number }) {
  const s = useS();
  const [tall, setTall] = useState(h / w);
  return uri ? (
    <View style={[s.avatar, s.face, s.cover, { width: w, height: h }]}>
      <Image accessible={false} resizeMode="cover" style={{ width: w, height: Math.max(h, w * tall) }} source={{ uri }}
        onLoad={({ nativeEvent: { source } }) => source.width > 0 && setTall(source.height / source.width)} />
    </View>
  ) : (
    <View style={[s.avatar, s.cover, { width: w, height: h }]}><Text style={[s.initial, { fontSize: w * 0.38 }]}>{Array.from(name.trim())[0] ?? "아"}</Text></View>
  );
}

/** 빈 화면과 불러오기 실패. 한 줄과 버튼 하나만 둔다. icon은 쓰지 않는다(옛 호출을 위해 받기만 한다). */
export function Empty({ title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  const s = useS();
  return (
    <View style={s.empty}>
      <Text style={s.emptyTitle}>{title}</Text>
      {!!children && <View style={s.emptyNext}>{children}</View>}
    </View>
  );
}

/** 불러오는 동안 자리를 지키는 옅은 상자. 값이 오면 같은 자리에 내용이 들어선다. */
export function Bone({ w = "100%", h = 14, r = 6, style }: { w?: number | `${number}%`; h?: number; r?: number; style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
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
  return <Animated.View accessible={false} style={[{ width: w, height: h, borderRadius: r, backgroundColor: c.muted, opacity: glow }, style]} />;
}
/** 목록 뼈대. cover는 채팅 목록처럼 작은 표지가 있는 줄이다. */
export function RowBones({ count = 5, cover }: { count?: number; cover?: boolean }) {
  const s = useS();
  return (
    <View accessibilityLabel="불러오는 중" accessible>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={s.boneRow}>
          {cover && <Bone w={56} h={75} r={12} />}
          <View style={s.boneText}><Bone w="42%" h={16} /><Bone w="78%" /></View>
        </View>
      ))}
    </View>
  );
}

const Toast = createContext<{ show: (message: string) => void; lift: (bottom: number) => void }>({ show: () => {}, lift: () => {} });
/** 짧은 결과(“저장했어요”)를 화면 아래에 잠깐 띄운다. 사라지면 안 되는 안내에는 쓰지 않는다. */
export const useToast = () => use(Toast).show;
/** 토스트를 띄울 높이(화면 바닥에서). 하단 메뉴가 보이는 화면은 그 위로 올린다. */
export function useToastLift(bottom: number) {
  const { lift } = use(Toast);
  useEffect(() => lift(bottom), [lift, bottom]);
}
/** 토스트가 뜨는 자리. 앱 맨 바깥에 한 번 둔다. */
export function Toasts({ children }: { children: ReactNode }) {
  const s = useS();
  const [text, setText] = useState(""), [bottom, lift] = useState(24);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((message: string) => {
    clearTimeout(timer.current);
    setText(message);
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
    timer.current = setTimeout(() => setText(""), Math.max(2000, message.length * 90));
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <Toast value={useMemo(() => ({ show, lift }), [show])}>
      {children}
      {!!text && (
        <View pointerEvents="none" style={[s.toastBox, { bottom }]}>
          <View accessibilityLiveRegion="polite" style={s.toast}><Text lineBreakStrategyIOS="hangul-word" style={s.toastText}>{text}</Text></View>
        </View>
      )}
    </Toast>
  );
}

export const serif = Platform.select({ ios: "AppleMyungjo", default: "serif" });
const useS = sheet((c) => ({
  headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 34 },
  heading: { flexShrink: 1, fontSize: 24, lineHeight: 30, fontWeight: "700", letterSpacing: -0.48, color: c.ink },
  note: { fontSize: 13, lineHeight: 19, color: c.sub },
  danger: { color: c.danger }, brand: { color: c.brand }, ink: { color: c.ink },
  button: { minHeight: 44, paddingHorizontal: 20, borderRadius: 999, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center" },
  cta: { minHeight: 48, paddingHorizontal: 22, gap: 8 },
  small: { minHeight: 36, paddingHorizontal: 14, gap: 5 },
  main: { backgroundColor: c.brand },
  line: { borderWidth: 1, borderColor: c.line },
  soft: { backgroundColor: c.muted },
  text: {},
  dangerFill: { backgroundColor: c.dangerSoft },
  buttonText: { fontSize: 14, fontWeight: "600", flexShrink: 1 },
  ctaText: { fontSize: 15, fontWeight: "700" },
  smallText: { fontSize: 13, fontWeight: "600" },
  dim: { opacity: 0.5 },
  fieldBox: { gap: 8 },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  label: { fontSize: 14, fontWeight: "600", color: c.ink },
  hint: { fontSize: 12, lineHeight: 16, color: c.sub },
  input: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, borderWidth: 1, borderRadius: 16, borderColor: c.field, backgroundColor: c.card },
  focused: { borderColor: c.brand },
  // 위아래로 조금 넘치게 두어 키보드가 올라올 때 테두리까지 함께 보이게 한다.
  inputText: { flex: 1, minHeight: 58, marginVertical: -6, paddingVertical: 0, fontSize: 16, color: c.ink },
  card: { borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, padding: 16, gap: 8 },
  cardDanger: { borderColor: c.dangerLine },
  groupTitle: { fontSize: 19, lineHeight: 25, fontWeight: "700", letterSpacing: -0.19, color: c.ink },
  groupGap: { paddingBottom: 4 },
  row: { minHeight: 56, paddingVertical: 10, flexDirection: "row", alignItems: "center", gap: 12 },
  rowSlim: { minHeight: 48, paddingVertical: 8 },
  locked: { opacity: 0.4 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line },
  pressed: { opacity: 0.55 },
  rowText: { flex: 1, gap: 3 },
  rowTitle: { fontSize: 15, lineHeight: 22, fontWeight: "600", color: c.ink },
  plain: { fontWeight: "400" },
  rowHint: { fontSize: 13, lineHeight: 19, color: c.sub },
  rowValue: { maxWidth: "46%", fontSize: 13, lineHeight: 19, color: c.sub, textAlign: "right" },
  tabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line },
  tab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderColor: "transparent" },
  tabOn: { borderColor: c.brand },
  tabText: { fontSize: 14, fontWeight: "600", color: c.sub },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, rowGap: 12 },
  chip: { minHeight: 36, paddingHorizontal: 15, alignItems: "center", justifyContent: "center", borderRadius: 18, borderWidth: 1, borderColor: c.line },
  chipOn: { borderColor: c.ink, backgroundColor: c.ink },
  chipText: { fontSize: 14, fontWeight: "600", color: c.sub },
  chipTextOn: { color: c.bg },
  avatar: { backgroundColor: c.muted, alignItems: "center", justifyContent: "center" },
  face: { justifyContent: "flex-start", overflow: "hidden" },
  cover: { borderRadius: 12 },
  initial: { fontWeight: "700", color: c.sub },
  empty: { alignItems: "center", gap: 16, paddingVertical: 40, paddingHorizontal: 20 },
  emptyNext: { alignSelf: "stretch", alignItems: "center", gap: 10 },
  emptyTitle: { fontSize: 15, lineHeight: 22, fontWeight: "600", color: c.ink, textAlign: "center" },
  boneRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  boneText: { flex: 1, gap: 9 },
  toastBox: { position: "absolute", left: 16, right: 16, alignItems: "center" },
  toast: { maxWidth: 420, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.popover },
  toastText: { fontSize: 14, lineHeight: 20, fontWeight: "600", textAlign: "center", color: c.ink },
}));
