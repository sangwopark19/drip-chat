import { useEffect } from "react";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { z } from "zod";
import { call, production } from "./client";

export async function registerPush(ask: boolean) {
  if (!production) return call("/devices/current", { enabled: true }, "PUT");
  if (Platform.OS === "android")
    await Notifications.setNotificationChannelAsync("updates", { name: "아른 소식", importance: Notifications.AndroidImportance.DEFAULT });
  let permission = await Notifications.getPermissionsAsync();
  if (ask && !permission.granted && permission.canAskAgain) permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) {
    await call("/devices/current", { enabled: false }, "PUT");
    if (ask) throw Error("restricted");
    return;
  }
  const { data } = await Notifications.getDevicePushTokenAsync();
  return call("/devices/current", { enabled: true, token: data }, "PUT");
}

const notification = z.object({ deliveryId: z.uuid(), kind: z.enum(["reply", "ad"]) });
export function usePush(active: boolean, subscribed: boolean, open: (id?: string) => void) {
  useEffect(() => {
    if (!active || !production) return;
    let current = true;
    if (subscribed) void registerPush(false).catch(() => undefined);
    const token = Notifications.addPushTokenListener((event) => {
      if (current && subscribed) void call("/devices/current", { enabled: true, token: event.data }, "PUT").catch(() => undefined);
    });
    const handle = async (response: Notifications.NotificationResponse) => {
      const msg = notification.safeParse(response.notification.request.content.data);
      if (!current || !msg.success) return;
      Notifications.clearLastNotificationResponse();
      if (msg.data.kind === "ad") return open();
      const data = await call("/resolve", { deliveryId: msg.data.deliveryId });
      if (current) open(z.object({ screen: z.literal("room"), roomId: z.uuid() }).parse(data).roomId);
    };
    const receive = (r: Notifications.NotificationResponse) => void handle(r).catch(() => undefined);
    const sub = Notifications.addNotificationResponseReceivedListener(receive);
    const last = Notifications.getLastNotificationResponse();
    if (last) receive(last);
    return () => { current = false; token.remove(); sub.remove(); };
  }, [active, subscribed, open]);
}
