"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { CalendarClock, Hourglass, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { runCreatorSettlement, runExpirePointLots, saveAppSettings } from "@/lib/actions/admin-ops";
import {
  BONUS_TOTAL_CAP, CHARGE_PRODUCTS, CHECKIN_REWARD, FIRST_CHARGE_GIFT_DAYS, FIRST_CHARGE_GIFT_PRODUCTS, FOUNDING_NAME, POINT_NAME, STAR_NAME,
} from "@/lib/config";
import { FORTUNE_FROM, FORTUNE_UNTIL } from "@/lib/fortune/shared";
import { ATTENDANCE_STAMPS, FREE_REPLIES_MAX, parseAttendanceBonuses, parseRouletteSlots, parseStepUpRates, rouletteSummary } from "@/lib/rewards-config";

const FIRST_GIFT_PRICES = CHARGE_PRODUCTS.filter((p) => FIRST_CHARGE_GIFT_PRODUCTS.includes(p.id)).map((p) => `${p.price.toLocaleString("ko-KR")}원`).join("·");

export type AppSettingsValues = {
  ttsModel: string;
  ttsVoiceFemale: string;
  ttsVoiceMale: string;
  chatImageModel: string;
  chatImageEditModel: string;
  chatImageEditFallback: string;
  chatImageEditCost: number;
  chatAdultImageModel: string;
  signupBonusEnabled: boolean;
  rouletteEnabled: boolean;
  rouletteSlots: string;
  checkinAttendanceEnabled: boolean;
  checkinAttendanceBonuses: string;
  checkinAttendanceFrom: string;
  chatAttendanceEnabled: boolean;
  attendanceFreeModel: string;
  attendanceFreeReplies: number;
  chargeStepUpEnabled: boolean;
  chargeStepUpRates: string;
  firstChargeGiftEnabled: boolean;
  firstChargeGiftFrom: string;
  foundingEnrollUntil: string;
  foundingCap: number;
  firstPublishGrantFrom: string;
  firstPublishGrantUntil: string;
  paybackWeekStart: string;
  paybackWeekEnd: string;
  welcomeBackEnabled: boolean;
  returnMailEnabled: boolean;
  anniversaryEnabled: boolean;
  fortuneEnabled: boolean;
  imageDailyLimit: number;
  usdKrw: number;
  dripRevenueRatio: number;
};

const DEFAULT_IMAGE_MODEL = "__default";
const ADULT_IMAGE_OFF = "__off";
const FREE_MODEL_OFF = "__off";

type ModelOption = { id: string; name: string };

export function SettingsForm({ initial, imageModels, chatModels }: { initial: AppSettingsValues; imageModels: ModelOption[]; chatModels: ModelOption[] }) {
  const [values, setValues] = useState({
    ...initial,
    imageDailyLimit: String(initial.imageDailyLimit),
    chatImageEditCost: String(initial.chatImageEditCost),
    usdKrw: String(initial.usdKrw),
    dripRevenueRatio: String(initial.dripRevenueRatio),
    foundingCap: String(initial.foundingCap),
    attendanceFreeReplies: String(initial.attendanceFreeReplies),
  });
  const [pending, startTransition] = useTransition();
  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) => setValues((v) => ({ ...v, [key]: value }));

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!/^\d+$/.test(values.imageDailyLimit.trim())) return void toast.error("하루 이미지 한도는 0 이상의 정수로 입력하세요");
    if (!/^\d+$/.test(values.chatImageEditCost.trim())) return void toast.error("참조 편집 장면 이미지 가격은 0 이상의 정수로 입력하세요");
    const usdKrw = Number(values.usdKrw);
    const dripRevenueRatio = Number(values.dripRevenueRatio);
    if (!values.usdKrw.trim() || !(usdKrw > 0)) return void toast.error("환율은 0보다 큰 숫자로 입력하세요");
    if (!values.dripRevenueRatio.trim() || !(dripRevenueRatio >= 0 && dripRevenueRatio <= 1)) {
      return void toast.error("1크라운 실수령은 0~1 사이 숫자로 입력하세요");
    }
    if (!/^\d+$/.test(values.foundingCap.trim())) return void toast.error(`${FOUNDING_NAME} 정원은 0 이상의 정수로 입력하세요`);
    if (!/^\d+$/.test(values.attendanceFreeReplies.trim())) return void toast.error("무료 답변 횟수는 0 이상의 정수로 입력하세요");
    if (!roulette.ok) return void toast.error(roulette.error);
    if (!attendance.ok) return void toast.error(attendance.error);
    if (!stepUp.ok) return void toast.error(stepUp.error);
    startTransition(async () => {
      const result = await saveAppSettings({
        ...values,
        imageDailyLimit: Number(values.imageDailyLimit),
        chatImageEditCost: Number(values.chatImageEditCost),
        usdKrw,
        dripRevenueRatio,
        foundingCap: Number(values.foundingCap),
        attendanceFreeReplies: Number(values.attendanceFreeReplies),
      });
      if (!result.ok) return void toast.error(result.error);
      toast.success("설정을 저장했어요");
    });
  }

  const roulette = parseRouletteSlots(values.rouletteSlots);
  const attendance = parseAttendanceBonuses(values.checkinAttendanceBonuses);
  const stepUp = parseStepUpRates(values.chargeStepUpRates);
  const rouletteInfo = roulette.ok ? rouletteSummary(roulette.value) : null;

  const unknownModel = values.chatImageModel && !imageModels.some((m) => m.id === values.chatImageModel);
  const unknownFreeModel = values.attendanceFreeModel && !chatModels.some((m) => m.id === values.attendanceFreeModel);
  const unknownAdultModel = values.chatAdultImageModel && !imageModels.some((m) => m.id === values.chatAdultImageModel);

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <Group title="음성 듣기 (TTS)" description="캐릭터가 보이스를 따로 정하지 않았을 때 쓰는 기본값이에요.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field id="tts-model" label="TTS 모델">
            <Input id="tts-model" value={values.ttsModel} onChange={(e) => set("ttsModel", e.target.value)} maxLength={100} className="font-mono text-xs" />
          </Field>
          <Field id="tts-female" label="여성 캐릭터 기본 보이스">
            <Input id="tts-female" value={values.ttsVoiceFemale} onChange={(e) => set("ttsVoiceFemale", e.target.value)} maxLength={60} />
          </Field>
          <Field id="tts-male" label="남성 캐릭터 기본 보이스">
            <Input id="tts-male" value={values.ttsVoiceMale} onChange={(e) => set("ttsVoiceMale", e.target.value)} maxLength={60} />
          </Field>
        </div>
      </Group>

      <Group title="이미지" description="대화 중 장면 이미지에 쓸 모델과 사용자당 하루 생성 한도예요. 캐릭터 그림을 참조로 그릴 때는 참조 편집 가격을, 아니면 장면 이미지 모델 가격을 차감해요.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="chat-image-model" label="대화 장면 이미지 모델">
            <Select value={values.chatImageModel || DEFAULT_IMAGE_MODEL} onValueChange={(v) => set("chatImageModel", v === DEFAULT_IMAGE_MODEL ? "" : v)}>
              <SelectTrigger id="chat-image-model" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value={DEFAULT_IMAGE_MODEL}>기본 이미지 모델 사용</SelectItem>
                {imageModels.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
                {unknownModel && <SelectItem value={values.chatImageModel}>{values.chatImageModel} (목록에 없음)</SelectItem>}
              </SelectContent>
            </Select>
          </Field>
          <Field id="image-limit" label="하루 이미지 생성 한도 (장)">
            <Input
              id="image-limit"
              type="number"
              inputMode="numeric"
              min={0}
              value={values.imageDailyLimit}
              onChange={(e) => set("imageDailyLimit", e.target.value)}
            />
          </Field>
          <Field id="chat-image-edit" label="참조 편집 모델 (캐릭터 그림 유지)">
            <Input
              id="chat-image-edit"
              value={values.chatImageEditModel}
              onChange={(e) => set("chatImageEditModel", e.target.value)}
              maxLength={100}
              placeholder="비우면 참조 없이 그려요"
              className="font-mono text-xs"
            />
          </Field>
          <Field id="chat-image-edit-fallback" label="검열될 때 쓸 대체 편집 모델">
            <Input
              id="chat-image-edit-fallback"
              value={values.chatImageEditFallback}
              onChange={(e) => set("chatImageEditFallback", e.target.value)}
              maxLength={100}
              placeholder="비우면 대체 없이 실패 처리"
              className="font-mono text-xs"
            />
          </Field>
          <Field id="chat-image-edit-cost" label={`참조 편집 장면 이미지 가격 (${POINT_NAME}/장)`}>
            <Input
              id="chat-image-edit-cost"
              type="number"
              inputMode="numeric"
              min={0}
              value={values.chatImageEditCost}
              onChange={(e) => set("chatImageEditCost", e.target.value)}
            />
          </Field>
          <Field id="chat-adult-image-model" label="성인 대화 장면 이미지 모델 (노골적 묘사)">
            <Select
              value={values.chatAdultImageModel || ADULT_IMAGE_OFF}
              onValueChange={(v) => set("chatAdultImageModel", v === ADULT_IMAGE_OFF ? "" : v)}
            >
              <SelectTrigger id="chat-adult-image-model" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value={ADULT_IMAGE_OFF}>끄기 (일반 장면 이미지 규칙)</SelectItem>
                {imageModels.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
                {unknownAdultModel && (
                  <SelectItem value={values.chatAdultImageModel}>{values.chatAdultImageModel} (목록에 없음)</SelectItem>
                )}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              성인 콘텐츠 수위가 노골적일 때 성인 인증 사용자의 성인 캐릭터 대화에서만 써요. 사용자가 채팅방 설정에서 &apos;본문 장면 이미지&apos;를 켜면(새 방은
              꺼짐) 대화 모델이 고른 순간에 이미지를 본문 사이에 자동으로 그려요. &apos;태그 프롬프트&apos; 모델은 문장 대신 Danbooru
              태그로 프롬프트를 써요.
            </p>
          </Field>
        </div>
      </Group>

      <Group title="AI 원가" description={`AI 원가 화면에서 원가를 원으로 바꾸고 차감한 ${POINT_NAME}을 매출로 환산할 때 써요.`}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="usd-krw" label="환율 (원/USD)">
            <Input
              id="usd-krw"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={values.usdKrw}
              onChange={(e) => set("usdKrw", e.target.value)}
            />
          </Field>
          <Field id="drip-revenue" label={`1${POINT_NAME} 실수령 (원)`}>
            <Input
              id="drip-revenue"
              type="number"
              inputMode="decimal"
              min={0}
              max={1}
              step="any"
              value={values.dripRevenueRatio}
              onChange={(e) => set("dripRevenueRatio", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">보너스 {POINT_NAME}·결제 수수료를 뺀 평균 매출이에요. 1{POINT_NAME} 정가는 1원이에요.</p>
          </Field>
        </div>
      </Group>

      <Group title={FOUNDING_NAME}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="founding-until" label="선착순 모집 마감일 (KST)">
            <Input id="founding-until" type="date" value={values.foundingEnrollUntil} onChange={(e) => set("foundingEnrollUntil", e.target.value)} />
            <p className="text-xs text-muted-foreground">
              이날까지 캐릭터를 처음 전체 공개한 제작자를 {FOUNDING_NAME}로 받아요. 비우면 자동으로 받지 않아요(정책안: 정식 출시 후 90일).
            </p>
          </Field>
          <Field id="founding-cap" label={`${FOUNDING_NAME} 정원 (명)`}>
            <Input
              id="founding-cap"
              type="number"
              inputMode="numeric"
              min={0}
              value={values.foundingCap}
              onChange={(e) => set("foundingCap", e.target.value)}
            />
            <p className="text-xs text-muted-foreground">1기·박탈을 포함한 {FOUNDING_NAME} 수가 정원이 되면 더 받지 않아요.</p>
          </Field>
          <Field id="grant-from" label="첫 공개 지원금 대상 공개일 (시작)">
            <Input id="grant-from" type="date" value={values.firstPublishGrantFrom} onChange={(e) => set("firstPublishGrantFrom", e.target.value)} />
          </Field>
          <Field id="grant-until" label="첫 공개 지원금 대상 공개일 (끝)">
            <Input id="grant-until" type="date" value={values.firstPublishGrantUntil} onChange={(e) => set("firstPublishGrantUntil", e.target.value)} />
            <p className="text-xs text-muted-foreground">
              이 기간에 처음 전체 공개한 작품이 14일 안에 유료 대화 300회·고유 이용자 10명을 넘으면 아른 온리 5만·일반 2만 {STAR_NAME}을 줘요(1인
              3작품, 분기 상한 2,000만). 둘 중 하나라도 비우면 주지 않아요.
            </p>
          </Field>
        </div>
      </Group>

      <Group title="아른 클럽 이벤트">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="payback-week-start" label="페이백 위크 시작 (KST)">
            <Input id="payback-week-start" type="date" value={values.paybackWeekStart} onChange={(e) => set("paybackWeekStart", e.target.value)} />
          </Field>
          <Field id="payback-week-end" label="페이백 위크 끝 (KST)">
            <Input id="payback-week-end" type="date" value={values.paybackWeekEnd} onChange={(e) => set("paybackWeekEnd", e.target.value)} />
            <p className="text-xs text-muted-foreground">
              이 기간 결제분은 자작 이상 페이백이 2배예요(다음 달 1일 지급, 결제 1건 보너스 합산 {Math.round(BONUS_TOTAL_CAP * 100)}% 이하). 비우면 없어요.
            </p>
          </Field>
        </div>
        <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5 text-sm">
          <span className="flex flex-col">
            웰컴백
            <span className="text-xs text-muted-foreground">
              14일 넘게 쉬다 돌아오면 3일 동안 출석 보상 2배, 마케팅 수신 동의자에게는 복귀 알림 메일을 한 번 보내요.
            </span>
          </span>
          <Switch checked={values.welcomeBackEnabled} onCheckedChange={(v) => set("welcomeBackEnabled", v)} aria-label="웰컴백" />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5 text-sm">
          <span className="flex flex-col">
            재방문 메일 실험
            <span className="text-xs text-muted-foreground">
              동의한 회원에게 저녁 8시에 보내요. 가입 다음 날 안 온 회원은 절반만 보내 비교해요.
            </span>
          </span>
          <Switch checked={values.returnMailEnabled} onCheckedChange={(v) => set("returnMailEnabled", v)} aria-label="재방문 메일 실험" />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5 text-sm">
          <span className="flex flex-col">
            기념일 카드
            <span className="text-xs text-muted-foreground">가입 1주년, 캐릭터와 대화한 지 100일·365일에 알림을 보내요.</span>
          </span>
          <Switch checked={values.anniversaryEnabled} onCheckedChange={(v) => set("anniversaryEnabled", v)} aria-label="기념일 카드" />
        </label>
      </Group>

      <Group title="아른 새해 운세">
        <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5 text-sm">
          <span className="flex flex-col">
            새해 운세 열기
            <span className="text-xs text-muted-foreground">
              켜도 {FORTUNE_FROM}부터 {FORTUNE_UNTIL}까지만 열려요. 꺼 두면 관리자만 /fortune에서 미리 볼 수 있어요. 켜기 전에 개인정보처리방침 공지와 시행을 확인해 주세요.
            </span>
          </span>
          <Switch checked={values.fortuneEnabled} onCheckedChange={(v) => set("fortuneEnabled", v)} aria-label="새해 운세 열기" />
        </label>
      </Group>

      <Group title="가입">
        <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5 text-sm">
          <span className="flex flex-col">
            가입 보너스 지급
            <span className="text-xs text-muted-foreground">끄면 새로 가입한 사용자에게 가입 축하 {POINT_NAME}을 주지 않아요.</span>
          </span>
          <Switch checked={values.signupBonusEnabled} onCheckedChange={(v) => set("signupBonusEnabled", v)} />
        </label>
      </Group>

      <Group
        title="리워드"
        description={`출석 기본 보상은 하루 ${CHECKIN_REWARD.toLocaleString()}${POINT_NAME}이에요. 나머지는 켰을 때만 지급하고, 끄면 상점 리워드 탭에서도 숨겨요.`}
      >
        <div className="flex flex-col gap-3">
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5 text-sm">
            <span className="flex flex-col">
              오늘의 룰렛
              <span className="text-xs text-muted-foreground">하루 한 번 아래 칸 중 하나를 뽑아 보너스 {POINT_NAME}을 줘요.</span>
            </span>
            <Switch checked={values.rouletteEnabled} onCheckedChange={(v) => set("rouletteEnabled", v)} aria-label="룰렛 운영" />
          </label>
          <Field id="roulette-slots" label="룰렛 칸 (금액:확률)">
            <Input
              id="roulette-slots"
              value={values.rouletteSlots}
              onChange={(e) => set("rouletteSlots", e.target.value)}
              maxLength={500}
              aria-invalid={!roulette.ok}
              className="font-mono text-xs"
            />
            <p className={roulette.ok ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>
              {roulette.ok && rouletteInfo
                ? `칸 ${roulette.value.length}개 · 한 번 평균 약 ${Math.round(rouletteInfo.expected).toLocaleString()}${POINT_NAME} · 최대 ${rouletteInfo.max.toLocaleString()}${POINT_NAME}. 확률은 칸끼리의 비율이에요.`
                : roulette.ok
                  ? ""
                  : roulette.error}
            </p>
          </Field>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5 text-sm">
            <span className="flex flex-col">
              누적 출석 보너스
              <span className="text-xs text-muted-foreground">시작일부터 출석한 날마다 도장을 하나씩 찍고, 정한 칸에서 기본 보상에 더해 줘요. 하루 빠져도 이어지고 {ATTENDANCE_STAMPS}칸을 채우면 새 판을 시작해요.</span>
            </span>
            <Switch
              checked={values.checkinAttendanceEnabled}
              onCheckedChange={(v) => set("checkinAttendanceEnabled", v)}
              aria-label="누적 출석 보너스 지급"
            />
          </label>
          <Field id="attendance-bonuses" label="누적 출석 보너스 (도장 번호:보너스)">
            <Input
              id="attendance-bonuses"
              value={values.checkinAttendanceBonuses}
              onChange={(e) => set("checkinAttendanceBonuses", e.target.value)}
              maxLength={200}
              aria-invalid={!attendance.ok}
              className="font-mono text-xs"
            />
            <p className={attendance.ok ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>
              {attendance.ok
                ? attendance.value.map((b) => `${b.day}번째 +${b.bonus.toLocaleString()}`).join(" · ") +
                  ` (한 판 ${ATTENDANCE_STAMPS}일에 최대 ${attendance.value.reduce((sum, b) => sum + b.bonus, 0).toLocaleString()}${POINT_NAME})`
                : attendance.error}
            </p>
          </Field>
          <Field id="attendance-from" label="누적 출석 시작일 (한국 시간, 켤 때 꼭 필요)">
            <Input id="attendance-from" type="date" value={values.checkinAttendanceFrom} onChange={(e) => set("checkinAttendanceFrom", e.target.value)} />
            <p className="text-xs text-muted-foreground">이 날부터 출석한 날만 세요. 날짜를 바꾸면 모든 이용자의 도장 수가 그 날 기준으로 다시 계산돼요.</p>
          </Field>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5 text-sm">
            <span className="flex flex-col">
              대화하면 출석
              <span className="text-xs text-muted-foreground">그날 첫 대화를 보내면 출석으로 인정해요. 버튼 출석과 합쳐 하루 한 번이고, 이메일을 인증하지 않은 계정은 빼요.</span>
            </span>
            <Switch checked={values.chatAttendanceEnabled} onCheckedChange={(v) => set("chatAttendanceEnabled", v)} aria-label="대화하면 출석으로 인정" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="attendance-free-model" label="출석한 날 무료 답변 모델">
              <Select value={values.attendanceFreeModel || FREE_MODEL_OFF} onValueChange={(v) => set("attendanceFreeModel", v === FREE_MODEL_OFF ? "" : v)}>
                <SelectTrigger id="attendance-free-model" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value={FREE_MODEL_OFF}>운영하지 않음</SelectItem>
                  {chatModels.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}
                    </SelectItem>
                  ))}
                  {unknownFreeModel && <SelectItem value={values.attendanceFreeModel}>{values.attendanceFreeModel} (숨겼거나 목록에 없음)</SelectItem>}
                </SelectContent>
              </Select>
            </Field>
            <Field id="attendance-free-replies" label={`하루 무료 답변 (회, 최대 ${FREE_REPLIES_MAX})`}>
              <Input
                id="attendance-free-replies"
                inputMode="numeric"
                value={values.attendanceFreeReplies}
                onChange={(e) => set("attendanceFreeReplies", e.target.value)}
              />
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">
            무료 답변은 {POINT_NAME}이 아니라 횟수예요. 이 모델의 값만 없애고 긴 답변·생각 같은 추가 값은 그대로 받아요. 그날 자정에 사라지고 제작자 정산에는 들어가지 않아요.
          </p>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5 text-sm">
            <span className="flex flex-col">
              충전 스텝업
              <span className="text-xs text-muted-foreground">
                이달 n번째 충전부터 결제 금액의 %를 보너스로 더 줘요. 상품 보너스와 합쳐 결제 금액의 {Math.round(BONUS_TOTAL_CAP * 100)}%를 넘지 않아요.
              </span>
            </span>
            <Switch checked={values.chargeStepUpEnabled} onCheckedChange={(v) => set("chargeStepUpEnabled", v)} aria-label="충전 스텝업 지급" />
          </label>
          <Field id="step-up-rates" label="충전 스텝업 (몇 번째 충전:보너스 %)">
            <Input
              id="step-up-rates"
              value={values.chargeStepUpRates}
              onChange={(e) => set("chargeStepUpRates", e.target.value)}
              maxLength={200}
              aria-invalid={!stepUp.ok}
              className="font-mono text-xs"
            />
            <p className={stepUp.ok ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>
              {stepUp.ok ? stepUp.value.map((r) => `${r.nth}번째부터 +${r.rate}%`).join(" · ") : stepUp.error}
            </p>
          </Field>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5 text-sm">
            <span className="flex flex-col">
              첫 충전 혜택
              <span className="text-xs text-muted-foreground">
                직접 충전한 적이 없는 계정이 {FIRST_GIFT_PRICES} 상품을 충전하면 한 번, 충전한 만큼 보너스를 더 줘요({FIRST_CHARGE_GIFT_DAYS}일 동안 사용). 상품
                보너스와 스텝업은 붙지 않아요. 받아 둔 2배 쿠폰이 있으면 쿠폰만 보여요.
              </span>
            </span>
            <Switch checked={values.firstChargeGiftEnabled} onCheckedChange={(v) => set("firstChargeGiftEnabled", v)} aria-label="첫 충전 혜택 지급" />
          </label>
          <Field id="first-charge-from" label="첫 충전 혜택 시작일 (한국 시간, 비우면 켜자마자)">
            <Input id="first-charge-from" type="date" value={values.firstChargeGiftFrom} onChange={(e) => set("firstChargeGiftFrom", e.target.value)} />
          </Field>
        </div>
      </Group>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="h-9 rounded-xl px-4">
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          설정 저장
        </Button>
      </div>
    </form>
  );
}

/** cron과 같은 작업을 지금 실행 */
export function ManualJobs({ yesterday }: { yesterday: string }) {
  const [day, setDay] = useState(yesterday);
  const [settling, startSettle] = useTransition();
  const [expiring, startExpire] = useTransition();

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-3 rounded-xl border border-border/70 p-4">
        <div className="flex flex-col gap-0.5">
          <p className="text-sm font-semibold">제작자 수익 정산</p>
          <p className="text-xs text-muted-foreground">
            그날 다른 사용자가 쓴 유료 {POINT_NAME}으로 {STAR_NAME}을 적립해요. 이미 정산한 캐릭터는 건너뛰어요.
          </p>
        </div>
        <div className="flex gap-2">
          <Input type="date" value={day} max={yesterday} onChange={(e) => setDay(e.target.value)} className="h-9 rounded-xl" aria-label="정산 날짜" />
          <Button
            type="button"
            disabled={settling || !day}
            className="h-9 rounded-xl px-3.5"
            onClick={() =>
              startSettle(async () => {
                const result = await runCreatorSettlement(day);
                if (!result.ok) return void toast.error(result.error);
                toast.success(`${day} 정산 완료`, { description: `대상 캐릭터 ${result.data.characters}개 · 적립 ${result.data.settled}개` });
              })
            }
          >
            {settling ? <Loader2 className="animate-spin" /> : <CalendarClock />}
            정산 실행
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-3 rounded-xl border border-border/70 p-4">
        <div className="flex flex-col gap-0.5">
          <p className="text-sm font-semibold">{POINT_NAME} 만료 처리</p>
          <p className="text-xs text-muted-foreground">
            유효기간이 지난 보너스 {POINT_NAME}은 잔액에서 빼고, 충전 {POINT_NAME}은 잔액에서 빼 만료분(환불 대상)으로 옮긴 뒤 내역을 남겨요.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={expiring}
          className="h-9 w-fit rounded-xl px-3.5"
          onClick={() =>
            startExpire(async () => {
              const result = await runExpirePointLots();
              if (!result.ok) return void toast.error(result.error);
              toast.success(result.data.users ? `${result.data.users}명의 만료 ${POINT_NAME}을 정리했어요` : `만료할 ${POINT_NAME}이 없어요`);
            })
          }
        >
          {expiring ? <Loader2 className="animate-spin" /> : <Hourglass />}
          지금 만료 처리
        </Button>
      </div>
    </div>
  );
}

function Group({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
