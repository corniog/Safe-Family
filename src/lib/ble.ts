import { Capacitor } from "@capacitor/core";
import { BleClient } from "@capacitor-community/bluetooth-le";
import { supabase } from "./supabase";
import { currentPosition } from "./tracking";

export type BleFound = { id: string; name: string; rssi: number };

export const bleAvailable = () => Capacitor.isNativePlatform();

/** Escanea dispositivos Bluetooth cercanos durante `ms` milisegundos (para agregar una etiqueta) */
export async function scanNearby(ms = 8000, onFound?: (d: BleFound) => void): Promise<BleFound[]> {
  await BleClient.initialize({ androidNeverForLocation: false });
  const found = new Map<string, BleFound>();
  await BleClient.requestLEScan({ allowDuplicates: false }, (r) => {
    const d = { id: r.device.deviceId, name: r.localName || r.device.name || "Sin nombre", rssi: r.rssi ?? -100 };
    found.set(d.id, d);
    onFound?.(d);
  });
  await new Promise((res) => setTimeout(res, ms));
  await BleClient.stopLEScan();
  return [...found.values()].sort((a, b) => b.rssi - a.rssi);
}

let watching = false;
const lastReport = new Map<string, number>();

/**
 * Escaneo continuo: cada vez que este telefono ve una etiqueta registrada en la familia,
 * reporta su posicion actual como la ultima ubicacion conocida de la etiqueta.
 */
export async function startDeviceWatch(knownIds: string[]) {
  if (!bleAvailable() || watching || knownIds.length === 0) return;
  const known = new Set(knownIds.map((i) => i.toUpperCase()));
  await BleClient.initialize({ androidNeverForLocation: false });
  watching = true;
  await BleClient.requestLEScan({ allowDuplicates: true }, async (r) => {
    const id = r.device.deviceId.toUpperCase();
    if (!known.has(id)) return;
    const now = Date.now();
    if (now - (lastReport.get(id) ?? 0) < 60_000) return; // 1 reporte por minuto por etiqueta
    lastReport.set(id, now);
    const pos = await currentPosition();
    if (pos) await supabase.rpc("report_device_sighting", { p_ble_id: id, p_lat: pos.lat, p_lng: pos.lng, p_rssi: r.rssi ?? null });
  });
}

export async function stopDeviceWatch() {
  if (!watching) return;
  watching = false;
  await BleClient.stopLEScan().catch(() => {});
}
