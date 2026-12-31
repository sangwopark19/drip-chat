import { useEffect, useRef, useState } from "react";
import { Image, Platform, Pressable, Text, type TextInput, View } from "react-native";
import { call, login } from "./client";
import { SocialLogin, useAuthChoices, usePasswordReset } from "./Account";
import { Terms } from "./Terms";
import { Button, Field, Icon, Note, sheet, Tabs, useTheme } from "./ui";

const NAME_MAX = 20;
type Draft = { mode: "회원가입" | "로그인"; byEmail: boolean; name: string; email: string; agreed: boolean };
const blank: Draft = { mode: "로그인", byEmail: false, name: "", email: "", agreed: false };
// 약관을 보러 브라우저에 다녀오면 화면이 새로 그려진다. 앱이 켜져 있는 동안만 비밀번호를 뺀 입력을 기억한다.
let draft = blank;
export function forgetDraft() {
  draft = blank;
}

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
  const [mode, setMode] = useState(draft.mode);
  const [email, setEmail] = useState(draft.email), [password, setPassword] = useState(""), [name, setName] = useState(draft.name);
  const [agreed, setAgreed] = useState(draft.agreed);
  const [byEmail, openEmail] = useState(draft.byEmail);
  useEffect(() => {
    draft = { mode, byEmail, name, email, agreed };
  }, [mode, byEmail, name, email, agreed]);
  const mail = useRef<TextInput>(null), secret = useRef<TextInput>(null);
  const [failure, fail] = useState<{ at: "form" | "consent"; text: string }>();
  const choices = useAuthChoices(call);
  const reset = usePasswordReset(call, email);
  const signup = mode === "회원가입";
  const needConsent = () => {
    if (!signup || agreed) return false;
    fail({ at: "consent", text: "동의해야 가입할 수 있어요." });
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
      <View style={[s.consent, failure?.at === "consent" && s.missing]}>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreed }} accessibilityLabel="필수 약관에 동의해 주세요" style={s.check}
          onPress={() => { fail(undefined); setAgreed(!agreed); }}>
          <View style={[s.box, agreed && s.boxOn]}>{agreed && <Icon name="check" size={13} color={c.onBrand} />}</View>
          <Text style={s.bold}>필수 약관에 동의해 주세요</Text>
        </Pressable>
        <View style={s.terms}><Terms lead="만 14세 이상 · " /></View>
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
      {!signup && Platform.OS === "ios" && <Terms lead="로그인하면 " tail="에 동의하게 돼요." />}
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

const useS = sheet((c) => ({
  page: { gap: 16 }, stack: { gap: 8 }, form: { gap: 14 },
  brand: { alignItems: "center", gap: 6 }, logo: { width: 157, height: 28 },
  slogan: { fontSize: 13, lineHeight: 19, fontWeight: "500", color: c.ink },
  center: { alignItems: "center" },
  consent: { borderWidth: 1, borderColor: c.line, borderRadius: 16, backgroundColor: c.card, paddingHorizontal: 12, paddingBottom: 10 },
  missing: { borderColor: c.danger },
  check: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10 },
  box: { width: 20, height: 20, borderRadius: 5, borderWidth: 1, borderColor: c.field, backgroundColor: c.card, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: c.brand, borderColor: c.brand },
  terms: { paddingLeft: 30 },
  small: { fontSize: 13, lineHeight: 19, color: c.sub }, bold: { fontSize: 14, lineHeight: 20, fontWeight: "600", color: c.ink },
  link: { fontSize: 13, lineHeight: 19, fontWeight: "600", color: c.brand, textDecorationLine: "underline" },
  // 줄 높이는 글자만큼 두고 누름 자리만 44로 넓힌다. 웹의 -my-3 min-h-11과 같다.
  tap: { minHeight: 44, marginVertical: -12, justifyContent: "center" },
  or: { flexDirection: "row", alignItems: "center", gap: 12 }, orLine: { flex: 1, height: 1, backgroundColor: c.line },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  foot: { fontSize: 12, lineHeight: 18, color: c.sub, textAlign: "center" },
}));
