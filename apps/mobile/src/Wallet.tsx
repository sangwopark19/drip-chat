import { crownValidity, readerWallet } from "@areun/mobile-contracts";
import * as SecureStore from "expo-secure-store";
import { getRandomBytes, randomUUID } from "expo-crypto";
import { walletPurchases, simulated, billingLabel } from "./billing";
import { VerifyAge } from "./Account";
import { uuid7 } from "./policy";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform, Text, View } from "react-native";
import { z } from "zod";
import { Bone, Button, Card, Empty, Group, Heading, Icon, Note, number, Row, RowBones, sheet, Tabs } from "./ui";

const sections = ["충전", "유효기간", "내역"] as const;
type Section = (typeof sections)[number];
type Props = {
  call: (path: string, body?: unknown, method?: string, key?: string) => Promise<unknown>;
  /** 처음 열 탭. 안 주면 충전 */
  first?: Section;
};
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
const day = (at: string) => new Date(at).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" });
const label = (item: Item) => (item.paid ? `${number(item.paid)} 크라운` : "메모리+ 30일");

export function useStoreRecovery(enabled: boolean, call: Props["call"]) {
  useEffect(() => {
    if (!enabled || simulated) return;
    const bridge = walletPurchases(Platform.OS === "ios" ? "ios" : "android", call, () => {}, randomUUID, SecureStore);
    void bridge.sync().catch(() => {});
    return () => bridge.close();
  }, [enabled, call]);
}

export function Wallet({ call, first = "충전" }: Props) {
  const s = useS();
  const [wallet, setWallet] = useState<z.infer<typeof totals>>();
  const [validity, setValidity] = useState<z.infer<typeof crownValidity>>();
  const [items, setItems] = useState<Item[]>([]);
  const [choice, setChoice] = useState<Choice>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [section, setSection] = useState<Section>(first);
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

  const loading = !wallet && !notice;
  const price = (item: Item) => item.display ?? number(item.won) + "원";
  return (
    <View style={s.page}>
      <Heading right={!simulated ? undefined : <Text style={s.test}>{billingLabel}</Text>}>지갑</Heading>
      <Card style={s.total}>
        <View style={s.tag}><Icon name="coins" size={16} /><Text style={s.note}>보유 크라운</Text></View>
        {wallet ? <Text style={s.balance}>{number(wallet.paid + wallet.bonus + wallet.dev)}</Text> : <Bone w={140} h={34} />}
        {!wallet ? <Bone w={150} h={19} /> : (
          <Text style={s.note}>
            충전 {number(wallet.paid)} · 보너스 {number(wallet.bonus)}
            {wallet.dev > 0 ? ` · 기타 ${number(wallet.dev)}` : ""}
          </Text>
        )}
        {wallet?.memoryUntil && <Text style={s.note}>메모리+ {day(wallet.memoryUntil)}까지</Text>}
      </Card>
      <Tabs items={sections} value={section} disabled={busy} change={(item) => { setSection(item); setChoice(undefined); setNotice(""); }} />
      {!!notice && <Note>{notice}</Note>}
      {loading && (section === "충전" ? (
        <View accessible accessibilityLabel="불러오는 중" style={s.list}>{[0, 1, 2, 3].map((i) => <Bone key={i} h={68} r={16} />)}</View>
      ) : <RowBones count={4} />)}
      {section === "유효기간" && !loading && (
        validity ? (
          <View style={s.parts}>
            <Group title="구매처별 충전 크라운">
              <Row title="웹" value={number(validity.sources.web) + "개"} />
              <Row title="Google Play" value={number(validity.sources.play + validity.sources.playLegacy) + "개"}
                hint={validity.sources.playLegacy ? `기존 구매분 ${number(validity.sources.playLegacy)}개는 기한이 없어요.` : undefined} />
              <Row title="App Store" value={number(validity.sources.apple) + "개 · 기한 없음"} last />
            </Group>
            {validity.lots.length > 0 && (
              <Group title="유효기간이 있는 크라운">
                {validity.lots.map((lot, i) => (
                  <Row key={i} title={`${lot.origin === "web" ? "웹" : "Google Play"} · ${number(lot.remaining)}개`} hint={lot.next ? `연장하면 ${lot.next}까지` : undefined}
                    value={lot.until + "까지"} last={i === validity.lots.length - 1} />
                ))}
              </Group>
            )}
            <View style={s.page}>
              {validity.extendable > 0 && (
                <Button title={`${number(validity.extendable)}개 1년 연장`} busy={busy} press={() => run(async () => {
                  const result = z.object({ extended: count }).parse(await call("/wallet/extend", {}, "POST"));
                  return result.extended ? number(result.extended) + "개의 유효기간을 1년 연장했어요." : "지금 연장할 수 있는 크라운이 없어요.";
                })} />
              )}
              <Card>
                <Text lineBreakStrategyIOS="hangul-word" style={s.note}>같은 계정의 대화와 콘텐츠에는 구매처에 관계없이 함께 쓸 수 있어요. 충전분은 만료일이 가까운 순서로 사용해요.</Text>
                <Text lineBreakStrategyIOS="hangul-word" style={s.note}>웹과 신규 Google Play 충전분은 충전일부터 1년간 사용할 수 있어요. 만료 30일 전부터 1년씩, 충전일부터 최대 5년까지 연장할 수 있어요. 날짜는 한국 시간 기준이에요.</Text>
              </Card>
            </View>
          </View>
        ) : <Empty title="유효기간을 불러오지 못했어요"><Button kind="line" icon="restore" title="다시 불러오기" press={() => void load().catch(() => setNotice("지갑을 불러오지 못했어요."))} /></Empty>
      )}
      {section === "내역" && wallet && (wallet.history.length ? (
        <View>
          {wallet.history.map((order, i) => (
            <Row key={order.orderId} title={order.paid ? number(order.paid) + " 크라운" : "메모리+ 30일"} last={i === wallet.history.length - 1}
              hint={`${order.store === "play" ? "Google Play" : "App Store"} · ${day(order.createdAt)}`}
              right={(
                <View style={s.amount}>
                  <Text style={s.won}>{number(order.won)}원</Text>
                  <Text style={s.note}>{order.refunded ? number(order.refunded) + "원 취소" : order.status === "paid" ? "완료" : order.status === "failed" ? "취소" : "처리 중"}</Text>
                </View>
              )} />
          ))}
        </View>
      ) : <Empty title="아직 구매 내역이 없어요" />)}
      {section === "충전" && !loading && (
        <>
          {wallet?.unfinished.map((order) => (
            <Card key={order.orderId} style={s.item}>
              <View style={s.fill}>
                <Text style={s.name}>{items.find((i) => i.sku === order.sku)?.paid ? "크라운" : "메모리+"} · {number(order.won)}원</Text>
                <Text style={s.note}>주문 끝 번호 {order.orderId.slice(-6)}</Text>
              </View>
              <Button kind="line" style={s.buy} title={order.state === "review" ? "확인 대기 중" : "구매 상태 확인"} disabled={busy || order.state === "review"}
                press={() => run(() => settle(order.orderId, !simulated || order.state === "granted"))} />
            </Card>
          ))}
          {wallet && !wallet.canOrder && (
            <Card>
              <Text lineBreakStrategyIOS="hangul-word" style={s.note}>크라운과 메모리+는 본인확인을 마친 만 19세 이상 회원만 구매할 수 있어요.</Text>
              {!busy && <VerifyAge call={call} />}
            </Card>
          )}
          {choice ? (
            <Card>
              <Text style={s.name}>{label(choice.product)}</Text>
              <Text style={s.price}>{price(choice.product)}</Text>
              {!!choice.product.paid && <Text lineBreakStrategyIOS="hangul-word" style={s.note}>앱에서 충전한 크라운은 대화와 콘텐츠 이용에 쓸 수 있어요.</Text>}
              {choice.product.paidValidity === "renewable-year" && (
                <Text lineBreakStrategyIOS="hangul-word" style={s.note}>충전분은 충전일부터 1년이며 만료 30일 전부터 1년씩 최대 5년까지 연장할 수 있어요. 충전 보너스는 기한이 없어요.</Text>
              )}
              <View style={s.pair}>
                <Button kind="soft" title="취소" disabled={busy} press={() => setChoice(undefined)} />
                <Button title="구매하기" busy={busy} press={() => void confirm(choice)} style={s.grow} />
              </View>
            </Card>
          ) : (
            <View style={s.list}>
              {items.map((item, i) => {
                const onHold = !!wallet?.unfinished.some((order) => order.sku === item.sku);
                const activePass = item.durationSeconds > 0 && Platform.OS === "android" && !!wallet?.memoryUntil;
                const disabled = busy || !wallet?.canOrder || onHold || activePass;
                return (
                  <Card key={item.sku} style={[s.item, !i && s.lead]}>
                    <View style={s.fill}>
                      <Text style={s.amountText}>{item.paid ? <>{number(item.paid)}<Text style={s.unit}> 크라운</Text></> : label(item)}</Text>
                      <Text lineBreakStrategyIOS="hangul-word" style={s.note}>
                        {item.durationSeconds
                          ? "자동 갱신 없음"
                          : item.paidValidity === "renewable-year"
                            ? "충전분 1년 · 연장 가능" + (item.bonus ? ` · 보너스 ${number(item.bonus)}개 무기한` : "")
                            : item.bonus ? `보너스 ${number(item.bonus)}개 · 유효기간 없음` : "유효기간 없음"}
                      </Text>
                    </View>
                    {/* 본인확인 전에는 확인 버튼이 화면의 하나뿐인 로즈 버튼이다. */}
                    <Button kind={i || !wallet?.canOrder ? "line" : "main"} style={s.buy} disabled={disabled} label={`${label(item)}, ${price(item)} 구매`}
                      title={onHold ? "처리 중" : activePass ? "이용 중" : price(item)}
                      press={() => { setChoice({ product: item, key: uuid7(getRandomBytes(16)) }); setNotice(""); }} />
                  </Card>
                );
              })}
            </View>
          )}
          <Button kind="text" icon="restore" title="구매 복구" busy={busy && !choice} disabled={busy} press={() => run(async () => {
            await purchases.current?.sync();
            return "잔액과 미완료 구매를 확인했어요.";
          })} />
        </>
      )}
    </View>
  );
}

const useS = sheet((c) => ({
  page: { gap: 12 },
  total: { gap: 4 },
  tag: { flexDirection: "row", alignItems: "center", gap: 6 },
  balance: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.56, color: c.ink, fontVariant: ["tabular-nums"] },
  test: { fontSize: 12, lineHeight: 16, color: c.sub },
  note: { fontSize: 13, lineHeight: 19, color: c.sub },
  name: { fontSize: 15, lineHeight: 22, fontWeight: "600", color: c.ink },
  // 글자를 크게 쓰는 기기에서는 버튼이 아랫줄로 내려간다.
  fill: { flexGrow: 1, flexShrink: 1, flexBasis: 130, gap: 2 }, grow: { flex: 1 },
  parts: { gap: 30 },
  amount: { alignItems: "flex-end" }, won: { fontSize: 15, lineHeight: 22, fontWeight: "600", color: c.ink },
  price: { fontSize: 24, lineHeight: 30, fontWeight: "700", letterSpacing: -0.48, color: c.ink },
  pair: { flexDirection: "row", gap: 8, marginTop: 8 },
  list: { gap: 8 },
  // 상품과 끝나지 않은 주문이 함께 쓰는 한 줄 카드. 첫 상품만 로즈 테두리다.
  item: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12, paddingVertical: 10 },
  lead: { borderColor: c.brand },
  amountText: { fontSize: 19, lineHeight: 25, fontWeight: "700", letterSpacing: -0.19, color: c.ink, fontVariant: ["tabular-nums"] }, unit: { fontSize: 14, fontWeight: "600" },
  // main의 기본 높이 48을 줄 안에서는 44로 맞춘다.
  buy: { minWidth: 108, minHeight: 44, paddingHorizontal: 16 },
}));
