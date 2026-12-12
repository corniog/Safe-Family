import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { supabase } from "./supabase";

// Registra el token FCM del telefono (solo en la APK). En la web no se usa push nativo.
export async function registerPush(userId: string) {
  if (!Capacitor.isNativePlatform()) return;
  let perm = await PushNotifications.checkPermissions();
  if (perm.receive === "prompt") perm = await PushNotifications.requestPermissions();
  if (perm.receive !== "granted") return;

  // Nombres "_v2": un canal de Android queda fijo con el sonido que tenía la primera vez que se creo,
  // aunque el codigo cambie despues. Si alguna vez hay que tocar sonido/vibracion de nuevo, hay que
  // volver a cambiar el id (ej. "_v3") para que Android cree un canal nuevo en vez de reusar el viejo.
  await PushNotifications.deleteChannel({ id: "sos" }).catch(() => {});
  await PushNotifications.deleteChannel({ id: "default" }).catch(() => {});
  await PushNotifications.createChannel({
    id: "sos_v2", name: "Alertas SOS", importance: 5, visibility: 1, vibration: true, sound: "default",
  }).catch(() => {});
  await PushNotifications.createChannel({
    id: "default_v2", name: "General", importance: 4, vibration: true, sound: "default",
  }).catch(() => {});

  await PushNotifications.removeAllListeners();
  await PushNotifications.addListener("registration", async (t) => {
    await supabase.from("push_tokens").upsert(
      { token: t.value, user_id: userId, platform: "android", updated_at: new Date().toISOString() },
      { onConflict: "token" },
    );
  });
  await PushNotifications.addListener("registrationError", (e) => console.warn("push", e));
  await PushNotifications.register();
}

export async function unregisterPush() {
  if (!Capacitor.isNativePlatform()) return;
  await PushNotifications.removeAllListeners().catch(() => {});
}
