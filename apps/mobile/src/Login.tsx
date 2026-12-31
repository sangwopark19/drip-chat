import { useRef, useState } from "react";
import { Image, Linking, Pressable, Text, type TextInput, View } from "react-native";
import { call, login, production } from "./client";
import { SocialLogin, useAuthChoices, usePasswordReset } from "./Account";
import { Button, Field, Icon, Note, sheet, Tabs, useTheme } from "./ui";

const NAME_MAX = 20;
const consentItems = [
  ["age", "만 14세 이상이에요"],
  ["terms", "이용약관 동의", "https://areun.ai/policy/terms"],
  ["privacy", "개인정보 처리 안내 확인", "https://areun.ai/policy/privacy"],
] as const;
type Consent = (typeof consentItems)[number][0];

function message(error: unknown, signup: boolean) {
  const code = error instanceof Error ? error.message : "";
  if (code === "rate_limited") return "시도가 많았어요. 잠시 후 다시 해 주세요.";
  if (code === "restricted" || code === "invalid")
    return signup ? "입력한 정보로 가입할 수 없어요. 이미 가입했다면 로그인해 주세요." : "이메일 또는 비밀번호가 맞지 않아요.";
  return "연결을 확인하고 다시 시도해 주세요.";
}

/** 웹의 로그인·가입 화면과 같은 순서: 로고와 슬로건, 탭, 간편 로그인, 이메일. 오류는 누른 버튼 가까이에 보인다. */
export function Login({ intent, busy, run, signedIn }: {
  intent: boolean; busy: boolean;
  run: (work: () => Promise<unknown>) => void;
  signedIn: (auth: Awaited<ReturnType<typeof login>>) => Promise<void>;
}) {
  const s = useS(), { c } = useTheme();
  const [mode, setMode] = useState<"회원가입" | "로그인">("로그인");
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [name, setName] = useState("");
  const [agreed, setAgreed] = useState<Consent[]>([]);
  const [byEmail, openEmail] = useState(false);
  const mail = useRef<TextInput>(null), secret = useRef<TextInput>(null);
  const [failure, fail] = useState<{ at: "form" | "consent"; text: string }>();
  const choices = useAuthChoices(call);
  const reset = usePasswordReset(call, email);
  const signup = mode === "회원가입";
  const ready = agreed.length === consentItems.length;
  const needConsent = () => {
    if (!signup || ready) return false;
    fail({ at: "consent", text: "필수 항목에 동의해 주세요." });
    return true;
  };
  function submit() {
    if (!email.trim() || !password || (signup && !name.trim())) return fail({ at: "form", text: "빈칸을 모두 채워 주세요." });
    if (password.length < 8) return fail({ at: "form", text: signup ? "비밀번호는 8자 이상으로 정해 주세요." : "이메일 또는 비밀번호가 맞지 않아요." });
    if (needConsent()) return;
    fail(undefined);
    run(async () => {
      let auth;
      try {
        auth = await login(signup
          ? { mode: "signup", name, email, password, consents: { age: true, privacy: true, terms: true } }
          : { mode: "login", email, password });
      } catch (error) {
        return fail({ at: "form", text: message(error, signup) });
      }
      setPassword("");
      await signedIn(auth);
    });
  }
  const consent = signup && (
    <View style={s.stack}>
      <View style={[s.consents, failure?.at === "consent" && s.missing]}>
        <Check label="필수 항목 모두 동의" on={ready} strong press={() => { fail(undefined); setAgreed(ready ? [] : consentItems.map(([key]) => key)); }} />
        <View style={s.rule} />
        {consentItems.map(([key, label, url]) => (
          <View key={key} style={s.consent}>
            <Check label={label} required on={agreed.includes(key)}
              press={() => { fail(undefined); setAgreed(agreed.includes(key) ? agreed.filter((x) => x !== key) : [...agreed, key]); }} />
            {url && production && (
              <Pressable accessibilityRole="link" accessibilityLabel={label + " 전문 보기"} style={s.view} onPress={() => run(() => Linking.openURL(url))}>
                <Text style={s.small}>보기</Text><Icon name="right" size={12} />
              </Pressable>
            )}
          </View>
        ))}
      </View>
      {failure?.at === "consent" && <Note tone="danger">{failure.text}</Note>}
    </View>
  );
  const form = !signup || byEmail;
  return (
    <View style={s.page}>
      <View style={s.brand}>
        {/* 웹처럼 큰 제목은 보이지 않고 화면 읽기에만 남긴다. */}
        <View accessible accessibilityRole="header" accessibilityLabel={signup ? "아른 회원가입" : "아른 로그인"}>
          <Image accessible={false} style={s.logo} source={c.dark ? require("../assets/wordmark-dark.png") : require("../assets/wordmark.png")} />
        </View>
        <Text style={s.slogan}>자꾸 아른거린다면, 아른</Text>
      </View>
      {intent && <Note style={s.center}>{signup ? "가입하면" : "로그인하면"} 고른 장면에서 바로 시작해요.</Note>}
      <Tabs brand items={["회원가입", "로그인"]} value={mode} disabled={busy} change={(next) => { setMode(next); fail(undefined); openEmail(false); }} />
      {consent}
      {!(signup && byEmail) && (
        <SocialLogin call={call} choices={choices} signup={signup} blocked={needConsent}
          onSession={(data) => run(async () => signedIn(await login(data, "/auth/exchange")))} />
      )}
      {signup && !byEmail && <Button icon="mail" title="이메일로 가입하기" press={() => openEmail(true)} />}
      {!signup && <View style={s.or}><View style={s.orLine} /><Text style={s.small}>이메일로 로그인</Text><View style={s.orLine} /></View>}
      {form && (
        <View style={s.form}>
          {signup && (
            <View style={s.between}>
              <Text style={s.bold}>이메일로 가입하기</Text>
              <Pressable accessibilityRole="button" style={s.tap} onPress={() => openEmail(false)}><Text style={s.link}>다른 가입 방법</Text></Pressable>
            </View>
          )}
          {signup && <Field label="닉네임" hint={`${name.trim().length}/${NAME_MAX}`} placeholder="대화에서 불릴 이름" maxLength={NAME_MAX}
            autoComplete="nickname" textContentType="nickname" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => mail.current?.focus()} value={name} onChangeText={setName} />}
          <Field ref={mail} label="이메일" placeholder="you@example.com" autoCapitalize="none" autoCorrect={false} keyboardType="email-address"
            autoComplete="email" textContentType="username" returnKeyType="next" submitBehavior="submit" onSubmitEditing={() => secret.current?.focus()} value={email} onChangeText={setEmail} />
          <Field ref={secret} label="비밀번호" secret placeholder={signup ? "8자 이상" : "비밀번호"} autoCapitalize="none" maxLength={128}
            autoComplete={signup ? "new-password" : "current-password"} textContentType={signup ? "newPassword" : "password"}
            returnKeyType="go" onSubmitEditing={submit} value={password} onChangeText={setPassword}
            right={!signup && choices?.reset && (
              <Pressable accessibilityRole="button" style={s.tap} disabled={reset.busy} onPress={reset.request}><Text style={s.small}>비밀번호를 잊으셨나요?</Text></Pressable>
            )} />
          {!signup && !!reset.notice && <Note>{reset.notice}</Note>}
          {failure?.at === "form" && <Note tone="danger">{failure.text}</Note>}
          <Button title={busy ? (signup ? "가입하는 중…" : "로그인하는 중…") : signup ? "가입하기" : "로그인"} busy={busy} press={submit} />
        </View>
      )}
      <Text style={s.foot}>AI 캐릭터의 답변은 창작물이며 사실과 다를 수 있어요.</Text>
    </View>
  );
}

function Check({ label, on, press, strong, required }: { label: string; on: boolean; press: () => void; strong?: boolean; required?: boolean }) {
  const s = useS(), { c } = useTheme();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={(required ? "필수, " : "") + label} style={s.check} onPress={press}>
      <View style={[s.box, on && s.boxOn]}>{on && <Icon name="check" size={13} color={c.onBrand} />}</View>
      <Text style={[s.checkText, strong && s.bold]}>{required && <Text style={s.required}>[필수] </Text>}{label}</Text>
    </Pressable>
  );
}

const useS = sheet((c) => ({
  page: { gap: 16 }, stack: { gap: 8 }, form: { gap: 14 },
  brand: { alignItems: "center", gap: 6 }, logo: { width: 157, height: 28 },
  slogan: { fontSize: 13, lineHeight: 19, fontWeight: "500", color: c.ink },
  center: { alignItems: "center" },
  consents: { borderWidth: 1, borderColor: c.line, borderRadius: 16, backgroundColor: c.card, paddingHorizontal: 12, paddingBottom: 4 },
  missing: { borderColor: c.danger },
  rule: { height: 1, backgroundColor: c.line, marginHorizontal: -12, marginBottom: 4 },
  consent: { flexDirection: "row", alignItems: "center" },
  check: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 },
  box: { width: 20, height: 20, borderRadius: 5, borderWidth: 1, borderColor: c.field, backgroundColor: c.card, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: c.brand, borderColor: c.brand },
  checkText: { flex: 1, fontSize: 14, lineHeight: 20, color: c.ink },
  required: { color: c.brand, fontWeight: "500" },
  view: { minWidth: 44, minHeight: 44, paddingLeft: 10, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 2 },
  small: { fontSize: 13, lineHeight: 19, color: c.sub }, bold: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: c.ink },
  link: { fontSize: 13, lineHeight: 19, fontWeight: "600", color: c.brand, textDecorationLine: "underline" },
  // 줄 높이는 글자만큼 두고 누름 자리만 44로 넓힌다. 웹의 -my-3 min-h-11과 같다.
  tap: { minHeight: 44, marginVertical: -12, justifyContent: "center" },
  or: { flexDirection: "row", alignItems: "center", gap: 12 }, orLine: { flex: 1, height: 1, backgroundColor: c.line },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  foot: { fontSize: 12, lineHeight: 18, color: c.sub, textAlign: "center" },
}));
