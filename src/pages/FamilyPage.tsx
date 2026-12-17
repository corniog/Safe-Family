import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { supabase } from "../lib/supabase";
import PlacePicker from "../components/PlacePicker";
import { useApp } from "../state";
import { openBatteryOptimizationSettings, requestIgnoreBatteryOptimizations, openAppSettings, getNativeDiagnostics, type NativeDiag } from "../lib/tracking";
import { registerPush, pushStatus } from "../lib/push";

const timeAgo = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "hace un momento";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} días`;
};

export default function FamilyPage() {
  const { family, families, members, me, isAdmin, session, invitations, refresh, setFamilyId, silentSos, setSilentSos } = useApp();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("member");
  const [msg, setMsg] = useState("");
  const [sent, setSent] = useState<any[]>([]);
  const [groups, setGroups] = useState<any[]>([]);
  const [gName, setGName] = useState("");
  const [places, setPlaces] = useState<any[]>([]);
  const [push, setPush] = useState<{ permission: string; tokenSaved: boolean } | null>(null);
  const [diag, setDiag] = useState<NativeDiag | null>(null);

  async function loadPushStatus() {
    if (!session) return;
    setPush(await pushStatus(session.user.id));
  }
  useEffect(() => { loadPushStatus(); }, [session?.user.id]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const load = () => getNativeDiagnostics().then(setDiag);
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, []);

  async function activatePush() {
    if (!session) return;
    await registerPush(session.user.id);
    setTimeout(loadPushStatus, 1500); // deja tiempo a que llegue el token y se guarde
  }

  async function loadExtras() {
    if (!family) return;
    const [g, p, i] = await Promise.all([
      supabase.from("groups").select("*, group_members(user_id)").eq("family_id", family.id),
      supabase.from("places").select("*").eq("family_id", family.id),
      isAdmin ? supabase.from("invitations").select("*").eq("family_id", family.id).eq("status", "pending") : Promise.resolve({ data: [] }),
    ]);
    setGroups(g.data ?? []); setPlaces(p.data ?? []); setSent((i as any).data ?? []);
  }
  useEffect(() => { loadExtras(); }, [family?.id, isAdmin]);

  const run = async (fn: () => PromiseLike<any>, ok = "") => {
    const r = await fn();
    setMsg(r.error ? r.error.message : ok);
    return r;
  };

  async function createFamily(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => supabase.rpc("create_family", { p_name: name }));
    if (!r.error) { setName(""); await refresh(); setFamilyId(r.data); }
  }
  async function join(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => supabase.rpc("join_family_by_code", { p_code: code }));
    if (!r.error) { setCode(""); await refresh(); setFamilyId(r.data); }
  }
  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => supabase.from("invitations").insert({ family_id: family!.id, email: email.trim().toLowerCase(), role, invited_by: session!.user.id }),
      "Invitación enviada. La persona debe iniciar sesión con ese correo y aceptarla.");
    if (!r.error) { setEmail(""); loadExtras(); }
  }
  async function answer(id: string, accept: boolean) {
    await run(() => supabase.rpc(accept ? "accept_invitation" : "decline_invitation", { p_id: id }));
    await refresh();
  }
  async function toggleShare() {
    await supabase.from("family_members").update({ share_location: !me!.share_location }).eq("family_id", family!.id).eq("user_id", session!.user.id);
  }
  async function setMemberRole(uid: string, r: string) {
    await run(() => supabase.from("family_members").update({ role: r }).eq("family_id", family!.id).eq("user_id", uid));
  }
  async function removeMember(uid: string) {
    if (!confirm(uid === session!.user.id ? "¿Salir de esta familia?" : "¿Quitar a este miembro?")) return;
    await run(() => supabase.from("family_members").delete().eq("family_id", family!.id).eq("user_id", uid));
    if (uid === session!.user.id) refresh();
  }
  async function addGroup(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => supabase.from("groups").insert({ family_id: family!.id, name: gName, created_by: session!.user.id }).select().single());
    if (!r.error) {
      await supabase.from("group_members").insert({ group_id: r.data.id, user_id: session!.user.id });
      setGName(""); loadExtras();
    }
  }
  async function toggleInGroup(g: any, uid: string) {
    const inside = g.group_members.some((m: any) => m.user_id === uid);
    await run(() => inside
      ? supabase.from("group_members").delete().eq("group_id", g.id).eq("user_id", uid)
      : supabase.from("group_members").insert({ group_id: g.id, user_id: uid }));
    loadExtras();
  }
  async function savePlace(name: string, lat: number, lng: number, radius: number): Promise<string | null> {
    const { error } = await supabase.from("places").insert({ family_id: family!.id, name, lat, lng, radius_m: radius, created_by: session!.user.id });
    if (error) return error.message;
    loadExtras();
    return null;
  }
  async function del(table: string, id: string) {
    await supabase.from(table).delete().eq("id", id); loadExtras();
  }

  return (
    <div className="page">
      {invitations.length > 0 && (
        <section>
          <h3>Invitaciones para ti</h3>
          {invitations.map((i) => (
            <div className="card row" key={i.id}>
              <span>Te invitaron a <strong>{i.families?.name ?? "una familia"}</strong></span>
              <span><button className="primary" onClick={() => answer(i.id, true)}>Aceptar</button> <button onClick={() => answer(i.id, false)}>Rechazar</button></span>
            </div>
          ))}
        </section>
      )}

      {family && (
        <>
          <h2>{family.name}</h2>
          <div className="card">
            Código para unirse: <strong className="code">{family.invite_code}</strong>
            <button className="link" onClick={() => navigator.clipboard?.writeText(family.invite_code)}>Copiar</button>
          </div>

          <h3>Miembros</h3>
          {members.map((m) => (
            <div className="card row" key={m.user_id}>
              <span>
                <strong>{m.profiles?.display_name || m.profiles?.email}</strong>{m.user_id === session!.user.id && " (tú)"}<br />
                <small className="muted">{m.profiles?.email} · {m.share_location ? "comparte ubicación" : "ubicación pausada"}</small>
              </span>
              <span>
                {isAdmin && m.user_id !== session!.user.id ? (
                  <select value={m.role} onChange={(e) => setMemberRole(m.user_id, e.target.value)}>
                    <option value="admin">Admin</option><option value="member">Miembro</option><option value="child">Niño/a</option>
                  </select>
                ) : <small>{m.role === "admin" ? "Admin" : m.role === "child" ? "Niño/a" : "Miembro"}</small>}
                {(isAdmin || m.user_id === session!.user.id) && <button className="link danger" onClick={() => removeMember(m.user_id)}>{m.user_id === session!.user.id ? "Salir" : "Quitar"}</button>}
              </span>
            </div>
          ))}
          <label className="check">
            <input type="checkbox" checked={me?.share_location ?? true} onChange={toggleShare} /> Compartir mi ubicación con esta familia
          </label>

          {Capacitor.isNativePlatform() && (
            <>
              <h3>Notificaciones (SOS, mensajes, lugares)</h3>
              {push?.permission === "granted" && push.tokenSaved ? (
                <p className="muted">✅ Activas: este teléfono va a sonar y avisar con SOS, mensajes y entradas/salidas de lugares.</p>
              ) : push?.permission === "granted" && !push.tokenSaved ? (
                <p className="muted">⚠️ El permiso está dado pero falta guardar el token. Toca el botón para reintentar.</p>
              ) : (
                <p className="muted">
                  ❌ Sin esto <strong>no vas a recibir ningún aviso</strong> (ni de SOS, ni mensajes, ni al entrar/salir de un lugar),
                  aunque la app no muestre ningún error. Normalmente pasa porque el permiso de notificaciones quedó rechazado.
                </p>
              )}
              <button type="button" className="primary" onClick={activatePush}>
                🔔 Activar notificaciones
              </button>
              {push && push.permission !== "granted" && push.permission !== "prompt" && (
                <>
                  {" "}
                  <button type="button" className="link" onClick={() => openAppSettings()}>
                    Ya lo rechacé antes, abrir ajustes →
                  </button>
                  <p className="muted">Ahí entra a "Notificaciones" y actívalas a mano.</p>
                </>
              )}

              <h3>Ubicación en segundo plano</h3>
              <p className="muted">
                Para que la ubicación se siga actualizando aunque cierres la app del todo (no solo al minimizarla),
                Android necesita confirmar que esta app no se quede dormida en segundo plano.
              </p>
              <button type="button" className="primary" onClick={() => requestIgnoreBatteryOptimizations()}>
                🔋 Permitir que corra sin restricciones de batería
              </button>
              <p className="muted">
                Te va a aparecer un cartel del propio sistema (no un ajuste que tengas que buscar) — toca "Permitir".
                Si ya lo habías aceptado antes, este botón no hace nada nuevo.
              </p>
              <button type="button" className="link" onClick={() => openBatteryOptimizationSettings()}>
                En algunos celulares (Xiaomi, Huawei, Oppo, Vivo) hace falta un paso más →
              </button>
              <p className="muted">
                Ahí busca esta app y actívale <strong>"inicio automático"</strong>. En Samsung, además, abre la pantalla de
                apps recientes (el botón cuadrado), busca esta app y toca el <strong>candado 🔒</strong> en su tarjeta para
                que no se cierre al deslizarla.
              </p>

              <h3>Diagnóstico del envío en segundo plano</h3>
              <p className="muted">
                Esto se guarda en este teléfono, no en el tuyo: solo sirve si lo revisa la persona dueña de este celular
                (o alguien con acceso a él). Muestra el historial completo, así que aunque abrir la app agregue un intento
                nuevo arriba, los intentos de <strong>antes</strong> de abrirla siguen quedando abajo para revisar.
              </p>
              {!diag ? (
                <p className="muted">Cargando…</p>
              ) : !diag.hasAuth ? (
                <p className="muted">⚠️ El servicio en segundo plano todavía no tiene guardada la sesión. Cierra y abre la app una vez más.</p>
              ) : diag.log.length === 0 ? (
                <p className="muted">Aún no se ha registrado ningún intento de envío en segundo plano (recién instalada, o el GPS no se activó todavía).</p>
              ) : (
                <div className="diag-log">
                  {[...diag.log].reverse().map((e, i) => (
                    <p className="muted" key={i}>
                      {new Date(e.at).toLocaleString()} ({timeAgo(e.at)}) —{" "}
                      {e.outcome === "ok" || e.outcome === "ok_tras_renovar" ? (
                        <strong>✅ exitoso</strong>
                      ) : (
                        <strong>❌ falló ({e.outcome}{e.status ? `, código ${e.status}` : ""})</strong>
                      )}
                      {e.note ? <> — {e.note}</> : null}
                    </p>
                  ))}
                </div>
              )}
              <button type="button" className="link" onClick={() => getNativeDiagnostics().then(setDiag)}>Actualizar diagnóstico</button>
            </>
          )}

          <h3>Mis ajustes del SOS</h3>
          <label className="check">
            <input type="checkbox" checked={silentSos} onChange={(e) => setSilentSos(e.target.checked)} /> Modo silencioso
          </label>
          <p className="muted">
            Al activarlo, mantener presionado el botón SOS envía la alerta sin sonido, sin vibración y sin ningún aviso en tu
            pantalla, y graba 12 segundos de audio para tu familia. Solo afecta tu propio teléfono.
          </p>

          {isAdmin && (
            <>
              <h3>Invitar por correo</h3>
              <form onSubmit={invite} className="form">
                <input type="email" placeholder="correo@ejemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
                <select value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="member">Miembro</option><option value="child">Niño/a</option><option value="admin">Administrador</option>
                </select>
                <button className="primary">Invitar</button>
              </form>
              {sent.map((i) => (
                <div className="card row" key={i.id}><small>Pendiente: {i.email}</small><button className="link danger" onClick={() => del("invitations", i.id)}>Cancelar</button></div>
              ))}
            </>
          )}

          <h3>Grupos</h3>
          {groups.map((g) => (
            <div className="card" key={g.id}>
              <strong>👥 {g.name}</strong>
              <div className="tags">
                {members.map((m) => {
                  const on = g.group_members.some((x: any) => x.user_id === m.user_id);
                  return <button key={m.user_id} disabled={!isAdmin} className={"tag" + (on ? " on" : "")} onClick={() => toggleInGroup(g, m.user_id)}>{m.profiles?.display_name || m.profiles?.email}</button>;
                })}
              </div>
              {isAdmin && <button className="link danger" onClick={() => del("groups", g.id)}>Eliminar grupo</button>}
            </div>
          ))}
          <form onSubmit={addGroup} className="form">
            <input placeholder="Nombre del grupo (ej. Primos)" value={gName} onChange={(e) => setGName(e.target.value)} required />
            <button>Crear grupo</button>
          </form>

          <h3>Lugares y alertas de llegada/salida</h3>
          {places.map((p) => (
            <div className="card row" key={p.id}><span>📍 {p.name} <small className="muted">radio {p.radius_m} m</small></span>
              {isAdmin && <button className="link danger" onClick={() => del("places", p.id)}>Eliminar</button>}</div>
          ))}
          {isAdmin && (
            <>
              <h4>Agregar un lugar</h4>
              <PlacePicker onSave={savePlace} />
            </>
          )}
        </>
      )}

      <h3>{families.length ? "Otra familia" : "Empieza aquí"}</h3>
      <form onSubmit={createFamily} className="form">
        <input placeholder="Nombre de la nueva familia" value={name} onChange={(e) => setName(e.target.value)} required />
        <button className="primary">Crear familia</button>
      </form>
      <form onSubmit={join} className="form">
        <input placeholder="Código de invitación" value={code} onChange={(e) => setCode(e.target.value)} required />
        <button>Unirme con código</button>
      </form>
      {msg && <p className="warn">{msg}</p>}
    </div>
  );
}
