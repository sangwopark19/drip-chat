import { Fragment } from "react";
import { Linking, Platform, Text } from "react-native";
import { sheet } from "./ui";

const items = [
  ["이용약관", "https://areun.ai/policy/terms"],
  ["개인정보 처리", "https://areun.ai/policy/privacy"],
  // iOS는 외부 AI로 보내기 전에 앱 안에서 알리고 허락받아야 한다(Apple 심사 지침 5.1.2(i)). Android는 이 동의를 받지 않는다.
  ...(Platform.OS === "ios" ? [["AI 정보 전송", "https://areun.ai/policy/privacy#mobile"]] : []),
];

/** 약관 전문은 앱에 펼치지 않고 작은 링크로만 둔다. 누르면 Safari 같은 기본 브라우저에서 웹 약관이 열린다. */
export function Terms({ lead = "", tail = "" }: { lead?: string; tail?: string }) {
  const s = useS();
  return (
    <Text lineBreakStrategyIOS="hangul-word" style={s.terms}>
      {lead}
      {items.map(([label, url], i) => (
        <Fragment key={url}>
          {i > 0 && (tail ? ", " : " · ")}
          <Text accessibilityRole="link" style={s.link} onPress={() => void Linking.openURL(url).catch(() => {})}>{label}</Text>
        </Fragment>
      ))}
      {tail}
    </Text>
  );
}

const useS = sheet((c) => ({
  terms: { fontSize: 12, lineHeight: 20, color: c.sub },
  link: { textDecorationLine: "underline" },
}));
