import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useApp } from "../state";
import { bleAvailable, scanNearby, startDeviceWatch, stopDeviceWatch, BleFound } from "../lib/ble";

export default function Devices() {
  const { family, members, session, isAdmin } = useApp();
  const [devs, setDevs] = useState<any[]>([]);
  const [found, setFound] = useState<BleFound[]>([]);
  const [scanning, setScanning] = useState(false);
  const [form, setForm] = useState({ name: "", ble_id: "", assigned_user_id: "", assigned_email: "" });
  const [msg, setMsg] = useState("");

  async function load() {
    if (!family) return;
    const { data } = await supabase.from("devices").select("*, device_last_locations(*)").eq("family_id", family.id).order("created_at");
    setDevs(data ?? []);
  }
  useEffect(() => { load(); }, [family?.id]);

  // Este telefono vigila las etiquetas de la familia y reporta donde las ve
  useEffect(() => {
    if (!bleAvailable() || devs.length === 0) return;
    startDeviceWatch(devs.map((d) => d.ble_id)).catch((e) => console.warn(e));
    return () => { stopDeviceWatch(); };
  }, [devs.map((d) => d.ble_id).join(",")]);

  async function scan() {
    setScanning(true); setFound([]); setMsg("");
    try { setFound(await scanNearby(8000, (d) => setFound((p) => [...p.filter((x) => x.id !== d.id), d]))); }
    catch (e: any) { setMsg("No se pudo escanear: " + (e?.message ?? e)); }
    setScanning(false);
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!family) return;
    const { error } = await supabase.from("devices").insert({
      family_id: family.id, name: form.name, ble_id: form.ble_id.trim().toUpperCase(),
      assigned_user_id: form.assigned_user_id || null, assigned_email: form.assigned_email.trim().toLowerCase() || null,
      added_by: session!.user.id,
    });
    if (error) return setMsg(error.message);
    setForm({ name: "", ble_id: "", assigned_user_id: "", assigned_email: "" }); setFound([]); setMsg("Etiqueta agregada ✔");
    load();
  }

  async function remove(id: string) {
    if (!confirm("¿Eliminar esta etiqueta?")) return;
    await supabase.from("devices").delete().eq("id", id); load();
  }

  const ago = (iso: string) => new Date(iso).toLocaleString();

  return (
    <div className="page">
      <h2>📡 Etiquetas Bluetooth (Tagigo G y similares)</h2>
      <p className="muted">
        Una etiqueta Bluetooth no tiene GPS propio: su ubicación es <strong>dónde la vio por última vez un teléfono de la familia</strong> con
        esta app instalada y Bluetooth activo.
      </p>

      {devs.map((d) => (
        <div className="card" key={d.id}>
          <strong>{d.name}</strong> <small className="muted">{d.ble_id}</small>
          <div>{d.device_last_locations ? <>Visto por última vez: {ago(d.device_last_locations.recorded_at)}</> : "Aún no detectada"}</div>
          {(d.assigned_user_id || d.assigned_email) && (
            <small>Asignada a: {members.find((m) => m.user_id === d.assigned_user_id)?.profiles?.display_name ?? d.assigned_email}</small>
          )}
          {d.device_last_locations && (
            <div><a href={`https://www.google.com/maps?q=${d.device_last_locations.lat},${d.device_last_locations.lng}`} target="_blank" rel="noreferrer">Abrir en mapa</a></div>
          )}
          {(isAdmin || d.added_by === session!.user.id) && <button className="link danger" onClick={() => remove(d.id)}>Eliminar</button>}
        </div>
      ))}
      {devs.length === 0 && <p className="muted">Aún no hay etiquetas.</p>}

      <h3>Agregar etiqueta</h3>
      {bleAvailable() ? (
        <>
          <button onClick={scan} disabled={scanning}>{scanning ? "Buscando…" : "🔍 Buscar etiquetas cercanas"}</button>
          <p className="muted">Enciende la etiqueta y acércala al teléfono.</p>
          {found.map((f) => (
            <div className="card row" key={f.id}>
              <span>{f.name}<br /><small className="muted">{f.id} · señal {f.rssi} dBm</small></span>
              <button onClick={() => setForm({ ...form, ble_id: f.id, name: form.name || f.name })}>Elegir</button>
            </div>
          ))}
        </>
      ) : <p className="muted">La búsqueda Bluetooth solo funciona en la APK. En la web puedes agregarla escribiendo su ID.</p>}

      <form onSubmit={add} className="form">
        <input placeholder="Nombre (ej. Mochila de Sofía)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <input placeholder="ID / MAC Bluetooth (AA:BB:CC:DD:EE:FF)" value={form.ble_id} onChange={(e) => setForm({ ...form, ble_id: e.target.value })} required />
        <select value={form.assigned_user_id} onChange={(e) => setForm({ ...form, assigned_user_id: e.target.value })}>
          <option value="">Asignar a un miembro (opcional)</option>
          {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.profiles?.display_name || m.profiles?.email}</option>)}
        </select>
        <input type="email" placeholder="o correo asociado (opcional)" value={form.assigned_email} onChange={(e) => setForm({ ...form, assigned_email: e.target.value })} />
        <button className="primary">Guardar etiqueta</button>
      </form>
      {msg && <p className="warn">{msg}</p>}
    </div>
  );
}
