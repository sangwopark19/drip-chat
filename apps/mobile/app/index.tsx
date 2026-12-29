import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  AppState,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as LocalAuth from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { z } from "zod";
import { consents, profile, recent } from "@areun/mobile-contracts";
import { call, login, logout, roomCover, onExpired, resumeSession, prepareInstallation } from "../src/client";
import { AppLock, sceneAfterLogin } from "../src/policy";
import { SecureView } from "../src/SecureView";
import { Wallet, useStoreRecovery } from "../src/Wallet";
import { registerPush, usePush } from "../src/push";
import { Attendance } from "../src/Attendance";
import { Inbox } from "../src/Inbox";
import { Account, PasswordReset, SocialLogin, VerifyAge } from "../src/Account";
import { cancelBrowser, finishBrowser, takeReturn } from "../src/browser-auth";

const tabs = ["탐색", "랭킹", "제작", "최근", "마이"] as const;
const nav = {
  탐색: ["홈", require("../assets/home.png")],
  랭킹: ["랭킹", require("../assets/rank.png")],
  제작: ["제작", require("../assets/create.png")],
  최근: ["채팅", require("../assets/chat.png")],
  마이: ["마이", require("../assets/me.png")],
} as const;
type Screen = (typeof tabs)[number] | "방" | "로그인" | "설정" | "지갑" | "계정";
const labels = {
  chat_memory: "대화와 기억",
  image: "이미지 생성",
  voice: "음성 합성",
  ad: "아른 광고 알림",
  night: "야간 광고 알림 · 21시~08시",
};
type Options = z.infer<typeof consents>["items"];
function Button({ title, press, quiet = false }: { title: string; press: () => void; quiet?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={press} style={({ pressed }) => [s.btn, quiet && s.lite, pressed && s.dim]}>
      <Text style={quiet ? s.link : s.white}>{title}</Text>
    </Pressable>
  );
}
function RoomAvatar({item}: {item:z.infer<typeof recent>["items"][number]}) {
  const [uri, setUri] = useState<string>();
  const {art} = item;
  useEffect(()=>{
    if(!art) return;
    const request=new AbortController();
    void roomCover(art.workId,art.id,request.signal).then(src=>{
      if(!request.signal.aborted) setUri(src);
    }).catch(()=>{});
    return ()=>request.abort();
  },[art]);
  return uri ? <Image style={s.avatar} source={{uri}}/> : <View style={s.avatar}><Text style={s.initial}>{Array.from(item.title)[0]}</Text></View>;
}
export default function Home() {
  const backAction = useRef<(() => boolean) | null>(null);
  const [screen, show] = useState<Screen>("탐색");
  const [explore, setExplore] = useState({detail: false, ranking: false});
  const [visit, revisit] = useState(0);
  const [room, setRoom] = useState("");
  const [rooms, setRooms] = useState<z.infer<typeof recent>["items"]>([]);
  const [status, setStatus] = useState("guest");
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState("");
  const [signup, setSignup] = useState(false),
    [agree, setAgree] = useState(false);
  const [options, setOptions] = useState<Options>([]);
  const [age, setAge] = useState<z.infer<typeof profile> | null>(null);
  const [covered, cover] = useState(true),
    [lock, setLock] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reply, setReply] = useState(false);
  const [intent, setIntent] = useState<string>();
  const [returning, setReturning] = useState<ReturnType<typeof takeReturn>>(null);
  const lockState = useRef(new AppLock()),
    prompt = useRef(false),
    first = useRef(true);
  const [ready, setReady] = useState(0);
  const [recentLoaded, setRecentLoaded] = useState(false);
  const loading = useRef(0);
  const epoch = useRef(0),
    working = useRef(false);
  const load = useCallback(async () => {
    const version = epoch.current,
      request = ++loading.current;
    setRooms([]);
    setRecentLoaded(false);
    const [list, choices, member, prefs] = await Promise.all([
      call("/rooms").then((data) => recent.parse(data)),
      call("/consents").then((data) => consents.parse(data)),
      call("/me").then((data) => profile.parse(data)),
      call("/preferences/push").then((x) => z.object({ reply: z.boolean() }).parse(x)),
    ]);
    if (version !== epoch.current || request !== loading.current) throw Error("expired");
    setRecentLoaded(true);
    setRooms(list.items);
    setAge(member);
    setOptions(choices.items);
    setReply(prefs.reply);
    return list.items.length;
  }, []);
  function open(id: string) {
    setRoom(id);
    show("방");
  }
  function doTask(fn: () => Promise<unknown>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    const version = epoch.current;
    fn()
      .catch((err) => {
        if (version === epoch.current)
          setError(
            err.message === "stale"
              ? "설정이 바뀌었어요. 다시 확인해 주세요."
              : err.message === "restricted"
                ? "입력한 정보와 이용 조건을 확인해 주세요."
                : "요청을 마치지 못했어요. 연결과 로그인 상태를 확인해 주세요.",
          );
      })
      .finally(() => {
        working.current = false;
        setBusy(false);
      });
  }
  const clearAccount = useCallback(() => {
    loading.current++;
    cancelBrowser();
    setReturning(null);
    setPassword("");
    setEmail("");
    setName("");
    setAgree(false);
    setAge(null);
    setSignup(false);
    setExplore({detail:false, ranking:false});
    setRoom("");
    setRooms([]);
    setRecentLoaded(false);
    setOptions([]);
    setReply(false);
    setIntent(undefined);
    setStatus("guest");
    setLock(false);
    show("탐색");
  }, []);
  const resume = useCallback(async () => {
    if (prompt.current || AppState.currentState === "background") return;
    const version = ++epoch.current;
    try {
      cover(true);
      setError("");
      await prepareInstallation();
      const enabled = (await SecureStore.getItemAsync("areun.lock")) === "on";
      if (version !== epoch.current) return;
      if (lockState.current.check(enabled, Date.now())) {
        prompt.current = true;
        const check = await LocalAuth.authenticateAsync({
          promptMessage: "아른 잠금 해제",
          cancelLabel: "취소",
          disableDeviceFallback: true,
        }).finally(() => {
          prompt.current = false;
        });
        if (version !== epoch.current || !check.success) {
          setError("잠금을 해제해야 대화를 볼 수 있어요.");
          return;
        }
      }
      const fresh = await resumeSession();
      if (version !== epoch.current) return;
      if (fresh.scope === "member") {
        const count = await load();
        if (version !== epoch.current) return;
        if (first.current) show(count ? "최근" : "탐색");
      } else {
        if (first.current) clearAccount();
        if (fresh.scope === "withdrawal") show("계정");
      }
      setStatus(fresh.scope);
      setLock(enabled);
      if (version === epoch.current && AppState.currentState === "active") {
        lockState.current.unlocked();
        first.current = false;
        setReady(version);
        cover(false);
      }
    } catch {
      if (version === epoch.current) setError("서버에 연결하지 못했어요.");
    }
  }, [load, clearAccount]);
  const signOut = useCallback(() => {
    const version = ++epoch.current;
    first.current = true;
    cover(true);
    clearAccount();
    setError("");
    logout()
      .then(() => {
        if (version === epoch.current) void resume();
      })
      .catch(() => {
        if (version === epoch.current) setError("로그아웃을 완료하려면 연결을 확인해 주세요.");
      });
  }, [clearAccount, resume]);
  useEffect(() => {
    const invalidate = () => {
      ++epoch.current;
    };
    const unsubscribe = onExpired(signOut);
    const callback = Linking.addEventListener("url", ({ url }) => {
      const result = takeReturn(url);
      if (result) setReturning(result);
    });
    const timer = setTimeout(() => void resume(), 0);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void resume();
        return;
      }
      cover(true);
      if (prompt.current && state === "inactive") return;
      ++epoch.current;
      lockState.current.leave(Date.now());
    });
    return () => {
      invalidate();
      unsubscribe();
      callback.remove();
      clearTimeout(timer);
      sub.remove();
    };
  }, [resume, signOut]);
  function navigate(tab: Screen) {
    setError("");
    if (tab === "탐색" || tab === "랭킹") {
      setExplore({detail:false, ranking:tab === "랭킹"});
      revisit(value=>value+1);
      show(tab);
      return;
    }
    if (status === "guest") {
      show("로그인");
      return;
    }
    if (tab === "최근" || tab === "마이") {
      if (working.current) return;
      doTask(load);
    }
    if (tab === "제작" && !age?.canAct) {
      show("설정");
      return;
    }
    show(tab);
  }
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (covered || status === "withdrawal") return false;
      if (backAction.current?.()) return true;
      if (screen === "탐색" || screen === "랭킹") {
        if (explore.detail || !explore.ranking) return false;
        setExplore({detail:false,ranking:false});
        revisit(value=>value+1);
        show("탐색");
        return true;
      }
      if (screen === "방") {
        setRooms([]);
        setRecentLoaded(false);
        void load().catch(() => setError("최근 목록을 다시 불러와 주세요."));
        show("최근");
      } else if(screen === "설정" || screen === "지갑" || screen === "계정") show("마이");
      else {setExplore({detail:false,ranking:false});show("탐색");}
      return true;
    });
    return () => subscription.remove();
  }, [screen, covered, status, load, explore]);
  const signedIn = useCallback(async (auth: Awaited<ReturnType<typeof login>>) => {
    setPassword("");
    setIntent((pending) => sceneAfterLogin(pending, auth));
    setStatus(auth.scope);
    if (auth.scope === "withdrawal") {
      show("계정");
      return;
    }
    await load();
    show("설정");
  }, [load]);
  function signIn(pending?: string) {
    setIntent(pending);
    show(status === "guest" ? "로그인" : "설정");
  }
  useEffect(() => {
    if (!returning || covered || busy) return;
    const timer = setTimeout(() => {
      const version = epoch.current;
      const live = () => version === epoch.current && AppState.currentState === "active";
      if (!live() || working.current) return;
      setReturning(null);
      doTask(async () => {
        const result = await finishBrowser(returning, live);
        if (!live() || !result) return;
        if (result.auth) {
          await signedIn(result.auth);
          return;
        }
        if (result.message) Alert.alert("아른", result.message);
        if (result.signOut) signOut();
        else if (status === "member") {
          await load();
          if ("identity" in returning.action && returning.action.identity === "app_age" && live())
            show((current) => (current === "지갑" ? "지갑" : "설정"));
        }
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [returning, covered, busy, status, load, signOut, signedIn]);
  const member = status === "member";
  const fromPush = useCallback((id?: string) => {
    if (!id) return show("설정");
    setRoom(id);
    show("방");
  }, []);
  usePush(member && !covered, reply || options.some(o => o.topic === "ad" && o.action === "allow"), fromPush);
  useStoreRecovery(member && !covered && screen !== "지갑", call);
  const canStart = age?.canAct && options.find((x) => x.topic === "chat_memory")?.action === "allow";
  const discovering = screen === "탐색" || screen === "랭킹";
  const web = screen === "방" || discovering || screen === "제작";
  const selected = discovering ? (explore.ranking ? "랭킹":"탐색") : screen;
  const full = screen === "방" || (discovering && explore.detail);
  const secondary = ["로그인","지갑","계정","설정"].includes(screen);
  if (covered)
    return (
      <View collapsable={false} testID="areun-screen-covered" style={s.cover}>
        <Text style={s.brand}>아른</Text>
        {error ? (
          <>
            <Text style={s.note}>{error}</Text>
            <Button title="다시 시도" press={() => void resume()} />
            <Button quiet title="로그아웃" press={signOut} />
          </>
        ) : (
          <ActivityIndicator color="#9a2963" />
        )}
      </View>
    );
  return (
    <View collapsable={false} testID={"areun-screen-" + ready} style={s.page}>
      <SafeAreaView style={s.page}>
        {!web && <View style={s.header}>
          {secondary && status !== "withdrawal" && <Pressable accessibilityRole="button" accessibilityLabel="뒤로 가기" style={s.iconButton}
            onPress={()=>navigate(member?"마이":"탐색")}><Image style={s.icon} source={require("../assets/back.png")}/></Pressable>}
          <Pressable accessibilityRole="button" accessibilityLabel="아른 홈" disabled={status==="withdrawal"} onPress={()=>navigate("탐색")}>
            <Image style={s.logo} source={require("../assets/wordmark.png")}/>
          </Pressable>
          <View style={s.space}/>
          {process.env.EXPO_PUBLIC_AREUN_PROFILE !== "production" && <Text style={s.badge}>개발용 · 모의 결제</Text>}
          {busy && <ActivityIndicator color="#9a2963"/>}
        </View>}
        {!!error && (
          <Text accessibilityRole="alert" style={s.warn}>
            {error}
          </Text>
        )}
        {/* 안드로이드는 키보드가 떠도 창이 줄지 않아 웹 화면까지 자리를 비운다. iOS 웹 화면은 WKWebView가 직접 피한다. */}
        <KeyboardAvoidingView behavior="padding" enabled={Platform.OS === "android" || !web} style={s.page}>
          {web ? (
            <SecureView
              key={screen + room + visit}
              backAction={backAction}
              ranking={screen==="랭킹"}
              onExplore={(detail,ranking)=>setExplore({detail,ranking})}
              roomId={screen === "방" ? room : undefined}
              studio={screen === "제작"}
              open={open}
              signIn={signIn}
              back={() => navigate(member ? "최근" : "탐색")}
              error={() => {
                setRooms([]);
                setRecentLoaded(false);
                show(member ? "최근" : "로그인");
                setError("화면을 불러올 수 없어요.");
              }}
            />
          ) : (
            <ScrollView
              contentContainerStyle={s.body}
              keyboardShouldPersistTaps="handled"
              refreshControl={
                screen === "최근" ? <RefreshControl refreshing={busy} onRefresh={() => doTask(load)} /> : undefined
              }
            >
              <Text style={s.heading}>{screen === "최근" ? "최근 대화" : screen === "설정" ? "이용 설정" : screen === "로그인" && signup ? "회원가입" : screen}</Text>
              {screen==="로그인" && !!intent && <Text style={s.note}>로그인 후 고른 장면에서 대화를 시작할 수 있어요.</Text>}
              {screen === "로그인" && (
                <>
                  <TextInput
                    placeholder="이메일"
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    style={s.field}
                    value={email}
                    onChangeText={setEmail}
                  />
                  <TextInput
                    placeholder="비밀번호"
                    secureTextEntry
                    style={s.field}
                    value={password}
                    onChangeText={setPassword}
                  />
                  {signup && (
                    <>
                      <TextInput placeholder="닉네임" style={s.field} value={name} onChangeText={setName} />
                      {process.env.EXPO_PUBLIC_AREUN_PROFILE === "production" && (
                        <View style={s.row}>
                          <Button quiet title="이용약관" press={() => doTask(() => Linking.openURL("https://areun.ai/policy/terms"))} />
                          <Button quiet title="개인정보처리방침" press={() => doTask(() => Linking.openURL("https://areun.ai/policy/privacy"))} />
                        </View>
                      )}
                      <View style={s.row}>
                        <Text style={s.text}>만 14세 이상 · 이용약관과 개인정보 처리 안내 확인</Text>
                        <Switch value={agree} onValueChange={setAgree} />
                      </View>
                    </>
                  )}
                  <Button
                    title={signup ? "계정 만들기" : "이메일로 로그인"}
                    press={() =>
                      doTask(async () => {
                        if (signup && !agree) {
                          setError("가입 조건을 먼저 확인해 주세요.");
                          return;
                        }
                        await signedIn(
                          await login(
                            signup
                              ? { mode: "signup", name, email, password, consents: { age: true, privacy: true, terms: true } }
                              : { mode: "login", email, password },
                          ),
                        );
                      })
                    }
                  />
                  <Button quiet title={signup ? "기존 계정 사용" : "이메일로 가입"} press={() => setSignup(!signup)} />
                  {!signup && <PasswordReset call={call} email={email} />}
                  <SocialLogin
                    call={call}
                    signup={signup}
                    agreed={agree}
                    onSession={(data) => doTask(async () => signedIn(await login(data, "/auth/exchange")))}
                  />
                </>
              )}
              {screen === "최근" && (
                <>
                  {!recentLoaded && !busy && <Button title="다시 불러오기" press={() => doTask(load)} />}
                  {recentLoaded && rooms.length === 0 && (
                    <>
                      <Text style={s.note}>아직 이어갈 대화가 없어요.</Text>
                      <Button title="작품 둘러보기" press={() => navigate("탐색")} />
                    </>
                  )}
                  {rooms.map((r) => (
                    <Pressable key={r.roomId} style={s.item} onPress={() => open(r.roomId)}>
                      <RoomAvatar key={r.art?.id} item={r}/>
                      <View style={s.space}><Text numberOfLines={1} style={s.title}>{r.title}</Text>
                      <Text style={s.note}>
                        {r.activeGeneration ? "답변을 쓰고 있어요" : r.position ? "읽던 곳부터 이어보기" : "대화 이어보기"}
                      </Text></View>
                      <Image style={s.icon} source={require("../assets/next.png")}/>
                    </Pressable>
                  ))}
                </>
              )}
              {screen === "설정" && (
                <>
                  {age && !age.band && (
                    <>
                      <Text style={s.title}>현재 연령대를 선택해 주세요</Text>
                      <Text style={s.note}>대화·댓글·제작은 만 {age.minAge}세부터 이용할 수 있어요.</Text>
                      <Text style={s.note}>앱에서 구매하려면 본인확인으로 만 19세 이상임을 확인해야 해요.</Text>
                      {(["under15", "15_18", "19_plus"] as const).map((band, i) => (
                        <Button
                          key={band}
                          quiet
                          title={["만 15세 미만", "만 15~18세", "만 19세 이상"][i]}
                          press={() =>
                            doTask(async () => {
                              await call("/me/age", { band, rev: age.rev }, "PUT");
                              await load();
                            })
                          }
                        />
                      ))}
                    </>
                  )}
                  {age?.band && !age.canAct && <Text style={s.warn}>만 {age.minAge}세 이상인지 확인하기 전에는 기존 대화만 읽을 수 있어요.</Text>}
                  {age && !age.canAct && <VerifyAge call={call} />}
                  <Text style={s.note}>각 기능에 필요한 정보만 사용해요. 선택하지 않아도 기존 기록을 볼 수 있어요.</Text>
                  <View style={s.row}>
                    <Text style={s.text}>답변 완료 알림</Text>
                    <Switch
                      value={reply}
                      onValueChange={(value) =>
                        doTask(async () => {
                          if (value) await registerPush(true);
                          await call("/preferences/push", { reply: value }, "PUT");
                          setReply(value);
                        })
                      }
                    />
                  </View>
                  {options.map((o) => (
                    <View key={o.topic} style={s.item}>
                      <View style={s.row}>
                        <Text style={s.text}>{labels[o.topic]}</Text>
                        <Switch
                          value={o.action === "allow"}
                          disabled={
                            busy || (o.topic === "night" && options.find((c) => c.topic === "ad")?.action !== "allow")
                          }
                          onValueChange={(v) =>
                            doTask(async () => {
                              if (v && o.topic === "ad") await registerPush(true);
                              await call(
                                "/consents/" + o.topic,
                                { rev: o.rev, manifestHash: o.manifestHash, action: v ? "allow" : "revoke" },
                                "PUT",
                              );
                              await load();
                            })
                          }
                        />
                      </View>
                      <Text style={s.note}>
                        {o.recipients.join(", ")} · {o.purposes.join(", ")}
                        {"\n"}
                        {o.fields.join(", ")}
                      </Text>
                    </View>
                  ))}
                  {intent && canStart && (
                    <Button
                      title="고른 장면으로 시작"
                      press={() =>
                        doTask(async () => {
                          const data = z
                            .object({ roomId: z.uuid() })
                            .parse(await call("/rooms", { intent: intent, mode: "resume" }));
                          setIntent(undefined);
                          open(data.roomId);
                        })
                      }
                    />
                  )}
                  {!intent && canStart && <Button title="작품 둘러보기" press={() => navigate("탐색")} />}
                  <Button quiet title="최근 대화로 이동" press={() => navigate("최근")} />
                </>
              )}
              {screen === "마이" && (
                <>
                  <Attendance call={call} />
                  <Inbox call={call} open={open} />
                  <Button quiet title="이용 설정과 알림" press={() => show("설정")} />
                  <Button quiet title="지갑과 구매 내역" press={() => show("지갑")} />
                  <Button quiet title="계정 관리" press={() => show("계정")} />
                  <View style={s.row}>
                    <Text style={s.text}>생체인증 잠금</Text>
                    <Switch
                      value={lock}
                      onValueChange={(v) =>
                        doTask(async () => {
                          if (
                            v &&
                            !(await LocalAuth.authenticateAsync({ promptMessage: "잠금 설정", disableDeviceFallback: true }))
                              .success
                          ) {
                            setError("등록된 생체인증이 필요해요.");
                            return;
                          }
                          await SecureStore.setItemAsync("areun.lock", v ? "on" : "off", { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
                          setLock(v);
                        })
                      }
                    />
                  </View>
                  <Button quiet title="로그아웃" press={signOut} />
                </>
              )}
              {/* 인증 완료 직후 서버에서 구매 자격을 다시 읽고 이전 구매 선택은 이어받지 않는다. */}
              {screen === "지갑" && <Wallet key={age?.rev} call={call} />}
              {screen === "계정" && <Account call={call} withdrawal={status === "withdrawal"} logout={signOut} />}
            </ScrollView>
          )}
        </KeyboardAvoidingView>
        {status !== "withdrawal" && !full && !secondary && (
          <View style={s.tabs}>
            {tabs.map(tab => {
              const [label, icon] = nav[tab];
              const active = selected === tab;
              return <Pressable key={tab} accessibilityRole="tab" accessibilityState={{selected:active}}
                accessibilityLabel={label} style={({pressed})=>[s.tab,pressed&&s.dim]} onPress={() => navigate(tab)}>
                <Image source={icon} style={[s.icon, active&&s.activeIcon]}/>
                <Text style={[s.tabLabel, active&&s.selected]}>{label}</Text>
              </Pressable>;
            })}
          </View>
        )}
      </SafeAreaView>
    </View>
  );
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#fffcfa" },
  cover: { flex: 1, justifyContent: "center", alignItems: "center", gap: 20, backgroundColor: "#fffcfa" },
  brand: { fontSize: 42, fontWeight: "900", color: "#9a2963" },
  logo: {width:105,height:21},
  space:{flex:1},
  iconButton:{width:44,height:44,alignItems:"center",justifyContent:"center",marginLeft:-12},
  icon:{width:22,height:22,tintColor:"#645a63"},
  activeIcon:{tintColor:"#9a2963"},
  tabLabel:{fontSize:11,fontWeight:"500",color:"#645a63"},
  selected:{color:"#9a2963",fontWeight:"700"},
  avatar:{width:48,height:48,borderRadius:24,backgroundColor:"#f7ebf0",justifyContent:"center",alignItems:"center"},
  initial:{color:"#9a2963",fontSize:20,fontWeight:"800"},
  header: { paddingHorizontal: 20, minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12 },
  badge: { flex: 1, fontSize: 12, color: "#796d86" },
  body: { padding: 22, gap: 14, paddingBottom: 72 },
  heading: { fontWeight: "800", fontSize: 27, color: "#241f26", marginBottom: 12 },
  item: { flexDirection:"row",alignItems:"center",borderColor: "#e3dadd", borderBottomWidth: 1, paddingVertical: 14, gap: 8 },
  title: { color: "#241f26", fontSize: 19, fontWeight: "700" },
  note: { color: "#645a63", lineHeight: 21 },
  warn: { color: "#9d2548", padding: 12 },
  text: { flex: 1, color: "#241f26", fontSize: 16, fontWeight: "600" },
  btn: {
    paddingHorizontal: 16,
    minHeight: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#9a2963",
  },
  lite: { backgroundColor: "#f5f1f0" },
  link: { color: "#9a2963", fontWeight: "700", fontSize: 16 },
  white: { fontWeight: "700", color: "white", fontSize: 16 },
  dim: { opacity: 0.6 },
  field: { padding: 14, borderRadius: 12, backgroundColor: "#f5f1f0", fontSize: 16, color: "#241f26" },
  row: { flexDirection: "row", gap: 12, alignItems: "center" },
  tabs: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderColor: "#e3dadd" },
  tab: { flex: 1, minHeight: 60, gap:4, alignItems: "center", justifyContent: "center" },
});
