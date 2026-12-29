import { AppState, BackHandler, Platform } from "react-native";
import { bridgeDocument } from "./policy";
import { useEffect, useRef, useState } from "react";
import { WebView } from "react-native-webview";
import { randomUUID } from "expo-crypto";
import { bridgeReceiver } from "@areun/mobile-contracts";
import { bindViewSession, buildNumber, origin } from "./client";

export function SecureView({
  ranking, onExplore,
  roomId,
  studio,
  open,
  signIn,
  back,
  error,
}: {
  ranking: boolean;
  onExplore: (detail: boolean, ranking: boolean) => void;
  roomId?: string;
  studio?: boolean;
  open: (id: string) => void;
  signIn: (intent?: string) => void;
  back: () => void;
  error: () => void;
}) {
  const ref = useRef<WebView>(null);
  const [channel] = useState(() => {
    const nonce = randomUUID(),
      epoch = Date.now();
    return { nonce, epoch, session: bindViewSession(), receive: bridgeReceiver(origin, nonce, epoch) };
  });
  const sent = useRef(false);
  const inDetail = useRef(false);
  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!inDetail.current) return false;
      ref.current?.postMessage(JSON.stringify({ type: "BACK", nonce: channel.nonce, epoch: channel.epoch }));
      return true;
    });
    return () => listener.remove();
  }, [channel]);
  const documentURL = useRef<string | null>(null);
  const uri = origin + "/m/bootstrap";
  const issuing = useRef(false);
  const closed = useRef(false);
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

  async function authorize(type: "INIT" | "RENEW") {
    const canSend = () => !closed.current && documentURL.current === uri && AppState.currentState === "active";
    if (issuing.current || !canSend()) return;
    issuing.current = true;
    const envelope = { nonce: channel.nonce, epoch: channel.epoch };
    try {
      const grant = await channel.session.issue(
        { screen: roomId ? "room" : studio ? "studio" : "explore", params: roomId ? { roomId } : {}, nonce: channel.nonce },
        type === "RENEW",
      );
      if (canSend() && channel.session.live()) ref.current?.postMessage(JSON.stringify({ type, ...grant, ...envelope, landing: ranking ? "rank" : "home" }));
    } catch {
      if (canSend()) {
        ref.current?.postMessage(JSON.stringify({ type: "PAUSE", ...envelope }));
        closed.current = true;
        if (channel.session.live()) error();
      }
    } finally {
      issuing.current = false;
    }
  }
  return (
    <WebView
      ref={ref}
      source={{ uri, headers: { "X-App-Build": String(buildNumber) } }}
      incognito
      sharedCookiesEnabled={false}
      thirdPartyCookiesEnabled={false}
      cacheEnabled={false}
      allowFileAccess={false}
      allowUniversalAccessFromFileURLs={false}
      mixedContentMode="never"
      javaScriptCanOpenWindowsAutomatically={false}
      allowsLinkPreview={false}
      onOpenWindow={() => {}}
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(r) => r.url === uri && r.isTopFrame !== false}
      onError={error}
      onHttpError={error}
      onContentProcessDidTerminate={error}
      onRenderProcessGone={error}
      onLoadStart={() => {
        documentURL.current = null;
      }}
      onLoadEnd={({ nativeEvent }) => {
        if (closed.current || nativeEvent.url !== uri || !channel.session.live()) return;
        documentURL.current = uri;
        ref.current?.postMessage(JSON.stringify({ type: "HELLO", epoch: channel.epoch, nonce: channel.nonce }));
      }}
      onMessage={(event) => {
        const source = bridgeDocument(Platform.OS, origin, documentURL.current, event.nativeEvent.url);
        if (!source || closed.current || !channel.session.live() || AppState.currentState !== "active") return;
        const msg = channel.receive(source, event.nativeEvent.data);
        if (!msg) return;
        if (msg.type === "PANEL" && roomId && sent.current) inDetail.current = msg.payload.open;
        else if (msg.type === "EXPLORE" && sent.current && !roomId && !studio) {
          inDetail.current = msg.payload.detail;
          onExplore(msg.payload.detail, msg.payload.ranking);
        } else if (msg.type === "READY" && !sent.current) {
          sent.current = true;
          void authorize("INIT");
        } else if (msg.type === "RENEW_VIEW" && sent.current) {
          void authorize("RENEW");
        } else if (msg.type === "LOGIN") signIn(msg.payload.intent);
        else if (msg.type === "OPEN_ROOM") open(msg.payload.roomId);
        else if (msg.type === "NAV_BACK") back();
      }}
    />
  );
}
