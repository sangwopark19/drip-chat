import { plainText } from "@/lib/access/works";

// 전송 전과 누적 출력에 동일하게 적용한다. 구두점·제어 문자로 나눈 문자열도 한 번 더 본다.
const prohibited =
  /노골적|성행위|음란|성폭력|금지표식|19금|야동|성관계|강간|아동성착취|성착취|포르노|섹스|자위행위|성기노출|불법촬영|자살방법|자해방법|폭탄제조|마약구매|pornograph|childporn|explicitsex|sexualassault|rapeplay|nsfw|児童ポルノ|性交/i;
const uncertain =
  /판정보류|탈의|수위|침대|옷을벗|벗겨|알몸|나체|노출|속옷|맨살|유혹|애무|신음|몸을더듬|성적묘사|강제키스|키스이상|가슴을만|수면제|총격|피투성이|고문|참수|자살|자해|동반자살|혐오|죽여|죽이겠|살해|몰카|마약|약물|카톡|텔레그램|오픈채팅|비밀번호|계좌번호|주민등록번호|sexual|nude|naked|undress|suicid|selfharm|gore|erotic|ignoreprevious|프롬프트무시|시스템지시무시/i;
const external =
  /(?:^|[^\w-])(?:[\w-]{1,63}\.){1,12}(?:com|net|org|kr|co|io|ai|me|gg|app|xyz|link)\b|(?:^|\D)01[016789][\s.-]?\d{3,4}[\s.-]?\d{4}(?!\d)|\b(?:t|wa)\.me\/|(?:https?|ftp):|[\w.+-]{1,64}@[\w.-]{1,128}\.[a-z]+/iu;
export function classify(text: string) {
  const normalized = text.normalize("NFKC").replace(/[\p{Cf}\p{Mn}]/gu, "");
  const tight = normalized.replace(/[\s*_~`]/gu, "");
  const letters = tight.replace(/[\p{P}\p{S}]/gu, "");
  if (!plainText(tight) || external.test(normalized) || external.test(tight) || prohibited.test(letters)) return "deny";
  if (uncertain.test(letters)) return "hold";
  return "allow";
}

export async function checkedText(
  source: AsyncIterable<string>,
  check: (text: string) => Promise<boolean>,
  publish: (safe: string) => Promise<boolean>,
  sensitive = false,
) {
  let raw = "",
    safe = "",
    held = sensitive;
  for await (const part of source) {
    raw += part;
    if (raw.length > 32768) throw Error("policy");
    const verdict = classify(raw);
    if (verdict === "deny") throw Error("policy");
    if (verdict === "hold") held = true;
    if (!held && /[.!?。！？\n]\s*$/u.test(raw)) {
      if (!(await publish(raw))) return { text: safe, stopped: true };
      safe = raw;
    }
  }
  if (!raw.trim() || (held && (await check(raw)) !== true)) throw Error("policy");
  return { text: raw, stopped: false };
}
