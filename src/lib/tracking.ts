import { Capacitor, CapacitorHttp, registerPlugin } from "@capacitor/core";
import { Device } from "@capacitor/device";
import { supabase, supabaseUrl, supabaseAnonKey } from "./supabase";

// Plugin comunitario para GPS en segundo plano (Android: servicio en primer plano con notificacion)
const BackgroundGeolocation: any = registerPlugin("BackgroundGeolocation");

let watcherId: string | null = null;
let webWatchId: number | null = null;
let lastSent = 0;
let sending = false;
// Si un envio falla (sin red en ese instante), se guarda aqui para reintentarlo
// en el siguiente punto, en vez de perderlo.
const pending: { lat: number; lng: number; accuracy: number | null; speed: number | null; battery: number | null; recorded_at: string }[] = [];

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

/**
 * Envia un punto al servidor. En la APK usa la red nativa de Android directamente
 * (CapacitorHttp) en vez de pasar por fetch() del navegador: dentro del WebView, Android
 * puede frenar esas peticiones cuando la app lleva un rato en segundo plano, y esta es
 * la unica llamada de toda la app que no se puede permitir perder.
 */
async function sendOne(p: { lat: number; lng: number; accuracy: number | null; speed: number | null; battery: number | null; recorded_at: string }): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return false;

  if (Capacitor.isNativePlatform()) {
    try {
      const resp = await CapacitorHttp.post({
        url: `${supabaseUrl}/rest/v1/rpc/report_location`,
        headers: {
          "Content-Type": "application/json",
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${session.access_token}`,
        },
        data: { p_lat: p.lat, p_lng: p.lng, p_accuracy: p.accuracy, p_speed: p.speed, p_battery: p.battery, p_recorded_at: p.recorded_at },
        connectTimeout: 15000,
        readTimeout: 15000,
      });
      if (resp.status >= 400) { console.warn("report_location http", resp.status, resp.data); return false; }
      return true;
    } catch (e) {
      console.warn("report_location (nativo) fallo", e);
      return false;
    }
  }

  const { error } = await supabase.rpc("report_location", {
    p_lat: p.lat, p_lng: p.lng, p_accuracy: p.accuracy, p_speed: p.speed, p_battery: p.battery, p_recorded_at: p.recorded_at,
  });
  if (error) { console.warn("report_location", error.message); return false; }
  return true;
}

async function flush() {
  if (sending) return;
  sending = true;
  try {
    while (pending.length) {
      const ok = await sendOne(pending[0]);
      if (!ok) break; // se reintenta en el proximo punto; no se descarta
      pending.shift();
    }
    // No acumular de mas si hay muchos fallos seguidos (cuida memoria, no es un historial)
    while (pending.length > 20) pending.shift();
  } finally {
    sending = false;
  }
}

async function send(lat: number, lng: number, accuracy?: number, speed?: number | null, time?: number) {
  // Maximo 1 envio cada 10 s para cuidar bateria y datos
  const now = Date.now();
  if (now - lastSent < 10_000) return;
  lastSent = now;
  const battery = await batteryLevel();
  pending.push({ lat, lng, accuracy: accuracy ?? null, speed: speed ?? null, battery, recorded_at: new Date(time ?? now).toISOString() });
  flush();
}

/**
 * Guarda el token de sesion actual en el almacenamiento nativo de Android (SharedPreferences),
 * para que el servicio de ubicacion en segundo plano pueda reportar al servidor usando codigo
 * 100% nativo (sin pasar por el WebView), incluso con la app cerrada del todo. Hay que llamarla
 * cada vez que la sesion cambia o se refresca, para que el token nunca quede vencido.
 */
export async function syncNativeAuth(session: { access_token: string; refresh_token: string; user: { id: string } } | null) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    if (!session) {
      await BackgroundGeolocation.clearAuth?.();
      return;
    }
    await BackgroundGeolocation.setAuth?.({
      url: supabaseUrl,
      anonKey: supabaseAnonKey,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      userId: session.user.id,
    });
  } catch (e) {
    console.warn("syncNativeAuth", e);
  }
}

/**
 * Trae la sesión (access/refresh token) que tiene guardada el servicio nativo. Puede ser
 * más reciente que la propia de la app: si el celular estuvo cerrado y el servicio nativo
 * renovó la sesión por su cuenta en ese tiempo, el refresh_token que la app recuerda desde
 * antes de cerrarse ya quedó invalidado por esa renovación (Supabase invalida el anterior
 * apenas se usa uno nuevo). Por eso hay que adoptar esta versión al abrir la app, no la propia.
 */
export async function getNativeSession(): Promise<{ accessToken: string; refreshToken: string } | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const r = await BackgroundGeolocation.getAuth?.();
    if (r?.accessToken && r?.refreshToken) return r;
    return null;
  } catch (e) {
    console.warn("getNativeSession", e);
    return null;
  }
}

/**
 * Pide en un solo toque quedar exenta de la optimizacion de batería de Android: la via
 * oficial (no un truco de fabricante) para que el sistema no mate la app en segundo plano.
 * Es lo mismo que piden apps como Life360 la primera vez que se abren.
 */
export async function requestIgnoreBatteryOptimizations(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;
  try {
    const r = await BackgroundGeolocation.requestIgnoreBatteryOptimizations?.();
    return !!r?.alreadyIgnoring;
  } catch (e) {
    console.warn("requestIgnoreBatteryOptimizations", e);
    return false;
  }
}

export async function startTracking() {
  if (watcherId || webWatchId !== null) return;
  if (Capacitor.isNativePlatform()) {
    requestIgnoreBatteryOptimizations();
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

/**
 * Abre la pantalla de "inicio automatico"/batería propia del fabricante (Xiaomi, Samsung,
 * Huawei, Oppo, Vivo), que es un ajuste aparte de "optimización de batería: sin restricciones"
 * y que en muchos celulares es indispensable para que el seguimiento no se detenga cuando se
 * cierra la app del todo. Si el fabricante no tiene esa pantalla, abre los ajustes normales
 * de la app.
 */
export async function openBatteryOptimizationSettings() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await BackgroundGeolocation.openBatteryOptimizationSettings?.();
  } catch (e) {
    console.warn("openBatteryOptimizationSettings", e);
  }
}

/** Abre la pantalla de ajustes de la app (donde está, entre otras cosas, "Notificaciones"). */
export async function openAppSettings() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await BackgroundGeolocation.openSettings?.();
  } catch (e) {
    console.warn("openAppSettings", e);
  }
}

export type NativeDiagEntry = { at: string; outcome: string; status: number; note: string };
export type NativeDiag = { hasAuth: boolean; log: NativeDiagEntry[] };

/**
 * Trae el historial de los últimos intentos de envío en segundo plano hechos por el servicio
 * nativo (no por la app), para poder ver si realmente está reportando y, si no, por qué, sin
 * necesitar conectar el celular a una computadora. Es un historial (no solo el último intento)
 * a propósito: abrir la app para mirarlo ya dispara un envío nuevo, así que si solo se guardara
 * el último, se taparía justo el rastro de lo que pasó antes de abrirla.
 */
export async function getNativeDiagnostics(): Promise<NativeDiag | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await BackgroundGeolocation.getDiagnostics?.();
  } catch (e) {
    console.warn("getNativeDiagnostics", e);
    return null;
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
