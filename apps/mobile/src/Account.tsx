import { withdrawalInfoV2 } from "@areun/mobile-contracts";
import { randomUUID } from "expo-crypto";
import { production } from "./client";
import { challenge, openBrowser, socialLabels as socials, type Provider } from "./browser-auth";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { z } from "zod";
import { Button, Card, confirm, Field, Group, Heading, Icon, Note, number, Row, sheet, useTheme } from "./ui";

type Call = (path: string, body?: unknown, method?: string, key?: string) => Promise<unknown>;
const flowSchema = z.object({ flow: z.string(), simulation: z.literal(true) });

function dateLabel(date: string) {
  return new Date(date).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "medium" });
}

// 확인 창이 떠 있는 중 화면이 닫히면 이전 계정으로 교환·탈퇴 명령을 이어서 보내지 않는다.
function useOperation() {
  const active = useRef(false),
    running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function run(work: () => Promise<void>) {
    if (!active.current || running.current) return;
    running.current = true;
    setBusy(true);
    setNotice("");
    try {
      await work();
    } catch {
      if (active.current) setNotice("처리 상태를 확인하지 못했어요. 계정 정보와 연결 상태를 확인해 주세요.");
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }
  return { run, active, busy, setNotice, notice };
}

const choices = z.object({
  social: z.partialRecord(z.enum(["google", "kakao", "apple"]), z.boolean()),
  linked: z.array(z.enum(["google", "kakao", "apple"])),
  nice: z.boolean(),
  password: z.boolean(),
  reset: z.boolean(),
});
export type Choices = z.output<typeof choices>;
export function useAuthChoices(call: Call) {
  const [available, setAvailable] = useState<Choices>();
  useEffect(() => {
    if (!production) return;
    let live = true;
    call("/auth/options")
      .then((data) => {
        if (live) setAvailable(choices.parse(data));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [call]);
  return available;
}

export function usePasswordReset(call: Call, email: string) {
  const { run, setNotice, notice, busy } = useOperation();
  const request = () =>
    void run(async () => {
      if (!z.email().safeParse(email.trim()).success) return setNotice("이메일을 먼저 입력해 주세요.");
      await call("/auth/email", { mode: "reset", email });
      setNotice("등록한 주소라면 재설정 메일이 도착해요. 메일에서 변경한 뒤 로그인해 주세요.");
    });
  return { request, notice, busy };
}

export function VerifyAge({ call }: { call: Call }) {
  const choices = useAuthChoices(call);
  const { run, busy, notice } = useOperation();
  return (
    <>
      {choices?.nice && <Button icon="shield" title="휴대폰으로 연령 확인" busy={busy} press={() => run(() => openBrowser({ identity: "app_age" }))} />}
      {!!notice && <Note tone="danger">{notice}</Note>}
    </>
  );
}

const looks = {
  kakao: { fill: "#fee500", edge: "#fee500", ink: "#1f1a00", tint: "#1f1a00", login: "카카오 로그인" },
  google: { fill: "#ffffff", edge: "#747775", ink: "#1f1f1f", tint: null, login: "Google로 계속하기" },
  apple: { fill: "#000000", edge: "#000000", ink: "#ffffff", tint: "#ffffff", login: "Apple로 계속하기" },
};
// Apple 지침: 검은 버튼은 밝은 바탕에만, 어두운 바탕에는 흰 버튼을 쓴다.
const appleOnDark = { ...looks.apple, fill: "#ffffff", edge: "#ffffff", ink: "#000000", tint: "#000000" };
/** 웹과 같은 순서와 색의 간편 로그인. 개발용 앱은 같은 버튼으로 모의 로그인을 한다. */
export function SocialLogin({ call, choices, onSession, signup, blocked }: {
  call: Call;
  choices?: Choices;
  onSession: (body: unknown) => unknown;
  signup: boolean;
  /** 가입 동의가 빠졌으면 안내를 띄우고 true를 돌려준다. */
  blocked: () => boolean;
}) {
  const s = useS(), { c } = useTheme();
  const { active, busy, run, notice } = useOperation();
  const [chosen, choose] = useState<Provider>();
  const live = process.env.EXPO_PUBLIC_AREUN_PROFILE === "production";
  const providers = (["kakao", "google", "apple"] as const).filter((key) => (live ? choices?.social[key] : __DEV__));
  if (!providers.length) return null;
  const simulate = async (provider: Provider) => {
    const state = randomUUID();
    const keys = await challenge();
    if (!active.current) return;
    const { flow } = flowSchema.parse(await call("/auth/start", { provider, challenge: keys.challenge, state }));
    if (!active.current) return;
    const proceed = await confirm(
      socials[provider] + " 모의 로그인",
      "시험용 독자 계정을 사용해요. 외부 서비스와 연결하지 않아요.",
      "계속",
    );
    if (!active.current) return;
    const reply = await call("/auth/simulate", { provider, flow, decision: proceed ? "approve" : "cancel" });
    if (!proceed || !active.current) return;
    const { code } = z.object({ code: z.string(), state: z.literal(state) }).parse(reply);
    await onSession({ flow, code, state, verifier: keys.verifier });
  };
  return (
    <View style={s.group}>
      {providers.map((provider) => {
        const look = c.dark && provider === "apple" ? appleOnDark : looks[provider];
        return (
          <Pressable key={provider} accessibilityRole="button" accessibilityLabel={look.login} accessibilityState={{ disabled: busy }} disabled={busy}
            onPress={() => {
              if (blocked()) return;
              choose(provider);
              void run(() => (live ? openBrowser({ provider, signup }) : simulate(provider)));
            }}
            style={({ pressed }) => [s.social, { backgroundColor: look.fill, borderColor: look.edge }, (pressed || (busy && chosen !== provider)) && s.dim]}>
            {busy && chosen === provider ? <ActivityIndicator size="small" color={look.ink} /> : <Icon name={provider} color={look.tint} />}
            <Text style={[s.socialText, { color: look.ink }]}>{look.login}</Text>
          </Pressable>
        );
      })}
      {!!notice && <Note tone="danger">{notice}</Note>}
    </View>
  );
}

export function Account({ call, email, withdrawal, logout }: { call: Call; email?: string; withdrawal: boolean; logout: () => void }) {
  const s = useS();
  const { active, busy, run, notice, setNotice } = useOperation();
  const choices = useAuthChoices(call);
  const [rights, setRights] = useState<z.infer<typeof withdrawalInfoV2>>();
  const [password, setPassword] = useState("");
  const [reason, setReason] = useState("");
  function load() {
    return run(async () => {
      setPassword("");
      const next = await call(withdrawal ? "/withdrawal" : "/me/withdrawal");
      if (active.current) setRights(withdrawalInfoV2.parse(next));
    });
  }
  function close() {
    setPassword("");
    setReason("");
    setRights(undefined);
    setNotice("");
  }
  const submit = () =>
    run(async () => {
      const approve = await confirm(
        withdrawal ? "탈퇴를 철회할까요?" : "계정 탈퇴를 신청할까요?",
        withdrawal
          ? "이전에 등록한 결제 카드와 광고 수신 동의는 복원되지 않아요."
          : "모든 기기에서 로그아웃되고 30일 뒤 계정과 대화가 삭제돼요. 잔액과 수익은 자동으로 환불되거나 지급되지 않아요.",
        withdrawal ? "철회하기" : "탈퇴 신청",
        !withdrawal,
      );
      if (!approve || !active.current) return;
      setPassword("");
      const proof = z.object({ reauth: z.string() }).parse(
        await call("/auth/reauth", {
          purpose: withdrawal ? "restore" : "withdrawal",
          password,
          reason,
        }),
      );
      if (!active.current) return;
      const result = await call(withdrawal ? "/withdrawal/restore" : "/me/withdrawal", {
        reauth: proof.reauth,
        reason,
      });
      if (!active.current) return;
      const message = withdrawal
        ? "탈퇴를 철회했어요. 다시 로그인해 주세요."
        : dateLabel(z.object({ deadline: z.iso.datetime() }).parse(result).deadline) +
          " (한국 시간) 전까지 다시 로그인해 철회할 수 있어요.";
      close();
      logout();
      Alert.alert(withdrawal ? "철회 완료" : "탈퇴 신청 완료", message);
    });
  const verify = () =>
    run(async () => {
      const keys = await challenge();
      if (!active.current) return;
      const { flow } = flowSchema.parse(
        await call("/identity/start", { purpose: "creator", challenge: keys.challenge }),
      );
      if (!active.current) return;
      const ok = await confirm(
        "제작자 본인확인 시험",
        "시험용 독자 계정의 합성 정보를 사용해요. 실제 본인확인은 진행되지 않아요.",
        "확인하기",
      );
      if (!active.current) return;
      const reply = await call("/identity/" + flow + "/complete", {
        verifier: keys.verifier,
        decision: ok ? "approve" : "cancel",
      });
      if (!active.current || !ok) return;
      const done = z.object({ result: z.string() }).parse(reply);
      setNotice(
        done.result === "verified"
          ? "시험용 계정의 제작자 확인을 마쳤어요."
          : "본인확인 시험은 기본 독자 계정에서 진행해 주세요.",
      );
    });
  // 삭제까지 남은 날(올림). 0이면 철회 기한이 지났다.
  const [left, setLeft] = useState<number>();
  const expired = left === 0;
  useEffect(() => {
    if (!rights || !withdrawal) return;
    // 대기 기간 30일은 플랫폼별 타이머 범위를 넘으므로 남은 시간을 주기적으로 다시 비교한다.
    const check = () => setLeft(Math.max(0, Math.ceil((Date.parse(rights.deadline) - Date.now()) / 86_400_000)));
    check();
    const interval = setInterval(check, 1000);
    return () => clearInterval(interval);
  }, [rights, withdrawal]);
  const [leaving, leave] = useState(false);
  const linked = (Object.keys(socials) as Provider[]).filter((provider) => choices?.social[provider] && choices.linked.includes(provider));
  const signOutAll = () =>
    run(async () => {
      if (!(await confirm("모든 기기에서 로그아웃할까요?", "다시 이용하려면 로그인해야 해요.", "로그아웃")) || !active.current) return;
      setPassword("");
      const { reauth } = z.object({ reauth: z.string() }).parse(await call("/auth/reauth", { purpose: "revoke_all", password }));
      if (!active.current) return;
      await call("/auth/revoke", { scope: "all", reauth });
      if (active.current) logout();
    });
  const connect = (provider: Provider) =>
    run(async () => {
      const ok = await confirm("로그인 계정을 연결할까요?", "같은 이메일로 가입한 계정만 연결할 수 있어요.", "연결");
      if (ok && active.current) await openBrowser({ provider, link: true });
    });
  const available = (Object.keys(socials) as Provider[]).filter((provider) => choices?.social[provider]);
  const testing = process.env.EXPO_PUBLIC_AREUN_PROFILE !== "production" && __DEV__;
  return (
    <View style={s.page}>
      <View style={s.head}>
        <Heading>{withdrawal ? "탈퇴 대기 중인 계정이에요" : rights ? "계정 탈퇴" : "계정"}</Heading>
        {withdrawal && rights && !expired && (
          <Note>{dateLabel(rights.deadline)}에 계정이 삭제돼요{left ? ` (${left}일 남음)` : ""}. 그 전에 탈퇴를 철회하면 그대로 다시 이용할 수 있어요.</Note>
        )}
      </View>
      {!withdrawal && !rights && (
        <>
          {!!email && <Card title="로그인 정보"><Text style={s.email}>{email}</Text></Card>}
          {(choices?.nice || testing) && (
            <Card title="본인확인">
              <View style={s.rows}>
                {choices?.nice && <Row icon="shield" title="제작자 휴대폰 본인확인" disabled={busy} press={() => void run(() => openBrowser({ identity: "creator" }))} last={!testing} />}
                {testing && <Row icon="shield" title="제작자 본인확인 시험" disabled={busy} press={() => void verify()} last />}
              </View>
            </Card>
          )}
          {available.length > 0 && (
            <Card title="간편 로그인 연결">
              <View style={s.rows}>
                {available.map((provider, i) => linked.includes(provider)
                  ? <Row key={provider} icon={provider} title={socials[provider]} value="연결됨" last={i === available.length - 1} />
                  : <Row key={provider} icon={provider} title={socials[provider]} value="연결하기" disabled={busy} press={() => void connect(provider)} last={i === available.length - 1} />)}
              </View>
            </Card>
          )}
          {(choices?.password || linked.length > 0) && (
            <Card title="로그인 기기">
              {choices?.password && !leaving && <Button kind="line" icon="devices" title="모든 기기에서 로그아웃" press={() => { setPassword(""); leave(true); }} style={s.fit} />}
              {leaving && (
                <View style={s.form}>
                  <Field label="비밀번호 확인" secret autoCapitalize="none" maxLength={128} editable={!busy} placeholder="비밀번호" value={password} onChangeText={setPassword} />
                  <Button title="모든 기기에서 로그아웃" busy={busy} disabled={password.length < 8} press={() => void signOutAll()} />
                </View>
              )}
              {linked.map((provider) => (
                <Button key={provider} kind="line" icon="devices" title={socials[provider] + "로 모든 기기 로그아웃"} disabled={busy}
                  press={() => void run(() => openBrowser({ provider, command: { purpose: "revoke_all", reason: "" } }))} style={s.fit} />
              ))}
            </Card>
          )}
          <Card title="회원 탈퇴" danger>
            <Text lineBreakStrategyIOS="hangul-word" style={s.caption}>탈퇴 전에 남은 크라운과 주문을 확인해요.</Text>
            <Button kind="danger" icon="trash" title="계정 탈퇴" disabled={busy} press={() => { leave(false); void load(); }} style={s.fit} />
          </Card>
        </>
      )}
      {withdrawal && !rights && <Button kind="line" title="삭제 기한과 철회 방법 보기" busy={busy} press={() => void load()} />}
      {rights && (
        <>
          <Card>
            <Text style={s.caption}>{withdrawal ? "삭제 예정" : "지금 신청하면 삭제 예정"}</Text>
            <Text style={s.deadline}>{dateLabel(rights.deadline)}</Text>
            <Text style={s.caption}>한국 시간 기준 · 그 전까지 철회할 수 있어요.</Text>
          </Card>
          <Group title="남은 항목">
            <Row title="유료 크라운" value={number(rights.paid) + "개"} />
            {rights.expired > 0 && <Row title="만료된 유료 크라운" value={number(rights.expired) + "개"} />}
            <Row title="보너스 크라운" value={number(rights.bonus) + "개"} />
            {rights.dev > 0 && <Row title="개발용 크라운" value={number(rights.dev) + "개"} />}
            <Text style={s.star}>남은 플로린 {number(rights.stars)}개</Text>
            {rights.passes.map((pass, index) => (
              <Row key={index} title={pass.kind === "memory_plus" ? "메모리+" : "이용권"} value={dateLabel(pass.expiresAt) + "까지"} />
            ))}
            {rights.orders.map((order) => (
              <Row key={order.orderId} title={"주문 " + order.orderId}
                hint={(order.state === "pending" ? "확인 중" : "결제 완료") + " · 환불 문의 " + (order.refundHelp === "apple" ? "Apple" : order.refundHelp === "play" ? "Google Play" : "아른 고객센터")} />
            ))}
          </Group>
          <View style={s.terms}>
            <Text lineBreakStrategyIOS="hangul-word" style={s.caption}>
              {withdrawal
                ? "삭제 기한 전까지 철회할 수 있어요. 이전 카드와 광고 동의는 복원되지 않아요."
                : "탈퇴하면 웹과 앱에서 로그아웃되고 공개 작품이 숨겨져요. 30일 안에 철회할 수 있어요."}
            </Text>
            <Text lineBreakStrategyIOS="hangul-word" style={s.caption} selectable>
              삭제 기한이 지나면 계정·대화·보유 크라운과 남은 수익이 사라져요. 환불과 미지급 수익 정산은 자동으로 처리되지 않아요.
              {withdrawal
                ? " 수익 정산이 필요하면 삭제 기한 전에 탈퇴를 철회하고 신청해 주세요."
                : " 수익 정산은 탈퇴 신청 전에 해 주세요. 최소 금액 미만도 이메일로 신청할 수 있어요."}
            </Text>
            <Text lineBreakStrategyIOS="hangul-word" style={s.caption} selectable>
              잔액·지급 신청 확인, 환불 문의와 이의 제기 · 아른 고객센터 {rights.contactEmail}
            </Text>
          </View>
          {expired ? (
            <Note tone="danger">철회 기한이 지났어요.</Note>
          ) : (
            <>
              {!withdrawal && <Field label="탈퇴 사유" hint="선택" value={reason} editable={!busy} onChangeText={setReason} maxLength={200} placeholder="아쉬웠던 점을 알려 주세요" />}
              {(!choices || choices.password) && (
                <>
                  <Field label="비밀번호 확인" secret autoCapitalize="none" value={password} onChangeText={setPassword} editable={!busy} maxLength={128} placeholder="비밀번호" />
                  <Button kind={withdrawal ? "main" : "danger"} title={withdrawal ? "탈퇴 철회하고 계속 이용하기" : "탈퇴 신청"} busy={busy} disabled={password.length < 8} press={() => void submit()} />
                </>
              )}
              {linked.map((provider) => (
                <Button key={provider} kind="line" title={socials[provider] + (withdrawal ? "로 철회 확인" : "로 탈퇴 확인")} disabled={busy}
                  press={() => void run(() => openBrowser({ provider, command: { purpose: withdrawal ? "restore" : "withdrawal", reason } }))} />
              ))}
            </>
          )}
          <Button kind="soft" title={withdrawal ? "닫기" : "계속 이용하기"} disabled={busy} press={close} />
        </>
      )}
      {!!notice && <Note>{notice}</Note>}
      {withdrawal && <Button kind="text" title="로그아웃" disabled={busy} press={logout} />}
    </View>
  );
}

const useS = sheet((c) => ({
  page: { gap: 16 },
  head: { gap: 6 },
  group: { gap: 10 },
  // 카드의 마지막 줄 아래에는 카드 안쪽 여백만 남긴다.
  rows: { marginBottom: -10 },
  // 웹 카드 속 버튼처럼 글자만큼만 넓다.
  fit: { alignSelf: "flex-start" },
  form: { gap: 14 },
  terms: { gap: 10, padding: 16, borderRadius: 16, backgroundColor: c.muted },
  caption: { fontSize: 13, lineHeight: 19, color: c.sub },
  email: { fontSize: 15, lineHeight: 22, fontWeight: "500", color: c.ink },
  deadline: { fontSize: 19, lineHeight: 25, fontWeight: "700", color: c.ink },
  star: { minHeight: 56, paddingVertical: 17, fontSize: 15, lineHeight: 22, fontWeight: "600", color: c.ink, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line },
  social: { minHeight: 48, paddingHorizontal: 20, borderWidth: 1, borderRadius: 999, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  // 검은 Apple 버튼은 어두운 바탕에 묻힌다. 웹 button.tsx의 apple과 같은 테두리를 준다.
  socialText: { flexShrink: 1, fontSize: 15, fontWeight: "600" },
  dim: { opacity: 0.5 },
}));
