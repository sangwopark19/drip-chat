import { crownValidity, readerWallet } from "@areun/mobile-contracts";
import * as SecureStore from "expo-secure-store";
import { getRandomBytes, randomUUID } from "expo-crypto";
import { walletPurchases, simulated, billingLabel } from "./billing";
import { VerifyAge } from "./Account";
import { uuid7 } from "./policy";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { z } from "zod";

type Props = { call: (path: string, body?: unknown, method?: string, key?: string) => Promise<unknown> };
const count = z.int().nonnegative();
const product = z.object({
  sku: z.string(),
  version: z.int().positive(),
  paid: count,
  bonus: count,
  durationSeconds: count,
  paidValidity: z.enum(["renewable-year", "perpetual"]).nullable().optional(),
  won: z.int().positive(),
  currency: z.literal("KRW"),
});
const catalog = z.object({ mock: z.literal(simulated), items: z.array(product) });
const reference = z.object({ orderId: z.string().min(1) });
const totals = readerWallet.extend({ mock: z.literal(simulated) });
type Item = z.infer<typeof product> & { display?: string };
type Choice = { product: Item; key: string };
const number = (n: number) => n.toLocaleString("ko-KR");
const label = (item: Item) => (item.paid ? `${number(item.paid)} 크라운` : "메모리+ 30일");

export function useStoreRecovery(enabled: boolean, call: Props["call"]) {
  useEffect(() => {
    if (!enabled || simulated) return;
    const bridge = walletPurchases(Platform.OS === "ios" ? "ios" : "android", call, () => {}, randomUUID, SecureStore);
    void bridge.sync().catch(() => {});
    return () => bridge.close();
  }, [enabled, call]);
}

export function Wallet({ call }: Props) {
  const [wallet, setWallet] = useState<z.infer<typeof totals>>();
  const [validity, setValidity] = useState<z.infer<typeof crownValidity>>();
  const [items, setItems] = useState<Item[]>([]);
  const [choice, setChoice] = useState<Choice>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [section, setSection] = useState("충전");
  const purchases = useRef<ReturnType<typeof walletPurchases> | null>(null);
  const pending = useRef(false);
  const active = useRef(false);
  const load = useCallback(async () => {
    const bridge = purchases.current;
    const balance = await call("/wallet");
    if (!active.current || purchases.current !== bridge || !bridge) return;
    const next = totals.parse(balance);
    if (!next.canOrder) setChoice(undefined);
    setWallet(next);
    const dates = await call("/wallet/validity").then((data) => crownValidity.parse(data)).catch(() => undefined);
    if (!active.current || purchases.current !== bridge) return;
    setValidity(dates);
    try {
      const products = catalog.parse(await call("/products")).items;
      const native = simulated ? [] : await bridge.products();
      if (!active.current || purchases.current !== bridge) return;
      const available = simulated
        ? products
        : products.flatMap((item) => {
            if (item.paid && Platform.OS === "android" && item.paidValidity !== "renewable-year") return [];
            const matches = native.filter(
              (x) => x.sku === item.sku && Number(x.won) === item.won && x.currency === item.currency,
            );
            return matches.length === 1 ? [{ ...item, display: matches[0].displayPrice }] : [];
          });
      setItems(available);
      if (!available.length) setNotice("스토어 상품과 가격을 확인할 수 없어요.");
    } catch {
      if (active.current && purchases.current === bridge) {
        setItems([]);
        setNotice("스토어 상품과 가격을 확인할 수 없어요.");
      }
    }
  }, [call]);

  useEffect(() => {
    active.current = true;
    const bridge = walletPurchases(
      Platform.OS === "ios" ? "ios" : "android",
      call,
      () => {
        if (active.current) void load().catch(() => {});
      },
      randomUUID,
      SecureStore,
    );
    purchases.current = bridge;
    const resume = async () => {
      try {
        const results = await bridge.sync();
        if (purchases.current !== bridge) return;
        if (results.includes("pending")) setNotice("확인이 필요한 주문이 있어요.");
      } catch {
        if (purchases.current === bridge) setNotice("진행 중인 주문을 다시 확인해 주세요.");
      }
      if (purchases.current === bridge)
        await load().catch(() => {
          if (active.current) setNotice("지갑을 불러오지 못했어요.");
        });
    };
    void resume();
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active" && !pending.current) void resume();
    });
    return () => {
      active.current = false;
      purchases.current = null;
      listener.remove();
      bridge.close();
    };
  }, [load, call]);

  const run = async (work: () => Promise<string>) => {
    if (pending.current || !active.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const message = await work();
      if (active.current) {
        setNotice(message);
        setChoice(undefined);
        await load();
      }
    } catch {
      if (active.current) {
        setNotice("지갑에서 처리 중인 주문을 확인해 주세요.");
        await load().catch(() => {});
      }
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  };
  const settle = async (id: string, granted = false) => {
    const bridge = purchases.current;
    if (!bridge) return "";
    const result = await (granted ? bridge.resume(id) : bridge.start(id));
    return result === "done"
      ? "주문을 처리했어요."
      : result === "cancelled"
        ? "주문을 취소했어요."
        : "주문 상태를 다시 확인해 주세요.";
  };
  const confirm = ({ product: item, key }: Choice) =>
    run(async () => {
      const order = reference.extend({ sku: z.string(), won: count }).parse(
        await call(
          "/orders",
          {
            sku: item.sku,
            version: item.version,
            quote: {
              currency: item.currency,
              won: item.won,
              ...(item.paidValidity === "renewable-year" && { paidValidity: item.paidValidity }),
            },
          },
          "POST",
          key,
        ),
      );
      if (item.sku !== order.sku || item.won !== order.won || !active.current) throw Error("requote");
      return settle(order.orderId);
    });

  return (
    <View style={s.page}>
      <View style={s.header}>
        {["충전", "유효기간", "내역"].map((item) => (
          <Pressable
            key={item}
            accessibilityRole="button"
            accessibilityState={{ selected: section === item }}
            style={s.refresh}
            disabled={busy}
            onPress={() => {
              setSection(item);
              setChoice(undefined);
              setNotice("");
            }}
          >
            <Text style={section === item ? s.link : s.note}>{item}</Text>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={s.refresh}
          onPress={() =>
            run(async () => {
              await purchases.current?.sync();
              return "잔액과 미완료 구매를 확인했어요.";
            })
          }
        >
          <Text style={s.link}>구매 복구</Text>
        </Pressable>
      </View>
      <View style={s.card}>
        <Text style={s.link}>{billingLabel}</Text>
        <Text style={s.balance}>{wallet ? number(wallet.paid + wallet.bonus + wallet.dev) : "—"} 크라운</Text>
        {!!wallet && (
          <Text style={s.note}>
            유료 {number(wallet.paid)} · 보너스 {number(wallet.bonus)}
            {wallet.dev > 0 ? ` · 기타 ${number(wallet.dev)}` : ""}
          </Text>
        )}
        {wallet?.memoryUntil && (
          <Text style={s.note}>메모리+ 종료 {new Date(wallet.memoryUntil).toLocaleString("ko-KR")}</Text>
        )}
      </View>
      {busy || (!wallet && !notice) ? <ActivityIndicator color="#7044b3" /> : null}
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={s.note}>
          {notice}
        </Text>
      )}
      {section === "유효기간" && (
        <View style={s.card}>
          <Text style={s.name}>구매처별 유료 크라운</Text>
          {validity ? (
            <>
              <Text style={s.note}>웹 · {number(validity.sources.web)}개</Text>
              <Text style={s.note}>Google Play · {number(validity.sources.play + validity.sources.playLegacy)}개</Text>
              <Text style={s.note}>App Store · {number(validity.sources.apple)}개 · 기한 없음</Text>
              {!!validity.sources.playLegacy && (
                <Text style={s.note}>Google Play 잔액 중 기존 구매분 {number(validity.sources.playLegacy)}개는 기한이 없어요.</Text>
              )}
              <Text style={s.note}>같은 계정의 대화와 콘텐츠에는 구매처에 관계없이 함께 쓸 수 있어요. 유료분은 만료일이 가까운 순서로 사용해요.</Text>
              {validity.lots.map((lot, i) => (
                <View style={s.item} key={i}>
                  <Text style={s.name}>{lot.origin === "web" ? "웹" : "Google Play"} · {number(lot.remaining)}개</Text>
                  <View>
                    <Text style={s.note}>{lot.until}까지</Text>
                    {lot.next && <Text style={s.link}>연장 시 {lot.next}까지</Text>}
                  </View>
                </View>
              ))}
              <Text style={s.note}>웹과 신규 Google Play 유료분은 충전일부터 1년간 사용할 수 있어요. 만료 30일 전부터 1년씩, 충전일부터 최대 5년까지 연장할 수 있어요. 날짜는 한국 시간 기준이에요.</Text>
              {validity.extendable > 0 && (
                <Pressable accessibilityRole="button" style={s.button} disabled={busy}
                  onPress={() => run(async () => {
                    const result = z.object({ extended: count }).parse(await call("/wallet/extend", {}, "POST"));
                    return result.extended ? number(result.extended) + "개의 유효기간을 1년 연장했어요." : "지금 연장할 수 있는 크라운이 없어요.";
                  })}>
                  <Text style={s.confirm}>{number(validity.extendable)}개 1년 연장</Text>
                </Pressable>
              )}
            </>
          ) : <Text style={s.note}>유효기간을 불러오지 못했어요. 잠시 후 지갑을 다시 열어 주세요.</Text>}
        </View>
      )}
      {section === "내역" &&
        wallet &&
        (wallet.history.length ? (
          wallet.history.map((order) => (
            <View style={s.item} key={order.orderId}>
              <View style={s.details}>
                <Text style={s.name}>{order.paid ? number(order.paid) + " 크라운" : "메모리+ 30일"}</Text>
                <Text style={s.note}>
                  {order.store === "play" ? "Play" : "Apple"} · {new Date(order.createdAt).toLocaleDateString("ko-KR")}
                </Text>
              </View>
              <View>
                <Text style={s.name}>{number(order.won)}원</Text>
                <Text style={s.note}>
                  {order.refunded
                    ? number(order.refunded) + "원 취소"
                    : order.status === "paid"
                      ? "완료"
                      : order.status === "failed"
                        ? "취소"
                        : "처리 중"}
                </Text>
              </View>
            </View>
          ))
        ) : (
          <Text style={s.note}>아직 주문이 없어요.</Text>
        ))}
      {section === "충전" && (
        <>
          {wallet?.unfinished.map((order) => (
            <Pressable
              key={order.orderId}
              style={s.card}
              disabled={busy || order.state === "review"}
              accessibilityRole="button"
              onPress={() => run(() => settle(order.orderId, !simulated || order.state === "granted"))}
            >
              <Text style={s.link}>
                {order.state === "review" ? "확인 대기 중" : "구매 상태 확인"} · {number(order.won)}원
              </Text>
              <Text style={s.note}>
                {items.find((i) => i.sku === order.sku)?.paid ? "크라운" : "메모리+"} · 주문 끝 번호{" "}
                {order.orderId.slice(-6)}
              </Text>
            </Pressable>
          ))}
          {wallet && !wallet.canOrder && (
            <View style={s.card}>
              <Text style={s.note}>크라운과 메모리+는 본인확인을 마친 만 19세 이상 회원만 구매할 수 있어요.</Text>
              {!busy && <VerifyAge call={call} />}
            </View>
          )}
          {choice ? (
            <View style={s.card}>
              <Text style={s.name}>
                {label(choice.product)} · {choice.product.display ?? number(choice.product.won) + "원"}
              </Text>
              {!!choice.product.paid && <Text style={s.note}>앱에서 충전한 크라운은 대화와 콘텐츠 이용에 쓸 수 있어요.</Text>}
              {choice.product.paidValidity === "renewable-year" && (
                <Text style={s.note}>유료분은 충전일부터 1년이며 만료 30일 전부터 1년씩 최대 5년까지 연장할 수 있어요. 충전 보너스는 기한이 없어요.</Text>
              )}
              <Text style={s.note}>현재 계정으로 구매할까요?</Text>
              <Pressable accessibilityRole="button" disabled={busy} style={s.button} onPress={() => confirm(choice)}>
                <Text style={s.confirm}>구매 확인</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={s.refresh}
                onPress={() => setChoice(undefined)}
              >
                <Text style={s.link}>취소</Text>
              </Pressable>
            </View>
          ) : (
            items.map((item) => {
              const onHold = !!wallet?.unfinished.some((order) => order.sku === item.sku);
              const activePass = item.durationSeconds > 0 && Platform.OS === "android" && !!wallet?.memoryUntil;
              const disabled = busy || !wallet?.canOrder || onHold || activePass;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled }}
                  key={item.sku}
                  disabled={disabled}
                  onPress={() => {
                    setChoice({ product: item, key: uuid7(getRandomBytes(16)) });
                    setNotice("");
                  }}
                  style={s.item}
                >
                  <View style={s.details}>
                    <Text style={s.name}>{label(item)}</Text>
                    <Text style={s.note}>
                      {item.durationSeconds
                        ? "자동 갱신 없음"
                        : item.paidValidity === "renewable-year"
                          ? "유료분 1년 · 연장 가능" + (item.bonus ? ` · 보너스 ${number(item.bonus)}개 무기한` : "")
                          : item.bonus ? `보너스 ${number(item.bonus)}개 · 유효기간 없음` : "유효기간 없음"}
                    </Text>
                  </View>
                  <Text style={disabled ? s.note : s.link}>
                    {onHold ? "처리 중" : activePass ? "이용 중" : (item.display ?? number(item.won) + "원")}
                  </Text>
                </Pressable>
              );
            })
          )}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  page: { backgroundColor: "#fff", gap: 12, paddingBottom: 32 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" },

  link: { color: "#7044b3", fontSize: 15, fontWeight: "600" },
  card: { borderRadius: 18, backgroundColor: "#f6f1fe", padding: 20, gap: 10 },
  balance: { fontSize: 27, fontWeight: "700", color: "#272331" },
  note: { fontSize: 14, color: "#615a6f", lineHeight: 21 },
  name: { color: "#272331", fontWeight: "600", fontSize: 16 },
  item: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#dfdce5",
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  details: { gap: 4, flex: 1 },
  refresh: { alignItems: "center", justifyContent: "center", minHeight: 44, paddingHorizontal: 6 },
  button: { padding: 14, borderRadius: 12, backgroundColor: "#7044b3", alignItems: "center" },
  confirm: { color: "#fff", fontWeight: "700", fontSize: 16 },
});
