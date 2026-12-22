"use server";

import { checkIn, redeemCoupon } from "@/lib/actions/rewards";
import { fail, ok } from "@/lib/actions/result";
import { checkoutRoom, roomBalance, roomOffer, storeRoomQuote, type RoomOutput } from "@/lib/chat/room-wallet";
import { getCurrentUser } from "@/lib/session";
import { GIFT_CODE } from "@/components/events/gift-offer";

const denied = "이 방을 이용할 수 없어요. 로그인과 대화방을 확인해 주세요.";

export async function getStoreRoomQuote(roomId: string, modelId: string, output?: RoomOutput) {
  const current = await getCurrentUser();
  return current ? storeRoomQuote(current, roomId, modelId, output) : null;
}

export async function refreshRoomBalance(roomId: string) {
  const current = await getCurrentUser();
  const room = current && await checkoutRoom(current, roomId);
  if (!room) return fail(denied);
  return ok(await roomBalance(current.id, room.characterId, room.nonCommercial));
}

export async function getRoomOffer(roomId: string) {
  const current = await getCurrentUser();
  const room = current && await checkoutRoom(current, roomId);
  if (!room) return fail(denied);
  return ok((await roomOffer(current, room)).info);
}

/** 다른 탭에서 계정을 바꾼 경우 잘못된 계정에 보상을 등록하지 않는다. */
export async function registerRoomGift(roomId: string) {
  const offer = await getRoomOffer(roomId);
  if (!offer.ok) return offer;
  if (!offer.data.eligible) return fail("이미 등록했거나 지금은 등록할 수 없는 쿠폰이에요.");
  return redeemCoupon(GIFT_CODE);
}

export async function checkInRoom(roomId: string) {
  const current = await getCurrentUser();
  if (!current || !(await checkoutRoom(current, roomId))) return fail(denied);
  return checkIn();
}
