import { PayoutLogin } from "./Account";
import * as SecureStore from "expo-secure-store";
import { getRandomBytes, randomUUID } from "expo-crypto";
import { walletPurchases, simulated, billingLabel } from "./billing";
import { uuid7 } from "./policy";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { z } from "zod";

type Props = { call: (path: string, body?: unknown, method?: string, key?: string) => Promise<unknown> };
const count = z.int().nonnegative();
const product = z.object({
  sku: z.string(),
  version: z.int().positive(),
  paid: count,
  bonus: count,
  durationSeconds: count,
  won: z.int().positive(),
  currency: z.literal("KRW"),
});
const catalog = z.object({ mock: z.literal(simulated), items: z.array(product) });
const reference = z.object({ orderId: z.string().min(1) });
const totals = z.object({
  mock: z.literal(simulated),
  paid: count,
  bonus: count,
  dev: count,
  canOrder: z.boolean(),
  memoryUntil: z.string().nullable(),
  history: z.array(
    reference.extend({
      paid: count,
      won: count,
      refunded: count,
      store: z.string(),
      createdAt: z.string(),
      status: z.string(),
    }),
  ),
  unfinished: z.array(reference.extend({ sku: z.string(), won: count, state: z.string().nullable() })),
});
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
    setWallet(totals.parse(balance));
    try {
      const products = catalog.parse(await call("/products")).items;
      const native = simulated ? [] : await bridge.products();
      if (!active.current || purchases.current !== bridge) return;
      const available = simulated
        ? products
        : products.flatMap((item) => {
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
            quote: { currency: item.currency, won: item.won },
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
        {["충전", "내역", "후원", "수익"].map((item) => (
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
        {wallet && <Text style={s.note}>후원 가능 {number(wallet.paid)} 크라운</Text>}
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
      {(section === "후원" || section === "수익") && wallet && (
        <Creator key={section} call={call} section={section} reload={load} paid={wallet.paid} />
      )}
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
          {wallet && !wallet.canOrder && <Text style={s.note}>연령 확인과 구매 자격을 확인해 주세요.</Text>}
          {choice ? (
            <View style={s.card}>
              <Text style={s.name}>
                {label(choice.product)} · {choice.product.display ?? number(choice.product.won) + "원"}
              </Text>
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
                        : item.bonus
                          ? `보너스 ${number(item.bonus)}개 · 유효기간 없음`
                          : "유효기간 없음"}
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

const works = z.object({ items: z.array(z.object({ workId: z.uuid(), version: count, title: z.string() })) });
const earnings = z.object({
  stars: z.int(),
  canApply: z.boolean(),
  mock: z.literal(simulated),
  history: z.array(z.object({ id: z.uuid(), stars: count, net: count, state: z.string(), at: z.string() })),
  monthly: z.array(z.object({ month: z.string(), kind: z.string(), amount: z.int() })),
});
const confirmation = z.object({
  confirmRef: z.string(),
  reason: z.string(),
  title: z.string().optional(),
  amount: count,
  balance: count,
  total: count.optional(),
  net: count.optional(),
  message: z.string().optional(),
});
const kinds: Record<string, string> = {
  donation: "후원",
  chat: "대화",
  fan: "팬 유입",
  admin: "운영 지급",
  payout: "정산",
  exchange: "교환",
  refund: "복구",
};

function Creator({
  call,
  section,
  reload,
  paid,
}: Props & { section: string; reload: () => Promise<void>; paid: number }) {
  const gift = section === "후원";
  const [info, setInfo] = useState<z.infer<typeof earnings>>();
  const [choices, setChoices] = useState<z.infer<typeof works>["items"]>([]);
  const [work, setWork] = useState<z.infer<typeof works>["items"][number]>();
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState<z.infer<typeof confirmation> & { key: string }>();
  const active = useRef(false);
  const started = useRef(false);
  const load = useCallback(async () => {
    if (gift) {
      const items = works.parse(await call("/works")).items;
      if (active.current) setChoices(items);
    } else {
      const next = earnings.parse(await call("/earnings"));
      if (active.current) setInfo(next);
    }
  }, [gift, call]);
  useEffect(() => {
    active.current = true;
    load().catch(() => {
      if (active.current) setNotice("정보를 불러오지 못했어요.");
    });
    return () => {
      active.current = false;
    };
  }, [load]);
  const amount = Number(draft);
  const valid =
    Number.isSafeInteger(amount) &&
    (gift
      ? !!work && amount >= 1000 && amount <= 1_000_000 && amount <= paid
      : !!info?.canApply && amount >= 10_000 && amount <= info.stars);
  const submit = async () => {
    if (started.current || !valid) return;
    started.current = true;
    setBusy(true);
    setNotice("");
    const body = gift
      ? { type: "donation", workId: work?.workId, version: work?.version, amount, message: message.trim() }
      : { type: "payout", stars: amount };
    try {
      if (!ticket) {
        const result = confirmation.parse(await call("/confirmations", body));
        if (result.amount !== amount || (gift && result.title !== work?.title)) throw Error("stale");
        if (active.current) setTicket({ ...result, key: uuid7(getRandomBytes(16)) });
        return;
      }
      const reauth = gift
        ? undefined
        : z
            .object({ reauth: z.string() })
            .parse(await call("/auth/reauth", { purpose: "payout", password, reason: ticket.reason })).reauth;
      if (!active.current) return;
      await call(
        gift ? "/donations" : "/payouts",
        { ...body, confirmRef: ticket.confirmRef, reauth },
        "POST",
        ticket.key,
      );
      if (!active.current) return;
      setTicket(undefined);
      setDraft("");
      setMessage("");
      setNotice(gift ? "후원을 보냈어요." : "정산을 신청했어요.");
      await Promise.all([reload(), load()]);
    } catch (error) {
      if (!active.current) return;
      const code = error instanceof Error ? error.message : "";
      if (code === "expired_ticket" || code === "restricted") setTicket(undefined);
      setNotice(
        code === "expired_ticket"
          ? "확인 시간이 지났어요. 금액을 다시 확인해 주세요."
          : code === "restricted"
            ? "계정 자격과 금액을 확인해 주세요."
            : "처리 결과를 확인해 주세요. 같은 요청을 다시 시도할 수 있어요.",
      );
    } finally {
      started.current = false;
      if (active.current) {
        setBusy(false);
        setPassword("");
      }
    }
  };
  return (
    <>
      <Text style={s.name}>{gift ? "제작자에게 후원" : "제작자 수익 · 정산"}</Text>
      {info && <Text style={s.name}>{number(info.stars)} 플로린</Text>}
      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={s.note}>
          {notice}
        </Text>
      )}
      {ticket ? (
        <View style={s.card}>
          <Text style={s.name}>
            {gift ? ticket.title + " · " + number(ticket.amount) + " 크라운" : number(ticket.amount) + " 플로린 신청"}
          </Text>
          <Text style={s.note}>처리 후 잔액 {number(ticket.balance - ticket.amount)}</Text>
          {gift ? (
            <Text style={s.note}>공개 댓글 · {ticket.message || "이 캐릭터를 응원해요!"}</Text>
          ) : (
            <>
              <Text style={s.note}>
                예상 공제 {number(ticket.total ?? 0)}원 · 예상 지급 {number(ticket.net ?? 0)}원
              </Text>
              <PayoutLogin call={call} ticket={ticket} disabled={busy} />
              <TextInput
                accessibilityLabel="이메일 계정 비밀번호"
                secureTextEntry
                placeholder="비밀번호로 다시 확인"
                style={s.field}
                value={password}
                onChangeText={setPassword}
                editable={!busy}
              />
            </>
          )}
          <Text style={s.note}>60초 안에 확인해 주세요.</Text>
          <Pressable
            style={s.button}
            accessibilityRole="button"
            disabled={busy || (!gift && !password)}
            onPress={submit}
          >
            <Text style={s.confirm}>{gift ? "후원 확인" : "정산 신청"}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={s.refresh}
            disabled={busy}
            onPress={() => {
              setPassword("");
              setTicket(undefined);
            }}
          >
            <Text style={s.link}>취소</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {gift &&
            choices.map((item) => (
              <Pressable
                key={item.workId}
                style={s.item}
                disabled={busy}
                accessibilityRole="button"
                accessibilityState={{ selected: item.workId === work?.workId }}
                onPress={() => setWork(item)}
              >
                <Text style={item.workId === work?.workId ? s.link : s.note}>{item.title}</Text>
              </Pressable>
            ))}
          {gift && <Text style={s.note}>공개 작품을 선택해 주세요. 본인 작품은 후원할 수 없어요.</Text>}
          {gift || info?.canApply ? (
            <>
              <TextInput
                accessibilityLabel={gift ? "후원 크라운" : "정산 플로린"}
                keyboardType="number-pad"
                style={s.field}
                editable={!busy}
                value={draft}
                onChangeText={(value) => setDraft(value.replace(/\D/g, "").slice(0, 9))}
                placeholder={gift ? "유료 1,000 크라운부터" : "10,000 플로린부터"}
              />
              {gift && (
                <TextInput
                  style={s.field}
                  placeholder="공개 응원 댓글 (선택)"
                  maxLength={100}
                  editable={!busy}
                  value={message}
                  onChangeText={setMessage}
                />
              )}
              <Pressable
                accessibilityRole="button"
                style={[s.button, (!valid || busy) && { opacity: 0.5 }]}
                disabled={!valid || busy}
                onPress={submit}
              >
                <Text style={s.confirm}>금액 확인</Text>
              </Pressable>
            </>
          ) : (
            info && <Text style={s.note}>현재 정산은 본인확인과 연령 확인을 마친 성인 제작자만 신청할 수 있어요.</Text>
          )}
        </>
      )}
      {info?.history.map((item) => (
        <View style={s.item} key={item.id}>
          <Text style={s.note}>
            {new Date(item.at).toLocaleDateString("ko-KR")} · {number(item.stars)} 플로린
          </Text>
          <Text style={s.link}>
            {item.state === "requested" ? "신청 중" : item.state === "paid" ? "처리 완료" : "반려"}
          </Text>
        </View>
      ))}
      {info?.monthly.map((item) => (
        <View style={s.item} key={item.month + item.kind}>
          <Text style={s.note}>
            {item.month} · {kinds[item.kind] ?? "기타"}
          </Text>
          <Text style={s.name}>{number(item.amount)} 플로린</Text>
        </View>
      ))}
    </>
  );
}

const s = StyleSheet.create({
  field: {
    borderWidth: 1,
    borderColor: "#d3cedb",
    borderRadius: 12,
    padding: 12,
    color: "#272331",
    backgroundColor: "#ffffff",
  },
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
