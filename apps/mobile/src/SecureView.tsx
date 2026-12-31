import { AppState, Platform, StyleSheet, Text, View } from "react-native";
import { sheet, useTheme } from "./theme";
import { bridgeDocument } from "./policy";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { WebView } from "react-native-webview";
import { randomUUID } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { bridgeReceiver } from "@areun/mobile-contracts";
import { bindViewSession, buildNumber, origin } from "./client";
import { Button } from "./ui";
import { ViewSkeleton } from "./ViewSkeleton";

/** 대화 글자 크기. 기기에 두는 읽기 설정이라 로그아웃해도 남는다. */
const TEXT_SIZE = "areun.text-size";
export type Shaded = { top: boolean; bottom: boolean };
// 숨은 탐색 화면은 스스로 이용권을 갱신하지 못할 수 있다. 만료(10분) 전에 새로 연다.
const FRESH = 9.5 * 60_000;

export function SecureView({
  landing: seq = 0, hidden = false, asleep = false, stale, onExplore, onPanel, inbox, backAction, shade,
  roomId,
  studio,
  open,
  signIn,
  back,
  error,
}: {
  /** 값이 바뀌면 열린 화면을 다시 만들지 않고 탐색의 첫 목록(홈)으로 돌려보낸다. */
  landing?: number;
  hidden?: boolean;
  /** 대화방이나 제작이 열린 동안. 서버는 설치마다 한 화면만 인정하므로 이용권을 넘기고 내용만 남긴다. */
  asleep?: boolean;
  /** 이용권이 끝났거나 종료된 화면을 다시 보여야 할 때 */
  stale?: () => void;
  backAction: { current: (() => boolean) | null };
  onExplore?: (detail: boolean, ranking: boolean) => void;
  /** 탐색 머리의 종 버튼을 눌렀다. */
  inbox?: () => void;
  /** 화면 안에서 창이나 안쪽 화면이 열리고 닫혔다. */
  onPanel?: (open: boolean) => void;
  /** 웹 화면의 창이 바탕을 어둡게 했을 때. 화면 밖의 위아래 자리도 함께 어둡게 한다. */
  shade: (at?: Shaded) => void;
  roomId?: string;
  studio?: boolean;
  open: (id: string) => void;
  signIn: (intent?: string) => void;
  back: () => void;
  /** 열지 못했을 때. 없으면 그 자리에서 다시 시도하게 한다. */
  error?: () => void;
}) {
  const s = useS(), { c } = useTheme();
  const theme = c.dark ? "dark" : "light";
  const ref = useRef<WebView>(null);
  const [channel] = useState(() => {
    const nonce = randomUUID(),
      epoch = Date.now();
    return { nonce, epoch, session: bindViewSession(), receive: bridgeReceiver(origin, nonce, epoch) };
  });
  const sent = useRef(false);
  const started = useRef(false);
  const inDetail = useRef(false), panel = useRef(false), closed = useRef(false);
  const [painted, paint] = useState(false);
  const [failed, setFailed] = useState(false);
  const issued = useRef(0);
  const landed = useRef(seq);
  const resting = useRef(asleep), begun = useRef(false);
  useImperativeHandle(hidden ? undefined : backAction, () => () => {
      if (closed.current || !(inDetail.current || panel.current)) return false;
      ref.current?.postMessage(JSON.stringify({ type: "BACK", nonce: channel.nonce, epoch: channel.epoch }));
      return true;
  }, [channel]);
  useEffect(() => () => onPanel?.(false), [onPanel]);
  const documentURL = useRef<string | null>(null);
  const uri = origin + "/m/bootstrap";
  // 문서는 처음 열 때의 벌로 받는다. 값이 바뀌어도 다시 열지 않게 처음 것을 그대로 쥔다.
  // X-App-Theme은 새 앱만 보낸다. 서버는 이 머리글이 있을 때만 어두운 벌과 새 하단 메뉴 자리를 준다.
  const [request] = useState(() => ({ uri, headers: { "X-App-Build": String(buildNumber), "X-App-Theme": theme } }));
  const shown = useRef(theme);
  // 테마를 바꾸면 열려 있는 문서의 벌만 바꾼다.
  useEffect(() => {
    if (shown.current === theme) return;
    shown.current = theme;
    if (documentURL.current === uri) ref.current?.postMessage(JSON.stringify({ type: "THEME", theme, nonce: channel.nonce, epoch: channel.epoch }));
  }, [theme, uri, channel]);
  const issuing = useRef(false);
  useEffect(() => {
    closed.current = false;
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active" || closed.current) return;
      closed.current = true;
      ref.current?.postMessage(JSON.stringify({ type: "PAUSE", nonce: channel.nonce, epoch: channel.epoch }));
    });
    return () => {
      closed.current = true;
      listener.remove();
    };
  }, [channel]);

  useEffect(() => {
    if (hidden) return;
    if (closed.current || !channel.session.live() || (issued.current && Date.now() - issued.current > FRESH)) {
      stale?.();
      return;
    }
    if (!sent.current || landed.current === seq) return;
    landed.current = seq;
    inDetail.current = false;
    ref.current?.postMessage(JSON.stringify({ type: "LAND", landing: "home", nonce: channel.nonce, epoch: channel.epoch }));
  }, [hidden, seq, channel, stale]);
  useEffect(() => {
    if (resting.current === asleep) return;
    resting.current = asleep;
    if (closed.current || !sent.current) return;
    if (asleep) ref.current?.postMessage(JSON.stringify({ type: "SLEEP", nonce: channel.nonce, epoch: channel.epoch }));
    else if (!issued.current || Date.now() - issued.current <= FRESH) void authorize(begun.current ? "RENEW" : "INIT");
  });
  useEffect(() => () => shade(), [shade]);
  function fail() {
    closed.current = true;
    if (error) error();
    else setFailed(true);
  }
  // PAINTED를 모르는 서버에서도 뼈대가 화면을 계속 가리지 않는다.
  function reveal() {
    if (started.current) return;
    started.current = true;
    setTimeout(() => paint(true), 4000);
  }

  async function authorize(type: "INIT" | "RENEW") {
    const canSend = () => !closed.current && !resting.current && documentURL.current === uri && AppState.currentState === "active";
    if (issuing.current || !canSend()) return;
    issuing.current = true;
    const envelope = { nonce: channel.nonce, epoch: channel.epoch };
    try {
      const size = roomId && type === "INIT" ? await SecureStore.getItemAsync(TEXT_SIZE).catch(() => null) : null;
      const grant = await channel.session.issue(
        { screen: roomId ? "room" : studio ? "studio" : "explore", params: roomId ? { roomId } : {}, nonce: channel.nonce },
        type === "RENEW",
      );
      if (canSend() && channel.session.live()) {
        issued.current = Date.now();
        begun.current = true;
        if (type === "INIT") landed.current = seq;
        ref.current?.postMessage(JSON.stringify({ type, ...grant, ...envelope, landing: "home", ...(size && { size }) }));
        reveal();
      }
    } catch {
      if (canSend()) {
        ref.current?.postMessage(JSON.stringify({ type: "PAUSE", ...envelope }));
        closed.current = true;
        if (channel.session.live()) fail();
      }
    } finally {
      issuing.current = false;
    }
  }
  return (
    <View style={hidden ? s.hidden : s.view} pointerEvents={hidden ? "none" : "auto"} accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}>
    <WebView
      ref={ref}
      style={s.web}
      containerStyle={s.web}
      source={request}
      incognito
      sharedCookiesEnabled={false}
      thirdPartyCookiesEnabled={false}
      cacheEnabled={false}
      allowFileAccess={false}
      allowUniversalAccessFromFileURLs={false}
      mixedContentMode="never"
      javaScriptCanOpenWindowsAutomatically={false}
      allowsLinkPreview={false}
      hideKeyboardAccessoryView
      onOpenWindow={() => {}}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(r) => r.url === uri && r.isTopFrame !== false}
      onError={fail}
      onHttpError={fail}
      onContentProcessDidTerminate={fail}
      onRenderProcessGone={fail}
      onLoadStart={() => {
        documentURL.current = null;
      }}
      onLoadEnd={({ nativeEvent }) => {
        if (closed.current || nativeEvent.url !== uri || !channel.session.live()) return;
        documentURL.current = uri;
        ref.current?.postMessage(JSON.stringify({ type: "HELLO", epoch: channel.epoch, nonce: channel.nonce }));
        // 문서를 받는 사이에 테마가 바뀌었을 수 있다.
        if (shown.current !== request.headers["X-App-Theme"])
          ref.current?.postMessage(JSON.stringify({ type: "THEME", theme: shown.current, nonce: channel.nonce, epoch: channel.epoch }));
      }}
      onMessage={(event) => {
        const source = bridgeDocument(Platform.OS, origin, documentURL.current, event.nativeEvent.url);
        if (!source || !channel.session.live() || AppState.currentState !== "active") return;
        const msg = channel.receive(source, event.nativeEvent.data);
        // 끊긴 화면에서도 돌아가기는 받는다.
        if (!msg || (closed.current && msg.type !== "NAV_BACK")) return;
        if (msg.type === "PANEL" && sent.current) {
          panel.current = msg.payload.open;
          onPanel?.(msg.payload.open);
        } else if (msg.type === "EXPLORE" && sent.current && !roomId && !studio) {
          inDetail.current = msg.payload.detail;
          onExplore?.(msg.payload.detail, msg.payload.ranking);
        } else if (msg.type === "INBOX" && sent.current && !roomId && !studio) {
          inbox?.();
        } else if (msg.type === "READY" && !sent.current) {
          sent.current = true;
          void authorize("INIT");
        } else if (msg.type === "RENEW_VIEW" && sent.current) {
          void authorize("RENEW");
        } else if (msg.type === "LOGIN") signIn(msg.payload.intent);
        else if (msg.type === "OPEN_ROOM") open(msg.payload.roomId);
        else if (msg.type === "NAV_BACK") back();
        else if (msg.type === "PAINTED") paint(true);
        else if (msg.type === "SHADE") shade(msg.payload);
        else if (msg.type === "TEXT_SIZE") void SecureStore.setItemAsync(TEXT_SIZE, msg.payload.size).catch(() => {});
      }}
    />
    {failed ? (
      <View style={s.failed}>
        <Text style={s.notice}>화면을 불러오지 못했어요.</Text>
        <Button title="다시 시도" press={() => stale?.()} />
      </View>
    ) : !painted && <ViewSkeleton kind={roomId ? "room" : studio ? "studio" : "explore"} />}
    </View>
  );
}

const useS = sheet((c) => ({
  view: { flex: 1 },
  // 화면 밖에 두어 스크롤 위치와 불러온 표지를 지킨다.
  hidden: { ...StyleSheet.absoluteFill, opacity: 0, zIndex: -1 },
  web: { flex: 1, backgroundColor: c.bg },
  failed: { ...StyleSheet.absoluteFill, justifyContent: "center", gap: 18, paddingHorizontal: 28, backgroundColor: c.bg },
  notice: { fontSize: 15, lineHeight: 22, textAlign: "center", color: c.sub },
}));
