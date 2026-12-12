import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { currentPosition } from "../lib/tracking";
import { useApp } from "../state";

type Alert = { id: string; user_id: string; lat: number | null; lng: number | null; message: string | null; created_at: string };

/** Boton SOS flotante (mantener pulsado 2 s) + banner de alertas activas de la familia */
export default function Sos() {
  const { family, session, nameOf } = useApp();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [hold, setHold] = useState<number | null>(null);
  const [sent, setSent] = useState(false);

  async function load() {
    if (!family) return;
    const { data } = await supabase.from("sos_alerts").select("*").eq("family_id", family.id).eq("status", "active").order("created_at", { ascending: false });
    setAlerts((data as Alert[]) ?? []);
  }

  useEffect(() => {
    load();
    if (!family) return;
    const ch = supabase.channel("sos-" + family.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "sos_alerts", filter: `family_id=eq.${family.id}` }, () => {
        load();
        if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 600]);
      }).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [family?.id]);

  async function fire() {
    const pos = await currentPosition();
    const { error } = await supabase.rpc("trigger_sos", { p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_message: null });
    if (error) alert("No se pudo enviar el SOS: " + error.message);
    else { setSent(true); setTimeout(() => setSent(false), 4000); }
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

  return (
    <>
      {alerts.map((a) => (
        <div className="sos-banner" key={a.id}>
          <strong>🚨 SOS de {a.user_id === session?.user.id ? "ti" : nameOf(a.user_id)}</strong>
          <span>{new Date(a.created_at).toLocaleTimeString()}</span>
          <div>
            {a.lat != null && <a href={`https://www.google.com/maps?q=${a.lat},${a.lng}`} target="_blank" rel="noreferrer">Ver ubicación</a>}
            <button onClick={() => resolve(a.id)}>Marcar resuelto</button>
          </div>
        </div>
      ))}
      <button
        className={"sos-btn" + (hold ? " holding" : "")}
        onPointerDown={down} onPointerUp={up} onPointerLeave={up} onContextMenu={(e) => e.preventDefault()}
        aria-label="Mantén pulsado 2 segundos para enviar SOS"
      >{sent ? "✔ Enviado" : "SOS"}</button>
    </>
  );
}
