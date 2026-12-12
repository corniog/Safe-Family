import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { currentPosition } from "../lib/tracking";
import { recordClip, uploadSosAudio, signedAudioUrl } from "../lib/sosAudio";
import { useApp } from "../state";

type Alert = {
  id: string; family_id: string; user_id: string; lat: number | null; lng: number | null;
  message: string | null; audio_url: string | null; created_at: string;
};

const SILENT_KEY = "sosSilencioso";

/** Boton SOS flotante (mantener pulsado 2 s) + banner de alertas activas de la familia */
export default function Sos() {
  const { family, session, nameOf } = useApp();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [hold, setHold] = useState<number | null>(null);
  const [sent, setSent] = useState(false);
  const [silent, setSilent] = useState(() => localStorage.getItem(SILENT_KEY) === "1");
  const [recordingFor, setRecordingFor] = useState<string | null>(null);
  const hiddenSelf = useRef<Set<string>>(new Set()); // alertas disparadas en modo silencioso: no se muestran en mi propia pantalla

  useEffect(() => { localStorage.setItem(SILENT_KEY, silent ? "1" : "0"); }, [silent]);

  async function load() {
    if (!family) return;
    const { data } = await supabase.from("sos_alerts").select("*").eq("family_id", family.id).eq("status", "active").order("created_at", { ascending: false });
    setAlerts((data as Alert[]) ?? []);
  }

  useEffect(() => {
    load();
    if (!family) return;
    const ch = supabase.channel("sos-" + family.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "sos_alerts", filter: `family_id=eq.${family.id}` }, (p: any) => {
        load();
        // No vibrar por tu propia alerta: si la disparaste, ya lo sabes, y en modo silencioso delataria el telefono.
        if (navigator.vibrate && p.new?.user_id !== session?.user.id) navigator.vibrate([300, 150, 300, 150, 600]);
      }).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [family?.id, session?.user.id]);

  async function recordAndAttach(alertId: string, familyId: string, maxMs: number) {
    setRecordingFor(alertId);
    const blob = await recordClip(maxMs);
    if (blob) await uploadSosAudio(alertId, familyId, blob);
    setRecordingFor(null);
  }

  async function fire() {
    const pos = await currentPosition();
    const startedAt = new Date(Date.now() - 2000).toISOString();
    const { data: count, error } = await supabase.rpc("trigger_sos", { p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_message: null });
    if (error) { alert("No se pudo enviar el SOS: " + error.message); return; }

    if (!silent) { setSent(true); setTimeout(() => setSent(false), 4000); }

    // Encuentra las alertas recien creadas (una por cada familia a la que perteneces) para adjuntarles audio si corresponde.
    const { data: created } = await supabase.from("sos_alerts").select("id,family_id")
      .eq("user_id", session!.user.id).eq("status", "active").gte("created_at", startedAt)
      .order("created_at", { ascending: true }).limit(count ?? 1);

    if (silent && created) {
      for (const a of created) hiddenSelf.current.add(a.id);
      setAlerts((prev) => [...prev]); // fuerza a re-filtrar la lista ya cargada
      // Graba en segundo plano sin avisar en pantalla; se adjunta cuando termine.
      for (const a of created) recordAndAttach(a.id, a.family_id, 12000);
    }
  }

  function down() {
    const t = window.setTimeout(() => { setHold(null); fire(); }, 2000);
    setHold(t);
  }
  function up() { if (hold) { clearTimeout(hold); setHold(null); } }

  async function resolve(id: string) {
    await supabase.rpc("resolve_sos", { p_id: id });
    load();
  }

  async function play(path: string) {
    const url = await signedAudioUrl(path);
    if (url) new Audio(url).play();
    else alert("No se pudo cargar el audio.");
  }

  const visible = alerts.filter((a) => !(a.user_id === session?.user.id && hiddenSelf.current.has(a.id)));

  return (
    <>
      {visible.map((a) => (
        <div className="sos-banner" key={a.id}>
          <strong>🚨 SOS de {a.user_id === session?.user.id ? "ti" : nameOf(a.user_id)}</strong>
          <span>{new Date(a.created_at).toLocaleTimeString()}</span>
          <div>
            {a.lat != null && <a href={`https://www.google.com/maps?q=${a.lat},${a.lng}`} target="_blank" rel="noreferrer">Ver ubicación</a>}
            {a.audio_url ? (
              <button onClick={() => play(a.audio_url!)}>🔊 Escuchar audio</button>
            ) : a.user_id === session?.user.id && (
              <button disabled={recordingFor === a.id} onClick={() => recordAndAttach(a.id, a.family_id, 12000)}>
                {recordingFor === a.id ? "🎙️ Grabando…" : "🎙️ Enviar audio"}
              </button>
            )}
            <button onClick={() => resolve(a.id)}>Marcar resuelto</button>
          </div>
        </div>
      ))}

      <label className="sos-silent">
        <input type="checkbox" checked={silent} onChange={(e) => setSilent(e.target.checked)} />
        Modo silencioso (sin sonido ni aviso en mi pantalla; graba 12 s de audio para la familia)
      </label>

      <button
        className={"sos-btn" + (hold ? " holding" : "")}
        onPointerDown={down} onPointerUp={up} onPointerLeave={up} onContextMenu={(e) => e.preventDefault()}
        aria-label="Mantén pulsado 2 segundos para enviar SOS"
      >{sent ? "✔ Enviado" : "SOS"}</button>
    </>
  );
}
