"use client";

import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { autoImageCost } from "@/lib/chat/pricing";
import { AUTO_IMAGE_DISCOUNT, BUBBLE_COLORS, POINT_NAME } from "@/lib/config";
import { characterOutputDefaults } from "@/lib/model-output";
import { templateShowsImages } from "@/lib/system-template";
import { cn } from "@/lib/utils";
import { DeviceSettingsFields, Segmented, SettingFold, SettingRow, SwitchRow } from "../settings-fields";
import type { ChatCharacter, ChatModelInfo, RoomState } from "../types";

/** 채팅방 설정: 방 단위(서버 저장) + 기기 단위(이 기기의 모든 대화) */
export function SettingsPanel({
  open,
  onOpenChange,
  room,
  patchRoom,
  character,
  model,
  sceneImageCost,
  explicitScene,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  room: RoomState;
  patchRoom: (patch: Partial<RoomState>) => void;
  character: ChatCharacter;
  /** 지금 고른 모델 (모르면 undefined) */
  model: ChatModelInfo | undefined;
  sceneImageCost: number | null;
  /** 성인 장면 모드 (본문 장면 이미지를 켤 수 있다) */
  explicitScene: boolean;
}) {
  const storyMode = room.storyMode;
  // 프롬프트 확장(custom_plus) 캐릭터는 캐릭터 이미지(감정 이미지·본문 이미지)를 대화에 쓰지 않는다.
  const showImages = templateShowsImages(character.systemTemplate);
  const recommended = model ? characterOutputDefaults(character.chatSettings, model.id) : undefined;
  const autoCost = sceneImageCost === null ? null : autoImageCost(sceneImageCost);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>채팅방 설정</SheetTitle>
          <SheetDescription className="sr-only">대화 모드, 답변 길이, 글자 크기와 그림을 정해요.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-5 px-4 pb-8">
          <SettingRow
            label="대화 모드"
            hint={storyMode ? "소설처럼 지문 중심으로 길게 서술하고, 말풍선 대신 본문으로 보여 줘요." : "말풍선으로 주고받는 대화형이에요."}
          >
            <Segmented
              label="대화 모드"
              value={storyMode ? "story" : "chat"}
              options={[
                { value: "chat", label: "채팅 모드" },
                { value: "story", label: "소설 모드" },
              ]}
              onChange={(v) => patchRoom({ storyMode: v === "story" })}
            />
          </SettingRow>
          <DeviceSettingsFields part="main" model={model} recommended={recommended} />
          {character.statusWindow && (
            <SettingRow label="상태창 위치" hint="첫 장면에 직접 쓴 표는 한 번만 보여요. 고정 상태창은 답변에 따라 값이 바뀌어요.">
              <Segmented label="상태창 위치" value={room.statusTop ? "top" : "below"}
                options={[{ value: "below", label: "마지막 답변 아래" }, { value: "top", label: "상단 고정" }]}
                onChange={v => patchRoom({ statusTop: v === "top" })} />
            </SettingRow>
          )}
          <SettingRow label="내 말풍선 색">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="말풍선 색">
              {BUBBLE_COLORS.map((b, i) => (
                <button
                  key={b.value}
                  type="button"
                  role="radio"
                  aria-checked={room.bubble === b.value}
                  onClick={() => patchRoom({ bubble: b.value })}
                  className={cn(
                    "min-h-11 rounded-full px-3.5 text-sub ring-1 transition",
                    // 기본 색은 대화방과 같은 채운 말풍선이다.
                    i ? b.className : "bg-primary text-primary-foreground ring-transparent",
                    room.bubble === b.value ? "outline-2 outline-offset-2 outline-primary" : "opacity-80 hover:opacity-100",
                  )}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </SettingRow>
          <div className="flex flex-col border-b">
            <SettingFold title="그림">
              <SwitchRow
                id="images-enabled"
                label="채팅 이미지"
                hint={
                  !showImages
                    ? "장면 이미지를 대화에 보여 줘요. 이 캐릭터는 캐릭터 이미지(감정 이미지)를 대화에 쓰지 않아요."
                    : character.nonCommercial
                      ? "감정 이미지를 대화에 보여 줘요. 2차 창작 캐릭터라 장면 이미지는 만들 수 없어요."
                      : "감정 이미지와 장면 이미지를 대화에 보여 줘요."
                }
                checked={room.imagesEnabled}
                onCheckedChange={(v) => patchRoom({ imagesEnabled: v, ...(v ? {} : { autoImage: false, inlineImages: false }) })}
              />
              {showImages && (
                <SwitchRow
                  id="multi-image"
                  label="멀티 이미지"
                  disabled={!room.imagesEnabled}
                  hint="답변 본문에 캐릭터 이미지가 여러 장 있으면 모두 보여 줘요. 끄면 답변마다 첫 이미지만 보여요."
                  checked={room.multiImage && room.imagesEnabled}
                  onCheckedChange={(v) => patchRoom({ multiImage: v })}
                />
              )}
              {sceneImageCost !== null && explicitScene && (
                <SwitchRow
                  id="inline-images"
                  label="본문 장면 이미지"
                  disabled={!room.imagesEnabled}
                  hint={
                    <>
                      답변마다 캐릭터가 가장 강렬한 순간을 골라 본문 사이에 장면 이미지를 그려요. 확인 없이 장당{" "}
                      {sceneImageCost.toLocaleString()}
                      {POINT_NAME}이 충전한 {POINT_NAME}에서 차감돼요.
                    </>
                  }
                  checked={room.inlineImages && room.imagesEnabled}
                  onCheckedChange={(v) => patchRoom({ inlineImages: v })}
                />
              )}
              {sceneImageCost !== null && (
                <SwitchRow
                  id="auto-image"
                  label="장면 이미지 자동 생성"
                  disabled={!room.imagesEnabled}
                  hint={
                    <>
                      켠 뒤부터 새 답변마다 장면 이미지를 1장씩 만들어요. 장당 {autoCost?.toLocaleString()}
                      {POINT_NAME}({Math.round(AUTO_IMAGE_DISCOUNT * 100)}% 할인, 정가 {sceneImageCost.toLocaleString()}
                      {POINT_NAME})이 충전한 {POINT_NAME}에서 차감돼요. 다시 만들기·지난 답변은 정가예요.
                    </>
                  }
                  checked={room.autoImage && room.imagesEnabled}
                  onCheckedChange={(v) => patchRoom({ autoImage: v })}
                />
              )}
            </SettingFold>
            <SettingFold title="답변과 기억">
              <SwitchRow
                id="impersonation"
                label="유저 사칭 모드"
                hint="AI가 내 행동과 대사도 함께 써요. 채팅 모드에서 이용자 역으로 표시된 대사는 AI가 쓴 말이에요."
                checked={room.impersonation}
                onCheckedChange={(v) => patchRoom({ impersonation: v })}
              />
              <DeviceSettingsFields part="more" model={model} recommended={recommended} />
              {character.lorebookCount > 0 && (
                <SettingRow
                  label="로어북 최대 적용 개수"
                  hint={
                    <>
                      대화에 키워드가 나온 설정을 최대 몇 개까지 함께 보낼지 정해요. 몇 개를 골라도 값은 같아요. (제작자 상한{" "}
                      {character.lorebookMax}개)
                      {room.lorebookAdjusted && <span className="mt-1 block text-foreground">제작자 설정이 바뀌어 {room.lorebookLimit}개로 조정했어요.</span>}
                    </>
                  }
                >
                  <div className="flex items-center gap-3">
                    <Button
                      size="icon-lg"
                      variant="secondary"
                      aria-label="줄이기"
                      disabled={room.lorebookLimit <= 1}
                      onClick={() => patchRoom({ lorebookLimit: room.lorebookLimit - 1, lorebookAdjusted: false })}
                    >
                      <Minus />
                    </Button>
                    <span className="w-16 text-center text-sm font-semibold tabular-nums">{room.lorebookLimit}개</span>
                    <Button
                      size="icon-lg"
                      variant="secondary"
                      aria-label="늘리기"
                      disabled={room.lorebookLimit >= character.lorebookMax}
                      onClick={() => patchRoom({ lorebookLimit: room.lorebookLimit + 1, lorebookAdjusted: false })}
                    >
                      <Plus />
                    </Button>
                  </div>
                </SettingRow>
              )}
            </SettingFold>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">답변 길이, 글자 크기, 언어, 생각, 기억 범위, 자동 스크롤은 이 기기의 모든 대화에 적용돼요. 나머지는 이 대화방에만 적용돼요.</p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
