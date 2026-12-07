/*
 * 개정 전 문서(보존본): 2026-12 전면 개정(OVERHAUL_EFFECTIVE_DATE) 전까지 적용되는 내용이다.
 * 문장을 고치지 않는다. /policy/{slug}/previous 에서 보여 준다(previous/index.ts).
 */
import {
  APP_NAME,
  DONATION_STAR_RATE,
  DONATION_STAR_RATE_HIGH,
  EXCLUSIVE_LOCK_DAYS,
  FAN_REWARD_MONTHS,
  FAN_REWARD_RATE,
  FOUNDING_NAME,
  PAYOUT_DAYS,
  PAYOUT_MIN_STARS,
  POINT_NAME,
  STAR_EXCHANGE_POINT_DAYS,
  STAR_NAME,
  STAR_WON,
  WITHDRAWAL_GRACE_DAYS,
} from "@/lib/config";
import { CREATOR_GRADES, EXCLUSIVE_BONUS_RATE, EXCLUSIVE_NEW_BONUS_RATE, EXCLUSIVE_NEW_DAYS, FOUNDING_BONUS_RATE } from "@/lib/creator-rates";
import { starsToWon } from "@/lib/payouts";
import type { Policy } from "../types";

const pct = (rate: number) => `${Math.round(rate * 1000) / 10}%`;
const pp = (rate: number) => `${Math.round(rate * 1000) / 10}%p`;

/**
 * 제작자 운영 정책 (정책안 v2.8 3절). 제작자에게 한 약속은 공개 약속이라 계약서와 같은 문장으로 둔다.
 * 수치는 코드 상수(lib/config.ts·lib/creator-rates.ts)에서 가져와 화면·정산과 어긋나지 않게 한다.
 */
export const creator: Policy = {
  slug: "creator",
  title: "제작자 운영 정책",
  summary: `캐릭터를 만든 제작자가 받는 수익(${STAR_NAME})의 배분율·정산·후원과 회사가 제작자에게 하는 약속이에요.`,
  numbering: "number",
  // 2026-11-05 등급 배분율·팔로워 기준·아른 온리 가산·현금 정산 환산(0.8원), 2026-11-06 베타 제작자 최소 정산액 면제 삭제·현금 정산 1원 환원으로 이 정책만 시행일을 옮긴다(외부 제작자 적립 전)
  // 2026-11-18 호칭만 '크리에이터'·'작가' → '제작자'로 바꿨다(내용 변경 없음)라 시행일은 그대로 둔다.
  // 2026-12-06 클로즈베타 모집(11-06)에서 약속한 '배분율 +3%p를 서비스 운영하는 동안 계속 적용'을 문장으로 옮겼다(제작자에게 불리한 변경이 없어 그때는 시행일을 그대로 뒀다).
  // 2026-12-14 회사의 약속에 심사 기준 변경 30일 전 공지, 출력량·크라운 사전 공지를 더하며 시행일을 옮긴다(제작자에게 유리한 변경이라 7일 전 공지).
  effectiveDate: "2026-12-14",
  intro: `${APP_NAME}의 캐릭터는 제작자가 만들어요. 이 정책은 제작자 수익의 계산 방법과 정산, 그리고 회사가 제작자에게 지키는 약속을 정해요. 여기 적은 약속은 제작자 계약서에도 같은 문장으로 들어가요.`,
  sections: [
    {
      title: "대화 수익 배분",
      blocks: [
        `다른 이용자가 내 캐릭터와 대화하며 쓴 충전 ${POINT_NAME}에 아래 배분율을 곱해 ${STAR_NAME}으로 적립해요. 매일 오전 9시(한국 시간)에 전날 대화분을 정산해요. 적립한 ${STAR_NAME}은 ${POINT_NAME}으로 1:1 교환하거나, 1${STAR_NAME}당 ${STAR_WON}원으로 현금 정산할 수 있어요(3절). 예를 들어 다른 이용자가 내 캐릭터와 충전 ${POINT_NAME} 10,000개를 쓰면 루키 배분율 ${pct(CREATOR_GRADES[1].rate)}로 ${(10_000 * CREATOR_GRADES[1].rate).toLocaleString()}${STAR_NAME}이 쌓이고, 이는 ${(10_000 * CREATOR_GRADES[1].rate).toLocaleString()}${POINT_NAME} 또는 현금 ${starsToWon(10_000 * CREATOR_GRADES[1].rate).toLocaleString()}원이에요.`,
        {
          head: [
            "등급",
            "일반 작품",
            `일반 + ${FOUNDING_NAME}(+${pp(FOUNDING_BONUS_RATE)})`,
            `아른 온리(+${pp(EXCLUSIVE_BONUS_RATE)})`,
            `아른 온리 + ${FOUNDING_NAME}`,
          ],
          rows: CREATOR_GRADES.filter((g) => g.id !== "none").map((g) => [
            g.label,
            pct(g.rate),
            pct(g.rate + FOUNDING_BONUS_RATE),
            pct(g.rate + EXCLUSIVE_BONUS_RATE),
            pct(g.rate + EXCLUSIVE_BONUS_RATE + FOUNDING_BONUS_RATE),
          ]),
        },
        [
          `아른 온리(${APP_NAME}에서만 공개하는 단독 공개) 작품은 ${pp(EXCLUSIVE_BONUS_RATE)}를 더하고, 공개 후 ${EXCLUSIVE_NEW_DAYS}일 동안은 ${pp(EXCLUSIVE_NEW_BONUS_RATE)}를 더 더해요. 아른 온리는 켠 뒤 ${EXCLUSIVE_LOCK_DAYS}일 동안 해제할 수 없어요. 다른 플랫폼에 공지하라고 요구하지 않아요.`,
          `${FOUNDING_NAME}는 일반 작품과 아른 온리 작품 모두 ${pp(FOUNDING_BONUS_RATE)}를 더해요. 클로즈베타 제작자는 활동 여부와 관계없이 계속 더하고, 출시 뒤 선착순 제작자는 활동 중인 동안 더해요(5절).`,
          `내가 만든 캐릭터와 나눈 대화, 여러 계정을 이용한 대화는 배분하지 않고, 대화에 쓴 보너스·개발용 ${POINT_NAME}도 배분 기준에서 빼요. AI 이미지에 쓴 ${POINT_NAME}도 배분 대상이 아니에요.`,
          "등급은 공개 캐릭터 수·유료 대화 수·팔로워 수로 정하고, 오른 등급은 내려가지 않아요. 오리지널 등급은 운영팀이 지정해요.",
        ],
      ],
    },
    {
      title: "후원과 팬 유입 보상",
      blocks: [
        [
          `후원은 후원액의 ${pct(DONATION_STAR_RATE)}(베스트 등급 이상 ${pct(DONATION_STAR_RATE_HIGH)})를 바로 ${STAR_NAME}으로 적립해요. 후원은 충전 ${POINT_NAME}으로만 할 수 있어요.`,
          `내 초대 링크로 가입한 이용자가 결제하면, 첫 결제부터 ${FAN_REWARD_MONTHS}개월 동안 그 이용자 결제액의 ${pct(FAN_REWARD_RATE)}를 ${STAR_NAME}으로 적립해요(제작자 등급이 있을 때, 결제한 이용자만).`,
          `첫 공개 지원금·성과 지원금과 신작 런칭 부스트(홈 노출)는 회사가 기간과 조건을 정해 공지사항으로 알려요. 지원금은 ${STAR_NAME}으로 지급하고, 환불된 대화는 실적에서 빼요.`,
        ],
      ],
    },
    {
      title: "정산",
      blocks: [
        [
          `${PAYOUT_MIN_STARS.toLocaleString()}${STAR_NAME}(${starsToWon(PAYOUT_MIN_STARS).toLocaleString()}원)부터 현금 정산을 신청할 수 있어요.`,
          `현금 정산은 1${STAR_NAME}당 ${STAR_WON}원으로 계산해요. 출금 수수료는 없어요.`,
          `${POINT_NAME}으로 바꾸면 1${STAR_NAME}당 1${POINT_NAME}이에요. 교환한 ${POINT_NAME}은 보너스 ${POINT_NAME}이라 ${STAR_EXCHANGE_POINT_DAYS}일 안에 써야 하고, 후원과 제작자 수익 배분 기준에는 쓰이지 않아요.`,
          `매월 ${PAYOUT_DAYS.map((d) => `${d}일`).join("·")}(월 2회)에 그 전날까지 신청한 몫을 지급해요. 지급일이 휴일이면 다음 영업일에 지급해요.`,
          "사업소득으로 3.3%(소득세 3%, 지방소득세 0.3%)를 원천징수하고 지급해요. 소득세가 1,000원 미만이면 떼지 않아요.",
          `정산마다 기준이 된 충전 ${POINT_NAME}, 정산에서 뺀 몫, 적용한 배분율, 원천징수액을 명세로 보여 드려요(수익 관리 화면). 정산 한도는 없어요.`,
          "부정한 이용(자기 캐릭터 반복 이용, 다계정 대화·후원 등)으로 적립된 몫은 회수하고 정산을 거절할 수 있어요.",
        ],
      ],
    },
    {
      title: "회사의 약속",
      blocks: [
        [
          "캐릭터 등록 심사 기준(캐릭터 제작 정책)을 바꿀 때는 시행 30일 전에 공지사항으로 알려요.",
          `대화 한 번의 출력량(답변 길이)과 대화·AI 이미지에 드는 ${POINT_NAME}은 공지사항으로 미리 알리지 않고 바꾸지 않아요.`,
          "제작자에게 불리한 변경은 시행 60일 전에 알려요. 배분율을 낮출 때는 알린 뒤 6개월 동안 지금 배분율을 그대로 적용해요.",
          `데이터 이동권: 내 캐릭터의 설정·프롬프트·시작 상황·로어북을 언제든 파일로 내려받을 수 있어요(캐릭터 관리 화면). 제재로 이용이 정지된 뒤에도 30일 동안 요청하면 내 캐릭터 데이터를 보내 드려요. 탈퇴를 신청한 뒤에도 ${WITHDRAWAL_GRACE_DAYS}일 탈퇴 대기 동안 다시 로그인하면 대기 화면에서 내려받을 수 있어요.`,
          `탈퇴 대기 중에는 캐릭터가 비공개로 바뀌어 새 수익이 생기지 않고, 계정이 삭제되면 남은 ${STAR_NAME}도 사라져요. 정산은 탈퇴를 신청하기 전에 해 주세요. 계정이 삭제되면 캐릭터 설정도 지우고, 다른 이용자의 대화방에는 지난 대화와 캐릭터 이름만 남겨요.`,
          "캐릭터의 저작권은 제작자에게 있어요. 회사는 서비스 안에서 노출·홍보하는 범위에서만 써요.",
          "AI 학습 미사용: 회사는 제작자의 캐릭터 설정·프롬프트·시작 상황·로어북·이미지와 그 캐릭터로 나눈 대화를 AI 모델 학습에 쓰지 않고, 학습용으로 다른 회사에 제공하거나 팔지 않아요. 대화와 이미지를 만들 때는 거기에 필요한 내용만 AI 모델 제공사에 보내요(개인정보처리방침 '개인정보의 국외 이전').",
          "ICONS IP 사업화 트랙으로 굿즈를 만들 때도 저작권은 제작자가 갖고, 회사와 제휴사는 기간을 정한 상품화 이용권만 받아요. 조건과 로열티는 별도 계약으로 정해요.",
        ],
      ],
    },
    {
      title: FOUNDING_NAME,
      blocks: [
        [
          "클로즈베타 참여 제작자와, 정식 출시 뒤 정한 기간 안에 캐릭터를 처음 공개한 제작자 중 선착순으로 정해요.",
          `혜택: 일반·아른 온리 작품 모두 배분율 +${pp(FOUNDING_BONUS_RATE)}, ${FOUNDING_NAME} 배지, 신규 모델·기능 선체험, 제작자 자문단 우선 초청. 서비스 운영 기간 동안 유지해요.`,
          "클로즈베타 제작자는 아래 유지 조건이 없어요. 작품 업데이트나 신작 공개를 쉬어도 서비스 운영 기간 동안 기존 작품과 이후 공개하는 모든 작품에 혜택을 계속 받아요.",
          "출시 뒤 선착순 제작자의 유지 조건: 매월 1일, 최근 90일 안에 공개 캐릭터를 수정 등록하거나 신작을 공개한 기록이 1번 이상 있어야 해요. 같은 날 여러 번 저장하면 1번으로 보고, 글자 몇 개만 바꾸는 반복 저장은 인정하지 않을 수 있어요.",
          "출시 뒤 선착순 제작자가 3개월 연속 조건을 채우지 못하면 '휴식 중'으로 혜택이 멈추고, 다시 채운 다음 달 1일에 자동으로 돌아와요. 횟수 제한은 없고, 못 채운 첫째·둘째 달에 알림을 드려요.",
          "미성년자 성적 콘텐츠·도용·어뷰징·다계정 적립 같은 중대 위반으로 제재를 받을 때만 영구 박탈해요.",
        ],
      ],
    },
    {
      title: "클로즈베타 개발용 지원",
      blocks: [
        [
          `클로즈베타 제작자에게는 개발용 ${POINT_NAME}을 드려요. 모든 대화 모델과 AI 이미지에 쓸 수 있어요.`,
          `개발용 ${POINT_NAME}은 다른 사람에게 줄 수 없고, 후원이나 ${STAR_NAME} 교환·정산에 쓸 수 없어요. 내 캐릭터와 나눈 대화는 수익·등급 계산에서 빠져요.`,
          "클로즈베타에서 만든 캐릭터와 설정은 정식 서비스로 그대로 옮겨요.",
        ],
      ],
    },
  ],
};
