import { headers } from "next/headers";
import { refresh } from "next/cache";
import { SettingsCard, SettingsItem } from "@/components/settings/settings-shell";
import { Button } from "@/components/ui/button";
import { db } from "@/db";
import { getConsents, setConsent } from "@/lib/mobile/auth/consent";
import { trialAvailable } from "@/lib/mobile/auth/trial";
import { liveAiAvailable } from "@/lib/mobile/web-ai";
import { liveConsent } from "@/lib/mobile/ai-policy";
import { getCurrentUser } from "@/lib/session";

const topics = { chat_memory: "대화와 기억", image: "이미지", voice: "음성" };

async function trialAccount() {
  if (liveConsent()) {
    const host = (await headers()).get("host");
    if ((host !== "areun.ai" && host !== "drip-chat.vercel.app") || !(await liveAiAvailable())) return null;
    return getCurrentUser();
  }
  if ((await headers()).get("host") !== "localhost:3817" || !(await trialAvailable())) return null;
  return getCurrentUser();
}

export async function AITrial() {
  const owner = await trialAccount();
  if (!owner) return null;
  const items = await getConsents(db, owner.id);
  return (
    <SettingsCard
      title="AI 전송 동의"
      description={
        liveConsent()
          ? "웹과 앱에 함께 적용돼요. 기능별로 허용하거나 철회할 수 있고 기존 기록은 계속 읽을 수 있어요."
          : "같은 시험 계정의 웹과 앱에 함께 적용돼요. 외부 업체로 전송하지 않아요."
      }
    >
      {items.map((item) => {
        const { topic, manifestHash, rev, action } = item;
        if (topic === "ad" || topic === "night") return null;
        const userId = owner.id;
        async function choose(data: FormData) {
          "use server";
          if ((await trialAccount())?.id !== userId) return;
          const choice = data.get("choice");
          if (choice !== "allow" && choice !== "refuse" && choice !== "revoke") return;
          await setConsent(db, userId, topic, { manifestHash, rev, action: choice }, "web");
          refresh();
        }
        return (
          <SettingsItem
            key={topic}
            label={<strong>{topics[topic]}</strong>}
            hint={action === "allow" ? "허용 중" : action === null ? "미선택" : "허용하지 않음"}
          >
            <p className="text-sm">
              {item.recipients.join(" · ")} · {item.purposes.join(" · ")}
            </p>
            <p className="text-xs text-muted-foreground">{item.fields.join(" · ")}</p>
            <form action={choose} className="flex gap-2">
              {action !== "allow" && (
                <Button name="choice" value="allow">
                  허용
                </Button>
              )}
              {action === null && (
                <Button variant="outline" name="choice" value="refuse">
                  거절
                </Button>
              )}
              {action === "allow" && (
                <Button variant="outline" name="choice" value="revoke">
                  허용 철회
                </Button>
              )}
            </form>
          </SettingsItem>
        );
      })}
    </SettingsCard>
  );
}
