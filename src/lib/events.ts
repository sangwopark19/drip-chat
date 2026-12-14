/*
 * 이벤트 목록(/events)과 이벤트 페이지(/events/[slug])의 내용.
 * 이벤트마다 기간, 안내 글, 버튼, 계정당 한 번 받는 혜택(reward)을 둔다. 혜택 지급은 lib/event-rewards.ts.
 * 문구는 기획 저장소의 승인된 공지 문안을 옮긴다(drip-chat-planning 30_planning/36_크리스마스_신년_캠페인/sns_문안.md).
 * 크라운·쿠폰·돈 같은 혜택은 로그인한 계정만 받는다. 안내 페이지는 누구나 본다.
 */

/** 한국 시각 날짜·시각을 Date로 ("2026-12-31T23:59:59") */
export function kst(local: string) {
  return new Date(`${local}+09:00`);
}

export const EVENT_AUDIENCES = ["모두", "제작자", "이용자"] as const;
export type EventAudience = (typeof EVENT_AUDIENCES)[number];

export type EventBlock = { heading: string; lines: readonly string[] };

export type EventAction = {
  href: string;
  label: string;
  primary?: boolean;
  /** 이 시각이 지나면 버튼을 숨긴다 */
  until?: Date;
};

export type EventReward = {
  /** 지급 묶음에 기록하는 고정 식별자. 지급 뒤 바꾸지 않는다 */
  id: string;
  /** 거래 설명 앞머리. 크라운 내역에 그대로 보인다 */
  label: string;
  amount: number;
  /** dev: 내 캐릭터 시험 대화와 AI 이미지에만 쓴다(후원·정산 불가). bonus: 보너스 크라운 */
  kind: "dev" | "bonus";
  expiresAt: Date;
  opensAt: Date;
  closesAt: Date;
  /** 받을 수 있는 계정 수. 차면 닫힌다 */
  cap: number;
  question: string;
  choices: readonly { value: string; label: string; until?: Date }[];
  /** 혜택 카드 안의 설명 줄 */
  notes: readonly string[];
  done: { message: string; action: EventAction; hint?: string };
  notify: { title: string; body: string; href: string };
};

export type SiteEvent = {
  slug: string;
  title: string;
  summary: string;
  audience: EventAudience;
  /** 지급 기능을 준비하는 동안 외부에 공개하지 않는다 */
  unpublished?: boolean;
  image: { src: string; alt: string; width: number; height: number };
  /** 목록과 페이지에 나타나는 때. 공개 전 이벤트를 미리 드러내지 않는다 */
  listedFrom: Date;
  startsAt: Date;
  endsAt: Date;
  periodLabel: string;
  /** 시각이 지나면 맨 위에 띄우는 안내. 가장 늦은 것 하나만 보인다 */
  updates?: readonly { from: Date; text: string }[];
  blocks: readonly EventBlock[];
  actions: readonly EventAction[];
  reward?: EventReward;
  /** 해시태그로 받는 공모전. 관리자 '이벤트' 화면이 응모작을 모으고 부문을 나눈다(lib/event-admin.ts) */
  contest?: EventContest;
};

/**
 * 공모전 부문. 캐릭터를 처음 전체 공개한 때(publishedAt)로 나눈다.
 * 마감은 태그와 부문 조건을 갖춰 공개 등록한 시각으로 판정한다.
 */
export type ContestDivision = {
  value: string;
  label: string;
  /** 이 때부터 (없으면 처음부터) */
  publishedFrom?: Date;
  /** 이 때까지 처음 공개한 캐릭터 */
  publishedUntil: Date;
  /** 응모 마감 (관리 화면에 보이는 기준) */
  entryUntil: Date;
  /** 아른 온리(단독 공개)를 켜야 한다 */
  exclusiveOnly?: boolean;
  minScenarios?: number;
  boostDays?: number;
};

export type EventContest = {
  tag: string;
  divisions: readonly ContestDivision[];
  limitPerDivision: number;
  featureFrom: Date;
  featureTitle: string;
};

/** 응모작 판정에 쓰는 캐릭터 값 */
export type ContestCandidate = {
  taggedAt: Date | null;
  enteredAt: Date | null;
  scenarioCount: number;
  publishedAt: Date | null;
  isExclusive: boolean;
  status: string;
  visibility: string;
  moderation: string;
  reviewStatus: string;
};

export function divisionFor(contest: EventContest, publishedAt: Date | null) {
  if (!publishedAt) return null;
  return contest.divisions.find((d) => (!d.publishedFrom || publishedAt >= d.publishedFrom) && publishedAt <= d.publishedUntil) ?? null;
}

export function classifyEntry(contest: EventContest, c: ContestCandidate) {
  const division = divisionFor(contest, c.publishedAt);
  const issues: string[] = [];
  if (!division) issues.push(!c.publishedAt ? "아직 전체 공개 전" : "기간 밖에 공개");
  if (division?.exclusiveOnly && !c.isExclusive) issues.push("아른 온리 꺼짐");
  if (c.status !== "published") issues.push(c.status === "deleted" ? "삭제됨" : "공개 중 아님");
  else if (c.visibility !== "public") issues.push(c.visibility === "link" ? "링크 공개" : "비공개");
  if (c.reviewStatus !== "approved") issues.push(c.reviewStatus === "pending" ? "심사 중" : "심사 반려");
  if (c.moderation !== "ok") issues.push(c.moderation === "hidden" ? "운영자 숨김" : "정책 위반");
  if (division && c.scenarioCount < (division.minScenarios ?? 0)) issues.push("추가 시작 상황 없음");
  if (division && ((c.enteredAt && c.enteredAt > division.entryUntil) || (c.taggedAt && c.taggedAt > division.entryUntil))) issues.push("응모 마감 후 등록");
  if (division && !issues.length && !c.enteredAt) issues.push("응모 시각 확인 필요");
  return { division, issues };
}

export const ADDON_DEADLINE = kst("2026-12-24T23:59:59.999");
export const NEW_DEADLINE = kst("2026-12-31T23:59:59.999");
const CHRISTMAS_TAG = "크리스마스공모전";

export const EVENTS: readonly SiteEvent[] = [
  {
    slug: "christmas",
    title: "크리스마스 공모전",
    summary: "크리스마스를 배경으로 한 이야기를 두 부문으로 받아요. 총상금 100만 원",
    audience: "제작자",
    image: { src: "/images/events/christmas-contest.jpg", alt: "크리스마스 공모전, 총상금 100만 원", width: 1200, height: 675 },
    listedFrom: kst("2026-12-11T00:00:00"),
    startsAt: kst("2026-12-11T00:00:00"),
    endsAt: kst("2027-01-10T23:59:59.999"),
    periodLabel: "12월 31일(목)까지 · 발표 1월 10일(일)",
    updates: [
      { from: kst("2026-12-25T00:00:00"), text: "크리스마스 이야기 더하기는 마감됐어요. 크리스마스 신작은 12월 31일까지 받아요." },
      { from: kst("2027-01-01T00:00:00"), text: "응모가 끝났어요. 1월 10일에 발표해요." },
      { from: kst("2027-01-10T00:00:00"), text: "수상작을 발표했어요. 공지사항에서 확인해 주세요." },
    ],
    blocks: [
      {
        heading: "크리스마스 신작",
        lines: [
          "크리스마스가 이야기 안에서 뜻을 갖는 새 캐릭터",
          "기간: 12월 14일(월) ~ 31일(목) 공개",
          `응모: '기타 설정 및 등록' 탭에서 아른 온리를 켜고, 해시태그 등록에 ${CHRISTMAS_TAG} 입력`,
          "상금: 대상 25만 원 1편, 최우수상 15만 원 2편, 우수상 5만 원 5편",
        ],
      },
      {
        heading: "크리스마스 이야기 더하기",
        lines: [
          "12월 13일까지 처음 전체 공개한 캐릭터에 크리스마스 시작 상황 추가",
          "기간: 12월 24일(목)까지 등록",
          `응모: '시작 상황' 탭에서 추가 설정을 만들고, '수정 및 등록' 탭의 해시태그 등록에 ${CHRISTMAS_TAG} 입력`,
          "상금: 우수상 5만 원 4편",
        ],
      },
      {
        heading: "참여만 해도",
        lines: [
          "참여 캐릭터는 12월 20일부터 1월 10일까지 홈 화면 크리스마스 기획전에 노출됩니다",
          "크리스마스 신작 부문 응모작은 홈 화면 '신작 부스트' 영역에 14일간 노출됩니다",
          // 작품 지원금 줄은 지원금 공지(기획 33 §13.1)가 나간 뒤에 더한다.
          "참여 조건을 충족한 제작자에게 올리브영 상품권 1만 원권을 지급합니다(1인 1회)",
        ],
      },
      {
        heading: "이렇게 골라요",
        lines: [
          "인물이 무엇을 원하고 무엇이 그것을 막는지 읽히는가",
          "첫 장면이 결론이 아니라 긴장에서 시작하는가",
          "대화가 끝난 뒤 다시 말하고 싶은 장면이 남는가",
          "크리스마스가 배경에 머물지 않고 이야기 안에서 뜻을 갖는가",
        ],
      },
      {
        heading: "발표: 1월 10일(일)",
        lines: [
          "수상작은 1월 첫 '아른이 고른 이야기'로 소개하고 홈 배너에 게시합니다.",
          "상금은 수상자에 한하여 별도로 계좌 정보를 확인한 후 1월 중 지급합니다.",
          "올리브영 상품권은 당첨자 발표 후 수령할 휴대폰 번호를 확인하여 모바일 상품권으로 발송합니다.",
        ],
      },
      {
        heading: "알아 두세요",
        lines: [
          "심사와 기획전 노출은 일반 수위 장면을 기준으로 합니다. 성인 수위 장면도 함께 등록할 수 있습니다.",
          "응모는 부문별로 1인당 최대 2편까지 가능합니다. 응모 순서는 참여 조건을 갖추어 전체 공개로 등록한 시각을 기준으로 합니다. 태그를 해제한 뒤 다시 등록하면 다시 등록한 시각을 응모 시각으로 봅니다.",
          "캐럴 가사와 다른 작품의 캐릭터 및 장면은 사용할 수 없습니다.",
          "공개 중인 캐릭터를 수정하여 등록하면 심사가 끝날 때까지 다른 이용자에게 노출되지 않습니다. 공모전 참여 캐릭터는 등록 후 1일 이내에 심사합니다.",
          "공모전에 참여하면 공식 SNS에서 캐릭터 이미지와 장면을 소개하는 데 동의한 것으로 간주합니다. 원하지 않는 경우 고객센터로 알려 주시기 바랍니다.",
          "응모작의 저작권은 제작자에게 귀속됩니다.",
        ],
      },
    ],
    actions: [
      { href: "/character/new", label: "크리스마스 캐릭터 만들기", primary: true, until: NEW_DEADLINE },
      { href: `/tags/${encodeURIComponent(CHRISTMAS_TAG)}`, label: "크리스마스 기획전 보기" },
    ],
    reward: {
      id: "christmas-2026-credit",
      label: "크리스마스 공모전 제작 크레딧",
      amount: 10_000,
      kind: "dev",
      expiresAt: kst("2027-01-10T23:59:59.999"),
      opensAt: kst("2026-12-11T00:00:00"),
      closesAt: NEW_DEADLINE,
      cap: 100,
      question: "어느 부문에 내실 건가요?",
      choices: [
        { value: "new", label: "크리스마스 신작" },
        { value: "addon", label: "크리스마스 이야기 더하기", until: ADDON_DEADLINE },
        { value: "both", label: "둘 다", until: ADDON_DEADLINE },
      ],
      notes: [
        "내 캐릭터와 시험 대화하거나 AI 이미지 제작 화면에서 쓸 수 있어요. 음성 듣기, 대화 장면 이미지, 후원과 정산에는 쓸 수 없어요.",
        "1월 10일까지 쓸 수 있고, 선착순 100계정에 한 번씩 드려요.",
      ],
      done: {
        message: "제작 크레딧 10,000크라운을 받았어요. 1월 10일까지 쓸 수 있어요.",
        action: { href: "/character/new", label: "크리스마스 캐릭터 만들기", primary: true },
        hint: `올리실 때 해시태그에 ${CHRISTMAS_TAG}를 꼭 넣어 주세요.`,
      },
      notify: {
        title: "제작 크레딧 10,000크라운이 들어왔어요",
        body: "1월 10일까지 내 캐릭터를 만들고 시험할 때 쓸 수 있어요.",
        href: "/events/christmas",
      },
    },
    contest: {
      tag: CHRISTMAS_TAG,
      limitPerDivision: 2,
      featureFrom: kst("2026-12-20T00:00:00"),
      featureTitle: "크리스마스 기획전",
      divisions: [
        {
          value: "new",
          label: "크리스마스 신작",
          publishedFrom: kst("2026-12-14T00:00:00"),
          publishedUntil: NEW_DEADLINE,
          entryUntil: NEW_DEADLINE,
          exclusiveOnly: true,
          boostDays: 14,
        },
        {
          value: "addon",
          label: "크리스마스 이야기 더하기",
          publishedUntil: kst("2026-12-13T23:59:59.999"),
          entryUntil: ADDON_DEADLINE,
          minScenarios: 2,
        },
      ],
    },
  },
  {
    slug: "christmas-gift",
    unpublished: true, // 충전 2배 지급과 결제 취소 처리를 함께 배포할 때 해제
    title: "아른이 준비한 크리스마스 선물",
    summary: "쿠폰 코드 AREUNXMAS를 등록하고 충전하시면, 충전하신 만큼 크라운을 한 번 더 드려요.",
    audience: "이용자",
    image: { src: "/images/events/christmas-gift.jpg", alt: "아른이 준비한 크리스마스 선물, 충전 2배 쿠폰", width: 1200, height: 675 },
    listedFrom: kst("2026-12-24T00:00:00"),
    startsAt: kst("2026-12-24T00:00:00"),
    endsAt: kst("2027-01-03T23:59:59"),
    periodLabel: "12월 24일(목) ~ 1월 3일(일)",
    blocks: [
      {
        heading: "충전 2배 쿠폰",
        lines: [
          "쿠폰 코드 AREUNXMAS를 등록하고 충전하시면, 충전하신 만큼 크라운을 한 번 더 드려요.",
          "예를 들어 1만 원을 충전하시면 2만 크라운이 들어와요.",
        ],
      },
      {
        heading: "알아 두세요",
        lines: [
          "'크라운 충전'의 '리워드' 탭, '쿠폰 등록'에서 입력한 뒤 충전해 주세요.",
          "모든 충전 상품에 쓸 수 있어요. 더 드리는 크라운은 5만까지예요.",
          "상품에 붙은 보너스 대신 2배로 드려요.",
          "이메일 인증을 마친 계정에서 한 번 쓸 수 있어요.",
          "더 드린 크라운은 30일 동안 쓸 수 있어요. 결제를 모두 취소하시면 더 드린 크라운 가운데 남은 만큼은 돌려받아요.",
        ],
      },
    ],
    actions: [
      { href: "/store?tab=rewards", label: "쿠폰 등록하러 가기", primary: true, until: kst("2027-01-03T23:59:59") },
      { href: `/tags/${encodeURIComponent(CHRISTMAS_TAG)}`, label: "크리스마스 기획전 보기" },
    ],
  },
];

export type EventPhase = "upcoming" | "open" | "ended";

export function eventPhase(event: SiteEvent, now: Date): EventPhase {
  if (now < event.startsAt) return "upcoming";
  if (now > event.endsAt) return "ended";
  return "open";
}

export function rewardPhase(reward: EventReward, now: Date): EventPhase {
  if (now < reward.opensAt) return "upcoming";
  if (now > reward.closesAt) return "ended";
  return "open";
}

/** 목록: 지금 보이는 이벤트를 진행 중, 곧 열림, 끝남 순으로. 같은 묶음 안에서는 늦게 시작한 것이 먼저 */
export function listedEvents(now: Date, events: readonly SiteEvent[] = EVENTS) {
  const order: Record<EventPhase, number> = { open: 0, upcoming: 1, ended: 2 };
  return events
    .filter((e) => !e.unpublished && now >= e.listedFrom)
    .map((e) => ({ event: e, phase: eventPhase(e, now) }))
    .sort((a, b) => order[a.phase] - order[b.phase] || b.event.startsAt.getTime() - a.event.startsAt.getTime());
}

/** 페이지: 아직 목록에 오르지 않은 이벤트는 없는 것으로 본다 */
export function findEvent(slug: string, now: Date, events: readonly SiteEvent[] = EVENTS) {
  const event = events.find((e) => e.slug === slug);
  return event && !event.unpublished && now >= event.listedFrom ? event : null;
}

export function currentUpdate(event: SiteEvent, now: Date) {
  return [...(event.updates ?? [])].filter((u) => now >= u.from).sort((a, b) => b.from.getTime() - a.from.getTime())[0]?.text ?? null;
}

export function visibleActions(event: SiteEvent, now: Date) {
  return event.actions.filter((a) => !a.until || now <= a.until);
}

export function openChoices(reward: EventReward, now: Date) {
  return reward.choices.filter((c) => !c.until || now <= c.until);
}

/** 크라운 내역에 표시할 설명. 지급 판정과 독립적이다. */
export function rewardDescription(reward: EventReward, choice: string) {
  const picked = reward.choices.find((c) => c.value === choice)?.label;
  const kind = reward.kind === "dev" ? "개발용" : "보너스";
  return `${reward.label} (${kind}${picked ? `, ${picked}` : ""})`;
}

/** 고정 ID와 선택 값을 지급 묶음에 보관한다. 표시 문구가 바뀌어도 같은 지급이다. */
export function rewardSource(reward: EventReward, choice = "") {
  return `event_reward:${reward.id}:${choice}` as const;
}

export function choiceFromSource(reward: EventReward, source: string) {
  return reward.choices.find((c) => source === rewardSource(reward, c.value))?.label ?? null;
}

export function rewardsOf(events: readonly SiteEvent[] = EVENTS) {
  return events.flatMap((e) => (e.reward ? [{ event: e, reward: e.reward }] : []));
}

/*
 * 등록 규칙. 기획 저장소 30_planning/44_이벤트_등록_규칙.md 와 같다. 숫자를 바꾸면 그 문서도 고친다.
 * 설정을 잘못 적으면 시험(lib/event-rewards.test.ts)이 배포 전에 막는다.
 */
export const EVENT_RULES = {
  /** 목록과 상세 그림: 16:9, 가로 1200 이상(권장 1600 × 900), 파일 300KB 이하 */
  imageRatio: 16 / 9,
  imageMinWidth: 1200,
  imageMaxBytes: 300_000,
  imageDir: "/images/events/",
  /** 한 이벤트에서 한 계정이 받는 크라운 */
  rewardMaxAmount: 50_000,
  /** 한 혜택에서 나가는 크라운 합계(양 × 인원 상한) */
  rewardMaxTotal: 2_000_000,
  rewardMaxCap: 10_000,
  /** 보너스 크라운은 신청 마감 뒤 이 날수 안에 끝난다 */
  bonusMaxDays: 30,
} as const;

const DAY_MS = 86_400_000;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** 한국어 문장에 쓰지 않는 줄표 */
const DASH = /[—–]/;

function texts(e: SiteEvent) {
  const r = e.reward;
  return [
    e.title, e.summary, e.periodLabel, e.image.alt,
    ...(e.updates ?? []).map((u) => u.text),
    ...e.blocks.flatMap((b) => [b.heading, ...b.lines]),
    ...e.actions.map((a) => a.label),
    ...(r ? [r.label, r.question, ...r.notes, ...r.choices.map((c) => c.label), r.done.message, r.done.action.label, r.done.hint ?? "", r.notify.title, r.notify.body] : []),
  ];
}

/** 이벤트 하나의 규칙 위반을 사람이 읽을 문장으로 돌려준다. 빈 배열이면 통과 */
export function validateEvent(e: SiteEvent, isUpload: (src: string) => boolean = () => false): string[] {
  const errors: string[] = [];
  const at = (d: Date) => d.getTime();
  const R = EVENT_RULES;
  if (e.slug === "new") errors.push("new는 새 이벤트 화면에서 사용하는 주소예요");
  if (!SLUG.test(e.slug)) errors.push(`${e.slug}: 주소는 영문 소문자, 숫자, 하이픈만 쓴다`);
  if (at(e.listedFrom) > at(e.startsAt)) errors.push(`${e.slug}: 목록에 보이는 때가 시작보다 늦다`);
  if (at(e.startsAt) >= at(e.endsAt)) errors.push(`${e.slug}: 시작이 끝보다 늦거나 같다`);
  for (const u of e.updates ?? []) {
    if (at(u.from) < at(e.startsAt) || at(u.from) > at(e.endsAt)) errors.push(`${e.slug}: 안내 '${u.text}'의 때가 이벤트 기간 밖이다`);
  }
  for (const a of e.actions) {
    if (a.until && (at(a.until) < at(e.startsAt) || at(a.until) > at(e.endsAt))) errors.push(`${e.slug}: 버튼 '${a.label}'의 끝이 이벤트 기간 밖이다`);
  }
  if (!e.image.src.startsWith(R.imageDir) && !isUpload(e.image.src)) errors.push(`${e.slug}: 그림은 관리 화면에서 올리거나 public${R.imageDir} 아래에 둔다`);
  if (e.image.width < R.imageMinWidth) errors.push(`${e.slug}: 그림 가로가 ${R.imageMinWidth}보다 작다`);
  if (Math.abs(e.image.width / e.image.height - R.imageRatio) > 0.01) errors.push(`${e.slug}: 그림 비율이 16:9가 아니다`);
  if (!e.image.alt.trim()) errors.push(`${e.slug}: 그림 설명(alt)이 비었다`);
  if (e.blocks.length === 0) errors.push(`${e.slug}: 안내 묶음이 없다`);
  for (const t of texts(e)) if (DASH.test(t)) errors.push(`${e.slug}: 문장에 줄표가 있다: ${t}`);
  const c = e.contest;
  if (c) {
    if (!c.tag.trim() || /[\s#＃]/.test(c.tag)) errors.push(`${e.slug}: 공모전 태그는 # 없이 띄어쓰기 없이 쓴다`);
    if (!Number.isInteger(c.limitPerDivision) || c.limitPerDivision < 1) errors.push(`${e.slug}: 부문별 작품 수를 확인한다`);
    if (c.featureFrom < e.startsAt || c.featureFrom > e.endsAt) errors.push(`${e.slug}: 기획전 시작이 이벤트 기간 밖이다`);
    if (new Set(c.divisions.map((d) => d.value)).size !== c.divisions.length) errors.push("공모전 부문 값이 겹쳐요");
    if (new Set(c.divisions.map((d) => d.label)).size !== c.divisions.length) errors.push("공모전 부문 이름이 겹쳐요");
    if (c.divisions.length === 0) errors.push(`${e.slug}: 공모전 부문이 없다`);
    for (const d of c.divisions) {
      if (d.publishedFrom && at(d.publishedFrom) > at(d.publishedUntil)) errors.push(`${e.slug}: 부문 '${d.label}'의 공개 기간 순서가 어긋난다`);
      if (at(d.entryUntil) > at(e.endsAt)) errors.push(`${e.slug}: 부문 '${d.label}'의 마감이 이벤트 끝보다 늦다`);
    }
    const sorted = [...c.divisions].sort((a, b) => at(a.publishedUntil) - at(b.publishedUntil));
    sorted.slice(1).forEach((d, i) => {
      if (!d.publishedFrom || at(d.publishedFrom) <= at(sorted[i].publishedUntil)) errors.push(`${e.slug}: 부문 '${d.label}'의 공개 기간이 다른 부문과 겹친다`);
    });
  }
  const r = e.reward;
  if (r) {
    if (at(r.opensAt) < at(e.startsAt) || at(r.closesAt) > at(e.endsAt)) errors.push(`${e.slug}: 혜택 신청 기간이 이벤트 기간 밖이다`);
    if (at(r.opensAt) >= at(r.closesAt)) errors.push(`${e.slug}: 혜택 신청 시작이 마감보다 늦거나 같다`);
    if (at(r.expiresAt) < at(r.closesAt)) errors.push(`${e.slug}: 크라운이 신청 마감 전에 끝난다`);
    if (r.kind === "bonus" && at(r.expiresAt) - at(r.closesAt) > R.bonusMaxDays * DAY_MS) errors.push(`${e.slug}: 보너스 크라운은 신청 마감 뒤 ${R.bonusMaxDays}일 안에 끝나야 한다`);
    if (r.kind === "dev" && at(r.expiresAt) > at(e.endsAt)) errors.push(`${e.slug}: 개발용 크라운은 이벤트가 끝날 때 함께 끝나야 한다`);
    if (r.kind !== "dev" && r.kind !== "bonus") errors.push(`${e.slug}: 혜택 크라운은 개발용이나 보너스만 준다(유료 크라운 금지)`);
    if (!Number.isInteger(r.amount) || r.amount < 1 || r.amount > R.rewardMaxAmount) errors.push(`${e.slug}: 한 계정 크라운은 1 ~ ${R.rewardMaxAmount.toLocaleString()}`);
    if (!Number.isInteger(r.cap) || r.cap < 1 || r.cap > R.rewardMaxCap) errors.push(`${e.slug}: 인원 상한은 1 ~ ${R.rewardMaxCap.toLocaleString()}`);
    if (r.amount * r.cap > R.rewardMaxTotal) errors.push(`${e.slug}: 혜택 합계(양 × 인원)가 ${R.rewardMaxTotal.toLocaleString()}를 넘는다`);
    if (r.choices.length === 0 || new Set(r.choices.map((c) => c.value)).size !== r.choices.length) errors.push(`${e.slug}: 고를 항목이 없거나 값이 겹친다`);
    if (new Set(r.choices.map((c) => c.label)).size !== r.choices.length) errors.push("고를 항목 이름이 겹쳐요");
    if (r.choices.some((c) => !/^[a-z0-9-]{1,40}$/.test(c.value))) errors.push(`${e.slug}: 고를 항목 값은 영문 소문자, 숫자, 하이픈 40자까지`);
    if (!SLUG.test(r.id)) errors.push(`${e.slug}: 혜택 id는 영문 소문자, 숫자, 하이픈만 쓴다`);
    if (r.choices.some((c) => c.until && (c.until < r.opensAt || c.until > r.closesAt))) errors.push(`${e.slug}: 선택지 마감이 신청 기간 밖이다`);
  }
  return errors;
}

/** 전체 설정: 이벤트마다 규칙, 그리고 주소, 혜택 id, 혜택 이름이 겹치지 않는지 */
export function validateEvents(events: readonly SiteEvent[] = EVENTS, isUpload?: (src: string) => boolean): string[] {
  const errors = events.flatMap((e) => validateEvent(e, isUpload));
  const dup = (values: string[], what: string) => values.filter((v, i) => values.indexOf(v) !== i).forEach((v) => errors.push(`${what} '${v}'가 겹친다`));
  dup(events.flatMap((e) => e.contest ? [e.contest.tag] : []), "응모 태그");
  dup(events.map((e) => e.slug), "이벤트 주소");
  dup(rewardsOf(events).map(({ reward }) => reward.id), "혜택 id");
  dup(rewardsOf(events).map(({ reward }) => reward.label), "혜택 이름");
  return errors;
}
