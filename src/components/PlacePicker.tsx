import { useState } from "react";
import { MapContainer, TileLayer, Marker, Circle, useMap, useMapEvents } from "react-leaflet";
import { currentPosition } from "../lib/tracking";
import { pin } from "../pages/MapPage";

type Result = { display_name: string; lat: string; lon: string };

function Clicker({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

function Fly({ pos }: { pos: [number, number] | null }) {
  const map = useMap();
  // Se mueve el mapa solo cuando cambia el punto elegido
  if (pos) setTimeout(() => map.flyTo(pos, Math.max(map.getZoom(), 16), { duration: 0.6 }), 0);
  return null;
}

/** Elegir un lugar buscando una direccion, tocando el mapa o usando la ubicacion actual */
export default function PlacePicker({ onSave }: { onSave: (name: string, lat: number, lng: number, radius: number) => Promise<string | null> }) {
  const [name, setName] = useState("");
  const [pos, setPos] = useState<[number, number] | null>(null);
  const [fly, setFly] = useState<[number, number] | null>(null);
  const [radius, setRadius] = useState(150);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy(true); setMsg(""); setResults([]);
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=es&q=${encodeURIComponent(q)}`);
      const j: Result[] = await r.json();
      setResults(j);
      if (j.length === 0) setMsg("No encontré esa dirección. Prueba con calle, número y comuna/ciudad, o toca el mapa.");
    } catch { setMsg("No se pudo buscar. Toca el mapa para elegir el punto."); }
    setBusy(false);
  }

  function choose(lat: number, lng: number, flyTo = false) {
    setPos([lat, lng]);
    if (flyTo) setFly([lat, lng]);
  }

  async function useMine() {
    const p = await currentPosition();
    if (!p) return setMsg("No pude obtener tu ubicación actual.");
    choose(p.lat, p.lng, true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!pos) return setMsg("Primero elige el punto en el mapa o busca una dirección.");
    const err = await onSave(name.trim(), pos[0], pos[1], radius);
    if (err) setMsg(err);
    else { setName(""); setPos(null); setResults([]); setQ(""); setMsg("Lugar guardado ✔"); }
  }

  return (
    <div className="picker">
      <form onSubmit={search} className="row-form">
        <input placeholder="Buscar dirección (calle, número, comuna)" value={q} onChange={(e) => setQ(e.target.value)} />
        <button disabled={busy}>{busy ? "…" : "Buscar"}</button>
      </form>
      {results.map((r, i) => (
        <button key={i} type="button" className="result" onClick={() => { choose(+r.lat, +r.lon, true); setResults([]); }}>
          {r.display_name}
        </button>
      ))}

      <MapContainer center={[-33.45, -70.66]} zoom={12} className="picker-map" zoomControl={false}>
        <TileLayer attribution="&copy; OpenStreetMap" url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <Clicker onPick={(lat, lng) => choose(lat, lng)} />
        <Fly pos={fly} />
        {pos && (
          <>
            <Marker position={pos} icon={pin("📍", "#0f766e")} />
            <Circle center={pos} radius={radius} pathOptions={{ color: "#0f766e", fillOpacity: 0.15 }} />
          </>
        )}
      </MapContainer>
      <small className="muted">Toca el mapa para marcar el punto exacto, o busca una dirección arriba.</small>
      <button type="button" onClick={useMine}>📍 Usar mi ubicación actual</button>

      <form onSubmit={save} className="form">
        <input placeholder="Nombre (Casa, Trabajo, Colegio de Sofía…)" value={name} onChange={(e) => setName(e.target.value)} required />
        <label className="check">Radio: {radius} m <input type="range" min={50} max={1000} step={10} value={radius} onChange={(e) => setRadius(+e.target.value)} /></label>
        <button className="primary" disabled={!pos}>Guardar lugar</button>
      </form>
      {msg && <p className="warn">{msg}</p>}
    </div>
  );
}
