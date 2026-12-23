import { APP_NAME } from "@/lib/config";
import { withJosa } from "@/lib/josa";
import { companyValue } from "../company";
import { FORTUNE_EFFECTIVE_DATE, type Policy } from "./types";

export const marketing: Policy = {
  slug: "marketing",
  title: "마케팅 정보 수신 동의",
  summary: "이벤트·혜택 정보를 받기 위한 선택 동의 내용이에요. 동의하지 않아도 서비스를 이용할 수 있어요.",
  numbering: "number",
  // 새해 운세 개정(FORTUNE_EFFECTIVE_DATE): 저장한 사주 정보로 하는 추천과 생일 혜택을 이용 목적과 항목에 더했다. 개정 전(2026-11-03 시행본)은 previous/marketing.ts
  // 그 전에 동의한 회원은 이 내용을 보지 못했다. 사주 정보로 혜택을 보내는 기능을 만들 때 다시 동의를 받는다.
  effectiveDate: FORTUNE_EFFECTIVE_DATE,
  intro: `${withJosa(companyValue("name"), "는")} ${APP_NAME}의 이벤트와 혜택 소식을 보내기 위해 아래와 같이 개인정보를 이용해요. 이 동의는 선택 사항이에요.`,
  sections: [
    {
      title: "이용 목적",
      blocks: [
        [
          "이벤트, 프로모션, 할인 혜택 안내",
          "새 기능과 추천 캐릭터 소식 안내",
          "이용 기록을 바탕으로 한 맞춤 혜택 제공",
          "사주 정보를 바탕으로 한 캐릭터 추천과 생일 혜택 안내",
          "오래 방문하지 않은 회원에게 복귀 혜택(웰컴백) 안내",
        ],
      ],
    },
    {
      title: "이용 항목",
      blocks: ["이메일 주소, 닉네임, 서비스 이용 기록(맞춤 혜택에 한함), 사주 정보 중 띠, 일간, 오행, 생일 월일(새해 운세 결과를 저장한 경우), 수신 동의 여부와 동의·철회 일시"],
    },
    {
      title: "전송 방법",
      blocks: [
        "서비스 내 알림과 이메일로 보내요. 앱 푸시나 문자 메시지를 도입하면 전송 방법을 다시 안내해요.",
        "광고성 정보에는 제목 앞에 '(광고)'를 표시하고, 수신 거부 방법을 함께 안내해요.",
      ],
    },
    {
      title: "야간 전송",
      blocks: [
        "오후 9시부터 다음 날 오전 8시 사이에는 '야간 혜택 알림 수신'에 따로 동의한 경우에만 광고성 정보를 보내요. 야간 수신은 마케팅 정보 수신에 동의해야 선택할 수 있어요.",
      ],
    },
    {
      title: "보유 및 이용 기간",
      blocks: ["동의를 철회하거나 회원 탈퇴할 때까지 이용해요. 회사는 2년마다 수신 동의 여부를 다시 확인해요."],
    },
    {
      title: "동의 거부와 철회",
      blocks: [
        "동의하지 않아도 서비스는 그대로 이용할 수 있어요. 다만 이벤트·혜택 소식을 받지 못할 수 있어요.",
        "설정 > 알림 설정에서 언제든 동의하거나 철회할 수 있으며, 처리 결과(처리 일자와 내용)를 알림으로 알려 드려요.",
      ],
    },
  ],
};
