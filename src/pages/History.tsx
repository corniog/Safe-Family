import { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, Polyline, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import { supabase } from "../lib/supabase";
import { useApp } from "../state";
import { pin } from "./MapPage";

const dist = (a: any, b: any) => {
  const R = 6371000, rad = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

function Fit({ pts }: { pts: [number, number][] }) {
  const map = useMap();
  useEffect(() => { if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 17 }); }, [pts.length, pts[0]?.[0]]);
  return null;
}

const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD en hora local

export default function History() {
  const { members, session } = useApp();
  const [uid, setUid] = useState<string>(session!.user.id);
  const [day, setDay] = useState(today());
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    const from = new Date(day + "T00:00:00");
    const to = new Date(from.getTime() + 86400000);
    supabase.from("locations").select("lat,lng,speed,battery,recorded_at").eq("user_id", uid)
      .gte("recorded_at", from.toISOString()).lt("recorded_at", to.toISOString())
      .order("recorded_at").limit(5000)
      .then(({ data }) => { setRows(data ?? []); setLoading(false); });
  }, [uid, day]);

  const pts = useMemo(() => rows.map((r) => [r.lat, r.lng] as [number, number]), [rows]);
  const km = useMemo(() => rows.reduce((s, r, i) => (i ? s + dist(rows[i - 1], r) : 0), 0) / 1000, [rows]);
  const maxSpeed = useMemo(() => Math.max(0, ...rows.map((r) => (r.speed ?? 0) * 3.6)), [rows]);

  return (
    <div className="map-page">
      <div className="toolbar">
        <select value={uid} onChange={(e) => setUid(e.target.value)}>
          {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.profiles?.display_name || m.profiles?.email}</option>)}
        </select>
        <input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} />
      </div>
      <MapContainer center={[-33.45, -70.66]} zoom={12} className="map" zoomControl={false}>
        <TileLayer attribution="&copy; OpenStreetMap" url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <Fit pts={pts} />
        {pts.length > 1 && <Polyline positions={pts} pathOptions={{ color: "#0f766e", weight: 5 }} />}
        {rows.length > 0 && (
          <>
            <Marker position={pts[0]} icon={pin("▶", "#16a34a")}><Popup>Inicio {new Date(rows[0].recorded_at).toLocaleTimeString()}</Popup></Marker>
            <Marker position={pts[pts.length - 1]} icon={pin("■", "#b91c1c")}><Popup>Último punto {new Date(rows[rows.length - 1].recorded_at).toLocaleTimeString()}</Popup></Marker>
          </>
        )}
      </MapContainer>
      <div className="stats">
        {loading ? "Cargando…" : rows.length === 0 ? "Sin recorrido registrado este día." :
          <>📏 {km.toFixed(1)} km · 📍 {rows.length} puntos · 🚗 máx {Math.round(maxSpeed)} km/h</>}
      </div>
    </div>
  );
}
