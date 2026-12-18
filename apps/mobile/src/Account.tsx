import { randomUUID } from "expo-crypto";
import { production } from "./client";
import { challenge, openBrowser, socialLabels as socials, type Provider } from "./browser-auth";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { z } from "zod";

type Call = (path: string, body?: unknown, method?: string, key?: string) => Promise<unknown>;
const flowSchema = z.object({ flow: z.string(), simulation: z.literal(true) });
const count = z.int().nonnegative();
const summary = z.object({
  paid: count,
  expired: count,
  stars: z.int(),
  deadline: z.iso.datetime(),
  passes: z.array(z.object({ kind: z.string(), expiresAt: z.iso.datetime() })),
  orders: z.array(z.object({ orderId: z.string(), state: z.string(), refundHelp: z.string() })),
  payouts: z.array(z.object({ id: z.string(), stars: count })),
});

function dateLabel(date: string) {
  return new Date(date).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "medium" });
}
function button(label: string, press: () => void, busy = false, primary = false) {
  return (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={press}
      style={({ pressed }) => [s.button, primary && s.primary, (busy || pressed) && s.dim]}
    >
      <Text style={[s.label, primary && s.light]}>{label}</Text>
    </Pressable>
  );
}
function confirm(title: string, description: string, action: string, danger = false) {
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
function useAuthChoices(call: Call) {
  const [available, setAvailable] = useState<z.output<typeof choices>>();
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

export function PayoutLogin({
  call,
  ticket,
  disabled,
}: {
  call: Call;
  ticket: { amount: number; net?: number; key: string; reason: string; confirmRef: string };
  disabled: boolean;
}) {
  const choices = useAuthChoices(call);
  const { busy, run, notice } = useOperation();
  if (!choices) return null;
  return (
    <View style={s.group}>
      {choices.linked
        .filter((key) => choices.social[key])
        .map((provider) =>
          button(
            socials[provider] + "로 정산 확인",
            () =>
              run(() =>
                openBrowser({
                  provider,
                  command: { purpose: "payout", reason: ticket.reason, ticket },
                }),
              ),
            disabled || busy,
          ),
        )}
      {!!notice && <Text style={s.error}>{notice}</Text>}
    </View>
  );
}

export function PasswordReset({ call, email }: { call: Call; email: string }) {
  const choices = useAuthChoices(call);
  const { run, setNotice, notice, busy } = useOperation();
  if (!choices?.reset) return null;
  return (
    <>
      {button(
        "비밀번호 재설정 메일 받기",
        () =>
          run(async () => {
            if (!z.email().safeParse(email.trim()).success) return setNotice("이메일을 입력해 주세요.");
            await call("/auth/email", { mode: "reset", email });
            setNotice("등록한 주소라면 재설정 메일이 도착해요. 메일에서 변경한 뒤 로그인해 주세요.");
          }),
        busy,
      )}
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={s.body}>
          {notice}
        </Text>
      )}
    </>
  );
}

export function VerifyAge({ call }: { call: Call }) {
  const choices = useAuthChoices(call);
  const { run, busy, notice } = useOperation();
  return (
    <>
      {choices?.nice && button("휴대폰으로 연령 확인", () => run(() => openBrowser({ identity: "app_age" })), busy)}
      {!!notice && <Text style={s.error}>{notice}</Text>}
    </>
  );
}
export function SocialLogin({
  call,
  onSession,
  signup,
  agreed,
}: {
  call: Call;
  onSession: (body: unknown) => unknown;
  signup: boolean;
  agreed: boolean;
}) {
  const { active, busy, run, notice } = useOperation();
  const choices = useAuthChoices(call);
  if (process.env.EXPO_PUBLIC_AREUN_PROFILE === "production") {
    const providers = (Object.keys(socials) as Provider[]).filter((key) => choices?.social[key]);
    if (!providers.length) return null;
    return (
      <View style={s.group}>
        <Text style={s.caption}>{signup ? "간편 가입" : "간편 로그인"}</Text>
        {providers.map((provider) =>
          button(
            socials[provider] + (signup ? "로 가입" : "로 로그인"),
            () => run(() => openBrowser({ provider, signup })),
            busy || (signup && !agreed),
          ),
        )}
        {!!notice && <Text style={s.error}>{notice}</Text>}
      </View>
    );
  }
  if (!__DEV__) return null;
  const login = (provider: keyof typeof socials) =>
    run(async () => {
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
    });
  return (
    <View style={s.group}>
      <Text style={s.caption}>모의 간편 로그인</Text>
      <View style={s.row}>
        {(Object.keys(socials) as (keyof typeof socials)[]).map((key) => button(socials[key], () => login(key), busy))}
      </View>
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={s.error}>
          {notice}
        </Text>
      )}
    </View>
  );
}

export function Account({ call, withdrawal, logout }: { call: Call; withdrawal: boolean; logout: () => void }) {
  const { active, busy, run, notice, setNotice } = useOperation();
  const choices = useAuthChoices(call);
  const [rights, setRights] = useState<z.infer<typeof summary>>();
  const [password, setPassword] = useState("");
  const [reason, setReason] = useState("");
  function load() {
    return run(async () => {
      setPassword("");
      const next = await call(withdrawal ? "/withdrawal" : "/me/withdrawal");
      if (active.current) setRights(summary.parse(next));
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
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!rights || !withdrawal) return;
    // 대기 기간 30일은 플랫폼별 타이머 범위를 넘으므로 남은 시간을 주기적으로 다시 비교한다.
    const check = () => setExpired(Date.parse(rights.deadline) <= Date.now());
    check();
    const interval = setInterval(check, 1000);
    return () => clearInterval(interval);
  }, [rights, withdrawal]);
  return (
    <View style={s.group}>
      <Text style={s.title}>{withdrawal ? "탈퇴 대기 중이에요" : "계정 관리"}</Text>
      {!withdrawal &&
        process.env.EXPO_PUBLIC_AREUN_PROFILE !== "production" &&
        __DEV__ &&
        button("제작자 본인확인 시험", verify, busy)}
      {!withdrawal &&
        choices?.nice &&
        button("제작자 휴대폰 본인확인", () => run(() => openBrowser({ identity: "creator" })), busy)}
      {!withdrawal &&
        choices &&
        (Object.keys(socials) as Provider[]).map(
          (provider) =>
            choices.social[provider] &&
            (choices.linked.includes(provider) ? (
              <Text key={provider} style={s.caption}>
                {socials[provider]} 연결됨
              </Text>
            ) : (
              button(
                socials[provider] + " 계정 연결",
                () =>
                  run(async () => {
                    if (
                      (await confirm(
                        "로그인 계정을 연결할까요?",
                        "같은 이메일로 가입한 계정만 연결할 수 있어요.",
                        "연결",
                      )) &&
                      active.current
                    )
                      await openBrowser({ provider, link: true });
                  }),
                busy,
              )
            )),
        )}
      {!withdrawal && choices?.password && !rights && (
        <>
          <TextInput
            value={password}
            editable={!busy}
            autoCapitalize="none"
            onChangeText={setPassword}
            style={s.input}
            placeholder="비밀번호 확인"
            maxLength={128}
            secureTextEntry
            accessibilityLabel="로그아웃 비밀번호 확인"
          />
          {button(
            "모든 기기에서 로그아웃",
            () =>
              run(async () => {
                if (
                  !(await confirm("모든 기기에서 로그아웃할까요?", "다시 이용하려면 로그인해야 해요.", "로그아웃")) ||
                  !active.current
                )
                  return;
                setPassword("");
                const { reauth } = z
                  .object({ reauth: z.string() })
                  .parse(await call("/auth/reauth", { purpose: "revoke_all", password }));
                if (!active.current) return;
                await call("/auth/revoke", { scope: "all", reauth });
                if (active.current) logout();
              }),
            busy || password.length < 8,
          )}
        </>
      )}
      {!withdrawal &&
        choices?.linked
          .filter((key) => choices.social[key])
          .map((provider) =>
            button(
              socials[provider] + "로 모든 기기 로그아웃 확인",
              () =>
                run(() =>
                  openBrowser({
                    provider,
                    command: { purpose: "revoke_all", reason: "" },
                  }),
                ),
              busy,
            ),
          )}
      {!rights ? (
        button(withdrawal ? "삭제 기한과 철회 방법 보기" : "탈퇴 전 내역 확인", load, busy)
      ) : (
        <>
          <Text style={s.body}>
            {withdrawal ? "삭제 예정" : "지금 신청하면 삭제 예정"} · {dateLabel(rights.deadline)} (한국 시간)
          </Text>
          <View style={s.detail}>
            <Text style={s.body}>
              유료 크라운 {rights.paid.toLocaleString()}개 · 만료 {rights.expired.toLocaleString()}개
            </Text>
            <Text style={s.body}>제작자 수익 {rights.stars.toLocaleString()} 플로린</Text>
            {rights.payouts.map((item) => (
              <Text key={item.id} style={s.caption}>
                정산 신청 중 · {item.stars.toLocaleString()} 플로린
              </Text>
            ))}
            {rights.passes.map((pass, index) => (
              <Text key={index} style={s.caption}>
                {pass.kind === "memory_plus" ? "메모리+" : "이용권"} · {dateLabel(pass.expiresAt)}까지
              </Text>
            ))}
            {rights.orders.map((order) => (
              <Text key={order.orderId} style={s.caption}>
                주문 {order.orderId} · {order.state === "pending" ? "확인 중" : "결제 완료"} · 환불 문의{" "}
                {order.refundHelp === "apple" ? "Apple" : order.refundHelp === "play" ? "Google Play" : "아른 고객센터"}
              </Text>
            ))}
          </View>
          <Text style={s.caption}>
            {withdrawal
              ? "삭제 기한 전까지 철회할 수 있어요. 이전 카드와 광고 동의는 복원되지 않아요."
              : "탈퇴하면 웹과 앱에서 로그아웃되고 공개 작품이 숨겨져요. 30일 뒤 계정·대화·보유 크라운과 수익이 사라져요. 환불과 정산은 별도로 신청해 주세요."}
          </Text>
          {expired ? (
            <Text style={s.error}>철회 기한이 지났어요.</Text>
          ) : (
            <>
              {!withdrawal && (
                <TextInput
                  style={s.input}
                  value={reason}
                  editable={!busy}
                  onChangeText={setReason}
                  maxLength={200}
                  placeholder="탈퇴 사유 (선택)"
                  placeholderTextColor="#716979"
                  accessibilityLabel="탈퇴 사유"
                />
              )}
              {(!choices || choices.password) && (
                <>
                  <TextInput
                    style={s.input}
                    value={password}
                    onChangeText={setPassword}
                    secureTextEntry
                    autoCapitalize="none"
                    editable={!busy}
                    maxLength={128}
                    placeholder="비밀번호 확인"
                    placeholderTextColor="#716979"
                    accessibilityLabel="비밀번호 확인"
                  />
                  {button(withdrawal ? "탈퇴 철회" : "탈퇴 신청", submit, busy || password.length < 8, true)}
                </>
              )}
              {choices?.linked
                .filter((key) => choices.social[key])
                .map((provider) =>
                  button(
                    socials[provider] + (withdrawal ? "로 철회 확인" : "로 탈퇴 확인"),
                    () =>
                      run(() =>
                        openBrowser({
                          provider,
                          command: { purpose: withdrawal ? "restore" : "withdrawal", reason },
                        }),
                      ),
                    busy,
                  ),
                )}
            </>
          )}
          {button("닫기", close, busy)}
        </>
      )}
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={s.body}>
          {notice}
        </Text>
      )}
      {withdrawal && button("로그아웃", logout, busy)}
    </View>
  );
}

const s = StyleSheet.create({
  group: { gap: 10, paddingVertical: 16 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  title: { fontSize: 19, color: "#272331", fontWeight: "700" },
  body: { fontSize: 15, lineHeight: 23, color: "#272331" },
  caption: { fontSize: 14, lineHeight: 21, color: "#615a6d" },
  button: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: "#ddd6e7",
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  primary: { backgroundColor: "#7044b3", borderColor: "#7044b3" },
  label: { fontSize: 15, fontWeight: "600", color: "#7044b3" },
  light: { color: "#fff" },
  dim: { opacity: 0.5 },
  error: { color: "#a63950" },
  detail: { padding: 14, borderRadius: 12, gap: 8, backgroundColor: "#f7f4fb" },
  input: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ddd6e7",
    color: "#272331",
    paddingHorizontal: 14,
  },
});
