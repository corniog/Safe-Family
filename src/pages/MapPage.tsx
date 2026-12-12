import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap } from "react-leaflet";
import L from "leaflet";
import { supabase } from "../lib/supabase";
import { useApp } from "../state";

export const pin = (label: string, color: string) =>
  L.divIcon({
    className: "",
    html: `<div class="pin" style="background:${color}">${label}</div>`,
    iconSize: [36, 36], iconAnchor: [18, 18],
  });

const ago = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "hace un momento";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return new Date(iso).toLocaleString();
};

function FlyTo({ pos }: { pos: [number, number] | null }) {
  const map = useMap();
  useEffect(() => { if (pos) map.flyTo(pos, Math.max(map.getZoom(), 15)); }, [pos?.[0], pos?.[1]]);
  return null;
}

function FitOnce({ points }: { points: [number, number][] }) {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || points.length === 0) return;
    done.current = true;
    map.fitBounds(L.latLngBounds(points), { padding: [50, 50], maxZoom: 16 });
  }, [points.length]);
  return null;
}

export default function MapPage() {
  const { family, members } = useApp();
  const [locs, setLocs] = useState<any[]>([]);
  const [devs, setDevs] = useState<any[]>([]);
  const [places, setPlaces] = useState<any[]>([]);
  const [focus, setFocus] = useState<[number, number] | null>(null);

  async function load() {
    if (!family) return;
    const ids = members.map((m) => m.user_id);
    const [l, d, p] = await Promise.all([
      supabase.from("last_locations").select("*").in("user_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]),
      supabase.from("devices").select("*, device_last_locations(*)").eq("family_id", family.id),
      supabase.from("places").select("*").eq("family_id", family.id),
    ]);
    setLocs(l.data ?? []); setDevs(d.data ?? []); setPlaces(p.data ?? []);
  }

  useEffect(() => { load(); }, [family?.id, members.length]);

  // Tiempo real
  useEffect(() => {
    const ch = supabase.channel("map-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "last_locations" }, (payload: any) => {
        const r = payload.new;
        setLocs((prev) => [...prev.filter((x) => x.user_id !== r.user_id), r]);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "device_last_locations" }, load)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [family?.id, members.length]);

  const byUser = useMemo(() => new Map(locs.map((l) => [l.user_id, l])), [locs]);
  const palette = ["#0f766e", "#2563eb", "#c026d3", "#ea580c", "#16a34a", "#b91c1c", "#4f46e5"];
  const colorOf = (i: number) => palette[i % palette.length];

  const points: [number, number][] = [
    ...locs.map((l) => [l.lat, l.lng] as [number, number]),
    ...devs.filter((d) => d.device_last_locations).map((d) => [d.device_last_locations.lat, d.device_last_locations.lng] as [number, number]),
  ];

  return (
    <div className="map-page">
      <MapContainer center={[-33.45, -70.66]} zoom={12} className="map" zoomControl={false}>
        <TileLayer attribution="&copy; OpenStreetMap" url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <FitOnce points={points} />
        <FlyTo pos={focus} />
        {places.map((p) => (
          <Circle key={p.id} center={[p.lat, p.lng]} radius={p.radius_m} pathOptions={{ color: "#0f766e", fillOpacity: 0.12 }}>
            <Popup>🏠 {p.name}</Popup>
          </Circle>
        ))}
        {members.map((m, i) => {
          const l = byUser.get(m.user_id);
          if (!l) return null;
          const name = m.profiles?.display_name || m.profiles?.email || "?";
          return (
            <Marker key={m.user_id} position={[l.lat, l.lng]} icon={pin(name[0].toUpperCase(), colorOf(i))}>
              <Popup>
                <strong>{name}</strong><br />
                {ago(l.recorded_at)}<br />
                {l.battery != null && <>🔋 {l.battery}%<br /></>}
                {l.speed != null && l.speed > 1 && <>🚗 {Math.round(l.speed * 3.6)} km/h</>}
              </Popup>
            </Marker>
          );
        })}
        {devs.filter((d) => d.device_last_locations).map((d) => (
          <Marker key={d.id} position={[d.device_last_locations.lat, d.device_last_locations.lng]} icon={pin("📡", "#475569")}>
            <Popup><strong>{d.name}</strong><br />Visto {ago(d.device_last_locations.recorded_at)}</Popup>
          </Marker>
        ))}
      </MapContainer>

      <div className="chips">
        {members.map((m, i) => {
          const l = byUser.get(m.user_id);
          const name = m.profiles?.display_name || m.profiles?.email || "?";
          return (
            <button key={m.user_id} className="chip" onClick={() => l && setFocus([l.lat, l.lng])} disabled={!l}>
              <span className="dot" style={{ background: colorOf(i) }} />
              {name}
              <small>{!m.share_location ? "no comparte" : l ? ago(l.recorded_at) : "sin datos"}</small>
            </button>
          );
        })}
        {devs.map((d) => (
          <button key={d.id} className="chip" disabled={!d.device_last_locations}
            onClick={() => d.device_last_locations && setFocus([d.device_last_locations.lat, d.device_last_locations.lng])}>
            <span className="dot" style={{ background: "#475569" }} />📡 {d.name}
            <small>{d.device_last_locations ? ago(d.device_last_locations.recorded_at) : "sin datos"}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
