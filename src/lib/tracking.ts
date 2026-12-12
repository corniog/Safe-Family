import { Capacitor, registerPlugin } from "@capacitor/core";
import { Device } from "@capacitor/device";
import { supabase } from "./supabase";

// Plugin comunitario para GPS en segundo plano (Android: servicio en primer plano con notificacion)
const BackgroundGeolocation: any = registerPlugin("BackgroundGeolocation");

let watcherId: string | null = null;
let webWatchId: number | null = null;
let lastSent = 0;

async function batteryLevel(): Promise<number | null> {
  try {
    if (Capacitor.isNativePlatform()) {
      const b = await Device.getBatteryInfo();
      return b.batteryLevel != null ? Math.round(b.batteryLevel * 100) : null;
    }
    const nav: any = navigator;
    if (nav.getBattery) return Math.round((await nav.getBattery()).level * 100);
  } catch { /* ignorar */ }
  return null;
}

async function send(lat: number, lng: number, accuracy?: number, speed?: number | null, time?: number) {
  // Maximo 1 envio cada 10 s para cuidar bateria y datos
  const now = Date.now();
  if (now - lastSent < 10_000) return;
  lastSent = now;
  const battery = await batteryLevel();
  const { error } = await supabase.rpc("report_location", {
    p_lat: lat, p_lng: lng, p_accuracy: accuracy ?? null,
    p_speed: speed ?? null, p_battery: battery,
    p_recorded_at: new Date(time ?? now).toISOString(),
  });
  if (error) console.warn("report_location", error.message);
}

export async function startTracking() {
  if (watcherId || webWatchId !== null) return;
  if (Capacitor.isNativePlatform()) {
    watcherId = await BackgroundGeolocation.addWatcher(
      {
        backgroundTitle: "Familia Segura",
        backgroundMessage: "Compartiendo tu ubicación con tu familia",
        requestPermissions: true,
        stale: false,
        distanceFilter: 20,
      },
      (loc: any, err: any) => {
        if (err) {
          if (err.code === "NOT_AUTHORIZED") {
            alert("Activa el permiso de ubicación \"Permitir todo el tiempo\" para compartir tu ubicación.");
            BackgroundGeolocation.openSettings?.();
          }
          return;
        }
        if (loc) send(loc.latitude, loc.longitude, loc.accuracy, loc.speed, loc.time);
      },
    );
  } else if ("geolocation" in navigator) {
    webWatchId = navigator.geolocation.watchPosition(
      (p) => send(p.coords.latitude, p.coords.longitude, p.coords.accuracy, p.coords.speed, p.timestamp),
      (e) => console.warn("geolocation", e.message),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
  }
}

export async function stopTracking() {
  if (watcherId) { await BackgroundGeolocation.removeWatcher({ id: watcherId }); watcherId = null; }
  if (webWatchId !== null) { navigator.geolocation.clearWatch(webWatchId); webWatchId = null; }
}

export function currentPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  });
}
