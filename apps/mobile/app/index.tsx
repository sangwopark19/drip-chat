import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  BackHandler,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewProps,
  Text,
  View,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as LocalAuth from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { z } from "zod";
import { consents, profile, recent, ROOM_REMOVAL_MAX } from "@areun/mobile-contracts";
import { call, type login, logout, onExpired, resumeSession, prepareInstallation } from "../src/client";
import { AppLock, coveredByTerms, sceneAfterLogin } from "../src/policy";
import { SecureView, type Shaded } from "../src/SecureView";
import { Wallet, useStoreRecovery } from "../src/Wallet";
import { registerPush, usePush } from "../src/push";
import { Attendance } from "../src/Attendance";
import { Blocks, Following, Inbox } from "../src/Inbox";
import { Account } from "../src/Account";
import { Chats, type RoomItem } from "../src/Chats";
import { forgetDraft, Login } from "../src/Login";
import { forget, spots } from "../src/load";
import { Me } from "../src/Me";
import { Ready, Settings, type Option, type Profile } from "../src/Settings";
import { Button, Icon, sheet, useTheme, useToast, useToastLift, type IconName } from "../src/ui";
import { cancelBrowser, finishBrowser, takeReturn } from "../src/browser-auth";

// 웹 하단 메뉴(nav-items.ts)와 같은 네 칸·순서다. 랭킹은 홈(탐색 웹 화면) 안의 탭으로 들어간다.
// 코드 안의 이름은 이동·알림 처리에 쓰여 그대로 두고, 화면에 보이는 이름만 웹과 맞춘다.
const tabs = ["탐색", "최근", "제작", "마이"] as const;
const nav: Record<Tab, [string, IconName]> = { 탐색: ["홈", "home"], 최근: ["채팅", "chat"], 제작: ["만들기", "plus"], 마이: ["마이", "user"] };
type Tab = (typeof tabs)[number];
type Screen = Tab | "방" | "로그인" | "준비" | "설정" | "지갑" | "계정" | "출석" | "알림함" | "신작 알림" | "차단 관리";
const isTab = (screen: Screen): screen is Tab => (tabs as readonly string[]).includes(screen);
/** 뒤로 버튼 옆에 적는, 돌아갈 화면의 이름 */
const names: Record<Screen, string> = {
  탐색: "홈", 최근: "채팅", 제작: "만들기", 마이: "마이", 방: "대화", 로그인: "로그인", 준비: "시작", 설정: "설정",
  지갑: "지갑", 계정: "계정", 출석: "출석", 알림함: "알림", "신작 알림": "신작 알림", "차단 관리": "차단 목록",
};
/** 떠 있는 하단 메뉴의 높이와 화면 바닥(안전 영역 위)에서 띄운 거리. 웹 화면의 --app-nav(document.ts)와 맞춘다. */
const NAV = 58, NAV_GAP = 12;
type Loaded = { rooms: RoomItem[]; options: Option[]; member: Profile };
const canChat = ({ member, options }: Loaded) => member.canAct && options.find((o) => o.topic === "chat_memory")?.action === "allow";
const allow = (option: Option, on: boolean) =>
  call("/consents/" + option.topic, { rev: option.rev, manifestHash: option.manifestHash, action: on ? "allow" : "revoke" }, "PUT");

export default function Home() {
  const s = useS(), { c } = useTheme();
  const insets = useSafeAreaInsets(), toast = useToast();
  const backAction = useRef<(() => boolean) | null>(null);
  const [screen, show] = useState<Screen>("탐색");
  // 하위 화면에서 돌아갈 곳. 하단 탭을 누르면 비운다.
  const trail = useRef<Screen[]>([]);
  const [explore, setExplore] = useState({ detail: false, ranking: false });
  const [editing, setEditing] = useState(false);
  const [landing, land] = useState(0);
  const [visit, revisit] = useState(0);
  const page = useRef<ScrollView>(null);
  const [shaded, shade] = useState<Shaded>();
  const [room, setRoom] = useState("");
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [list, setList] = useState<"loading" | "ready" | "failed">("loading");
  const [pulling, pull] = useState(false);
  const [status, setStatus] = useState("guest");
  const [options, setOptions] = useState<Option[]>([]);
  const [age, setAge] = useState<Profile | null>(null);
  const [covered, cover] = useState(true),
    [lock, setLock] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reply, setReply] = useState(false);
  const [intent, setIntent] = useState<string>();
  const scene = useRef<string>(undefined);
  // 시작 확인을 마친 뒤 이어서 열 탭
  const next = useRef<Tab>("탐색");
  const [returning, setReturning] = useState<ReturnType<typeof takeReturn>>(null);
  const lockState = useRef(new AppLock()),
    prompt = useRef(false),
    first = useRef(true);
  const [ready, setReady] = useState(0);
  const loading = useRef(0);
  const epoch = useRef(0),
    working = useRef(false);
  const keepScene = useCallback((value?: string) => {
    scene.current = value;
    setIntent(value);
  }, []);
  const load = useCallback(async (): Promise<Loaded> => {
    const version = epoch.current,
      request = ++loading.current;
    setList((now) => (now === "failed" ? "loading" : now));
    try {
      const [latest, choices, member, prefs] = await Promise.all([
        call("/rooms").then((data) => recent.parse(data)),
        call("/consents").then((data) => consents.parse(data)),
        call("/me").then((data) => profile.parse(data)),
        call("/preferences/push").then((x) => z.object({ reply: z.boolean() }).parse(x)),
      ]);
      if (version !== epoch.current || request !== loading.current) throw Error("expired");
      setList("ready");
      setRooms(latest.items);
      setAge(member);
      setOptions(choices.items);
      setReply(prefs.reply);
      return { rooms: latest.items, options: choices.items, member };
    } catch (error) {
      if (version === epoch.current && request === loading.current) setList((now) => (now === "ready" ? now : "failed"));
      throw error;
    }
  }, []);
  // 탭을 옮길 때는 이전 목록을 그대로 보인 채 조용히 새로 읽는다.
  const refresh = useCallback(() => load().then(() => undefined, () => undefined), [load]);
  const open = useCallback((id: string) => {
    setError("");
    setRoom(id);
    show((from) => {
      if (from !== "방") trail.current.push(from === "로그인" || from === "준비" ? "최근" : from);
      return "방";
    });
  }, []);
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
    forget();
    cancelBrowser();
    setReturning(null);
    setAge(null);
    setExplore({ detail: false, ranking: false });
    land((now) => now + 1);
    setRoom("");
    setRooms([]);
    setList("loading");
    setOptions([]);
    setReply(false);
    keepScene(undefined);
    trail.current = [];
    next.current = "탐색";
    setStatus("guest");
    setLock(false);
    show("탐색");
  }, [keepScene]);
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
        const { rooms: recentRooms } = await load();
        if (version !== epoch.current) return;
        if (first.current) show(recentRooms.length ? "최근" : "탐색");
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
  /** 탐색의 첫 목록(홈)으로 돌려보낸다. */
  const toExplore = useCallback(() => {
    trail.current = [];
    setExplore({ detail: false, ranking: false });
    land((now) => now + 1);
    show("탐색");
  }, []);
  const discovering = screen === "탐색";
  function navigate(tab: Tab) {
    setError("");
    if (tab === "탐색") {
      // 다른 탭에서 돌아올 때는 보던 자리(랭킹 포함)를 그대로 두고, 지금 탭을 다시 누르면 홈 맨 위로 올린다.
      if (discovering || explore.detail) return toExplore();
      trail.current = [];
      return show(tab);
    }
    trail.current = [];
    if (screen === tab) page.current?.scrollTo({ y: 0 });
    if (status === "guest") return show("로그인");
    if (tab === "최근" || tab === "마이") void refresh();
    if (tab === "제작" && !age?.canAct) {
      next.current = "제작";
      return show("준비");
    }
    show(tab);
  }
  /** 지갑을 내역 탭으로 열지. 마이의 "충전과 구매 내역"만 그렇게 연다. */
  const [ledger, setLedger] = useState(false);
  function go(page: Screen, history = false) {
    setError("");
    trail.current.push(screen);
    setLedger(history);
    show(page);
  }
  const back = useCallback(() => {
    setError("");
    const to = trail.current.pop();
    // 비회원이 로그인에서 돌아오면 보던 목록이나 작품이 그대로 있다.
    if (status !== "member") return show("탐색");
    if (screen === "방" || !to || to === "마이" || to === "최근") void refresh();
    // 탐색에서 연 대화는 보던 목록과 상세로 돌아간다.
    show(to ?? (screen === "방" ? "최근" : screen === "준비" ? "탐색" : "마이"));
  }, [refresh, screen, status]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (covered || status === "withdrawal") return false;
      if (backAction.current?.()) return true;
      if (screen === "탐색") {
        if (explore.detail || !explore.ranking) return false;
        toExplore();
      } else if (screen === "방" || !isTab(screen)) back();
      else toExplore();
      return true;
    });
    return () => subscription.remove();
  }, [screen, covered, status, explore, back, toExplore]);

  /** 고른 장면이 있으면 바로 그 대화로, 없으면 고르던 탭으로 간다. */
  const enter = useCallback(async (loaded: Loaded) => {
    const chosen = scene.current;
    if (chosen) {
      keepScene(undefined);
      try {
        const data = z.object({ roomId: z.uuid() }).parse(await call("/rooms", { intent: chosen, mode: "resume" }));
        open(data.roomId);
      } catch {
        toExplore();
        setError("장면을 다시 골라 주세요.");
      }
      return;
    }
    const tab = next.current;
    next.current = "탐색";
    if (tab === "탐색" && !loaded.rooms.length) toExplore();
    else show(tab === "탐색" ? "최근" : tab);
  }, [keepScene, open, toExplore]);
  const proceed = useCallback(async (loaded: Loaded) => {
    if (canChat(loaded)) await enter(loaded);
    else show("준비");
  }, [enter]);
  const signedIn = useCallback(async (auth: Awaited<ReturnType<typeof login>>) => {
    forgetDraft();
    keepScene(sceneAfterLogin(scene.current, auth));
    setStatus(auth.scope);
    if (auth.scope === "withdrawal") {
      show("계정");
      return;
    }
    let loaded = await load();
    const agreed = coveredByTerms(loaded.options);
    if (agreed.length) {
      // 기록하지 못하면 첫 대화 전에 다시 묻는다.
      await Promise.allSettled(agreed.map((option) => allow(option, true)));
      loaded = await load();
    }
    await proceed(loaded);
  }, [keepScene, load, proceed]);
  function signIn(pending?: string) {
    keepScene(pending);
    if (status === "guest") show("로그인");
    else doTask(async () => proceed(await load()));
  }
  const begin = (band: Profile["band"] | undefined, agree: boolean) =>
    doTask(async () => {
      if (band && age) await call("/me/age", { band, rev: age.rev }, "PUT");
      let loaded = await load();
      if (!loaded.member.canAct) return;
      const chat = loaded.options.find((o) => o.topic === "chat_memory");
      if (agree && chat && chat.action !== "allow") {
        await allow(chat, true);
        await Promise.allSettled(coveredByTerms(loaded.options).filter((o) => o !== chat).map((option) => allow(option, true)));
        loaded = await load();
      }
      await enter(loaded);
    });
  const changeLock = (on: boolean) =>
    doTask(async () => {
      if (on && !(await LocalAuth.authenticateAsync({ promptMessage: "잠금 설정", disableDeviceFallback: true })).success) {
        setError("등록된 생체인증이 필요해요.");
        return;
      }
      await SecureStore.setItemAsync("areun.lock", on ? "on" : "off", { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
      setLock(on);
      toast("저장했어요");
    });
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
          const loaded = await load();
          // 시작 확인 중에 본인확인을 마쳤으면 그 화면에서 이어 간다. 지갑은 열린 채 구매 자격만 다시 읽는다.
          if ("identity" in returning.action && returning.action.identity === "app_age" && live() && screen === "준비") await proceed(loaded);
        }
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [returning, covered, busy, status, load, signOut, signedIn, proceed, screen]);
  const member = status === "member";
  const fromPush = useCallback((id?: string) => {
    if (id) return open(id);
    trail.current = [];
    show("알림함");
  }, [open]);
  usePush(member && !covered, reply || options.some(o => o.topic === "ad" && o.action === "allow"), fromPush);
  useStoreRecovery(member && !covered && screen !== "지갑", call);
  const stale = useCallback(() => revisit((value) => value + 1), []);
  const web = screen === "방" || discovering || screen === "제작";
  // 랭킹은 홈 안의 탭이라 보는 동안에도 홈 칸이 켜진다.
  const selected = screen;
  // 웹처럼 작품 상세와 작품 편집에서는 하단 탭을 숨긴다. 쓰던 작품을 두고 탭으로 나가는 일도 막는다.
  const bar = status !== "withdrawal" && isTab(screen) && !(discovering ? explore.detail : screen === "제작" && editing);
  // 로고 글자는 벌마다 색이 다른 그림을 쓴다. tintColor를 쓰면 표식까지 한 색이 된다.
  const wordmark = c.dark ? require("../assets/wordmark-dark.png") : require("../assets/wordmark.png");
  // 웹 화면에서 창이 열리면 하단 메뉴가 창 위에 뜨지 않게 숨긴다.
  const floating = bar && !(web && (shaded?.top || shaded?.bottom));
  // 뒤로 버튼이 실제로 여는 화면. back()의 규칙과 같다.
  // eslint-disable-next-line react-hooks/refs -- trail은 화면을 바꾸는 호출과 늘 함께 바뀐다.
  const parent = status !== "member" ? "탐색" : trail.current.at(-1) ?? (screen === "준비" ? "탐색" : "마이");
  useToastLift(insets.bottom + (floating ? NAV_GAP + NAV + 12 : 24));
  // 로그인·가입에서는 키보드가 뜨면 끝까지 내린다. 입력칸만 보이고 바로 아래 버튼이 키보드에 가리는 일을 막는다.
  useEffect(() => {
    if (screen !== "로그인") return;
    const shown = Keyboard.addListener("keyboardDidShow", () => page.current?.scrollToEnd({ animated: true }));
    return () => shown.remove();
  }, [screen]);
  if (covered)
    return (
      <View collapsable={false} testID="areun-screen-covered" style={s.cover}>
        <Image accessibilityLabel="아른" style={s.mark} source={wordmark} />
        {error ? (
          <View style={s.retry}>
            <Text style={s.coverText}>{error}</Text>
            <Button title="다시 시도" press={() => void resume()} />
            <Button kind="text" title="로그아웃" press={signOut} />
          </View>
        ) : (
          <ActivityIndicator color={c.brand} />
        )}
      </View>
    );
  const view = { backAction, open, signIn, back, shade };
  return (
    <View collapsable={false} testID={"areun-screen-" + ready} style={s.page}>
      <SafeAreaView style={s.page}>
        {!web && (
          <View style={s.header}>
            {isTab(screen) || status === "withdrawal" ? (
              <Pressable accessibilityRole="button" accessibilityLabel="아른 홈" disabled={status === "withdrawal"} style={s.home} onPress={() => navigate("탐색")}>
                <Image style={s.logo} source={wordmark} />
              </Pressable>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel={names[parent] + "(으)로 돌아가기"} hitSlop={2} style={({ pressed }) => [s.backButton, pressed && s.dim]} onPress={back}>
                <Icon name="left" size={20} />
                <Text numberOfLines={1} style={s.backText}>{names[parent]}</Text>
              </Pressable>
            )}
            <View style={s.space} />
            {process.env.EXPO_PUBLIC_AREUN_PROFILE !== "production" && <Text style={s.badge}>개발용 · 모의 결제</Text>}
            {member && isTab(screen) && (
              <Pressable accessibilityRole="button" accessibilityLabel="알림" style={({ pressed }) => [s.bell, pressed && s.dim]} onPress={() => go("알림함")}>
                <Icon name="bell" size={20} color={c.ink} />
              </Pressable>
            )}
          </View>
        )}
        {!!error && (
          <Pressable accessibilityRole="alert" accessibilityHint="누르면 닫혀요" style={s.warn} onPress={() => setError("")}>
            <Text style={s.warnText}>{error}</Text>
          </Pressable>
        )}
        {/* 안드로이드는 키보드가 떠도 창이 줄지 않아 웹 화면까지 자리를 비운다. iOS 웹 화면은 WKWebView가 직접 피한다. */}
        <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={web ? 0 : 16} enabled={Platform.OS === "android" || !web} style={s.page}>
          {/* 탐색은 다른 탭으로 옮겨도 남겨 둔다. 돌아왔을 때 보던 자리와 표지가 그대로 있다. */}
          {status !== "withdrawal" && (
            <SecureView
              key={"explore" + status + ready + "-" + visit}
              {...view}
              back={stale}
              hidden={!discovering}
              asleep={screen === "방" || screen === "제작"}
              landing={landing}
              stale={stale}
              inbox={() => go("알림함")}
              onExplore={(detail, ranking) => setExplore({ detail, ranking })}
            />
          )}
          {(screen === "방" || screen === "제작") && (
            <SecureView
              key={screen + room + ready}
              {...view}
              roomId={screen === "방" ? room : undefined}
              studio={screen === "제작"}
              onPanel={screen === "제작" ? setEditing : undefined}
              error={() => {
                back();
                setError("화면을 불러올 수 없어요.");
              }}
            />
          )}
          {!web && (
            <Page
              key={screen}
              ref={page}
              name={isTab(screen) ? screen : undefined}
              contentContainerStyle={[s.body, bar && s.above]}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              refreshControl={
                screen === "최근" ? (
                  <RefreshControl tintColor={c.brand} refreshing={pulling} onRefresh={() => {
                    pull(true);
                    void refresh().finally(() => pull(false));
                  }} />
                ) : undefined
              }
            >
              {screen === "로그인" && <Login intent={!!intent} busy={busy} run={doTask} signedIn={signedIn} />}
              {screen === "준비" && age && (
                <Ready age={age} chat={options.find((o) => o.topic === "chat_memory")} intent={!!intent} busy={busy} begin={begin} call={call}
                  later={() => { keepScene(undefined); toExplore(); }} />
              )}
              {screen === "최근" && (
                <Chats rooms={rooms} loaded={list === "ready"} busy={busy || list === "loading"} open={open} reload={() => void refresh()} explore={toExplore}
                  remove={(ids, done) => doTask(async () => {
                    // 나눠 지우다 중간에 끊겨도 이미 지운 방은 목록에서 빠진다.
                    for (let from = 0; from < ids.length; from += ROOM_REMOVAL_MAX) {
                      const part = ids.slice(from, from + ROOM_REMOVAL_MAX);
                      await call("/rooms/delete", { ids: part });
                      setRooms((now) => now.filter((r) => !part.includes(r.roomId)));
                    }
                    done();
                    void refresh();
                  })} />
              )}
              {screen === "마이" && <Me call={call} profile={age} rooms={rooms} go={(page) => (isTab(page) ? navigate(page) : go(page))} history={() => go("지갑", true)} open={open} signOut={signOut} />}
              {screen === "설정" && (
                <Settings age={age} options={options} reply={reply} lock={lock} busy={busy} call={call}
                  choose={() => { next.current = "마이"; go("준비"); }} account={() => go("계정")} blocks={() => go("차단 관리")} setLock={changeLock}
                  consent={(option, on) => doTask(async () => {
                    if (on && option.topic === "ad") await registerPush(true);
                    await allow(option, on);
                    await load();
                    toast("저장했어요");
                  })}
                  setReply={(on) => doTask(async () => {
                    if (on) await registerPush(true);
                    await call("/preferences/push", { reply: on }, "PUT");
                    setReply(on);
                    toast("저장했어요");
                  })} />
              )}
              {screen === "출석" && <Attendance call={call} chats={() => navigate(rooms.length ? "최근" : "탐색")} />}
              {screen === "알림함" && <Inbox call={call} open={open} settings={() => go("설정")} />}
              {screen === "신작 알림" && <Following call={call} explore={toExplore} />}
              {screen === "차단 관리" && <Blocks call={call} />}
              {/* 인증 완료 직후 서버에서 구매 자격을 다시 읽고 이전 구매 선택은 이어받지 않는다. */}
              {screen === "지갑" && <Wallet key={age?.rev} first={ledger ? "내역" : "충전"} call={call} />}
              {screen === "계정" && <Account call={call} email={age?.email} withdrawal={status === "withdrawal"} logout={signOut} />}
            </Page>
          )}
        </KeyboardAvoidingView>
        {floating && (
          <View accessibilityRole="tablist" style={s.tabs}>
            {tabs.map((tab) => {
              const [label, icon] = nav[tab];
              const active = selected === tab;
              return (
                <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={label}
                  style={({ pressed }) => [s.tab, pressed && s.dim]} onPress={() => navigate(tab)}>
                  <Icon name={icon} size={22} color={active ? c.brand : c.sub} />
                  <Text maxFontSizeMultiplier={1.3} style={[s.tabLabel, active && s.selected]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </SafeAreaView>
      <Shade on={web && !!shaded?.top} edge="top" />
      <Shade on={web && !!shaded?.bottom} edge="bottom" />
    </View>
  );
}
/** 웹 화면의 창 바탕(document.ts의 dialog::backdrop)과 같은 색으로 상태 표시줄과 홈 막대 자리를 덮는다. */
function Shade({ on, edge }: { on: boolean; edge: "top" | "bottom" }) {
  const s = useS();
  const height = useSafeAreaInsets()[edge];
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!on) return opacity.setValue(0);
    Animated.timing(opacity, { toValue: 1, duration: 120, useNativeDriver: true }).start();
  }, [on, opacity]);
  return <Animated.View pointerEvents="none" style={[s.shade, { [edge]: 0, height, opacity }]} />;
}
/** 이름이 있는 화면은 마지막으로 보던 자리에서 연다. 하단 탭이 생기며 높이가 바뀌므로 자리가 잡힌 뒤 한 번 더 맞춘다. */
function Page({ name, ref, ...props }: ScrollViewProps & { name?: string; ref: RefObject<ScrollView | null> }) {
  const [y] = useState(() => (name && spots.get(name)) || 0);
  const placed = useRef(!y);
  const mark = name ? ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => { if (placed.current) spots.set(name, Math.max(0, nativeEvent.contentOffset.y)); } : undefined;
  return <ScrollView {...props} ref={ref} contentOffset={{ x: 0, y }} scrollEventThrottle={16}
    onLayout={() => {
      if (placed.current) return;
      requestAnimationFrame(() => {
        placed.current = true;
        ref.current?.scrollTo({ y, animated: false });
      });
    }}
    onScroll={mark} onScrollEndDrag={mark} onMomentumScrollEnd={mark} />;
}
const useS = sheet((c) => ({
  page: { flex: 1, backgroundColor: c.bg },
  // 웹 화면의 창 덮개(document.ts의 dialog::backdrop)와 늘 같은 값이어야 한다. 이미 깔린 앱이 이 값을 쓰므로 벌에 따라 바꾸지 않는다.
  shade: { position: "absolute", left: 0, right: 0, backgroundColor: "rgba(20,14,18,0.45)" },
  cover: { flex: 1, justifyContent: "center", alignItems: "center", gap: 28, paddingHorizontal: 28, backgroundColor: c.bg },
  mark: { width: 157, height: 28 },
  retry: { alignSelf: "stretch", gap: 10 },
  coverText: { marginBottom: 8, fontSize: 15, lineHeight: 22, textAlign: "center", color: c.sub },
  home: { minHeight: 44, justifyContent: "center" },
  logo: { width: 112.4, height: 20 },
  space: { flex: 1 },
  backButton: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 2, marginLeft: -6, paddingRight: 10 },
  backText: { maxWidth: 180, fontSize: 13, lineHeight: 19, fontWeight: "600", color: c.sub },
  bell: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -12 },
  tabLabel: { fontSize: 12, lineHeight: 16, fontWeight: "600", color: c.sub },
  selected: { color: c.brand },
  header: { paddingHorizontal: 16, minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12 },
  badge: { fontSize: 12, lineHeight: 16, color: c.hint },
  body: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40 },
  // 떠 있는 하단 메뉴에 마지막 줄이 가리지 않게 비운다.
  above: { paddingBottom: NAV_GAP + NAV + 24 },
  warn: { marginHorizontal: 16, marginVertical: 8, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16, borderWidth: 1, borderColor: c.dangerLine, backgroundColor: c.card },
  warnText: { fontSize: 14, lineHeight: 20, color: c.danger },
  dim: { opacity: 0.6 },
  tabs: {
    position: "absolute", left: 16, right: 16, bottom: NAV_GAP, height: NAV, flexDirection: "row", paddingHorizontal: 8,
    borderRadius: NAV / 2, borderWidth: 1, borderColor: c.line, backgroundColor: c.card,
    shadowColor: "#000", shadowOpacity: c.shadow, shadowRadius: 15, shadowOffset: { width: 0, height: 10 }, elevation: 8,
  },
  tab: { flex: 1, gap: 3, alignItems: "center", justifyContent: "center", borderRadius: NAV / 2 },
}));
