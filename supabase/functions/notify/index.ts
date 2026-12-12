// Supabase Edge Function: notify
// Recibe un Database Webhook (INSERT en sos_alerts, events o messages) y envia push via Firebase Cloud Messaging (HTTP v1).
//
// Secretos requeridos (supabase secrets set ...):
//   FIREBASE_SERVICE_ACCOUNT  -> contenido JSON completo de la cuenta de servicio de Firebase
//   WEBHOOK_SECRET            -> texto cualquiera; el mismo se pone en el header "x-webhook-secret" del webhook
import { createClient } from "npm:@supabase/supabase-js@2";
import { SignJWT, importPKCS8 } from "npm:jose@5";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const sa = JSON.parse(Deno.env.get("FIREBASE_SERVICE_ACCOUNT") ?? "{}");

let cached: { token: string; exp: number } | null = null;
async function accessToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const key = await importPKCS8(sa.private_key, "RS256");
  const jwt = await new SignJWT({ scope: "https://www.googleapis.com/auth/firebase.messaging" })
    .setProtectedHeader({ alg: "RS256", typ: "JWT" })
    .setIssuer(sa.client_email).setSubject(sa.client_email)
    .setAudience("https://oauth2.googleapis.com/token")
    .setIssuedAt().setExpirationTime("1h").sign(key);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  const j = await r.json();
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return cached.token;
}

async function push(tokens: string[], title: string, body: string, data: Record<string, string>, urgent = false) {
  if (!tokens.length) return;
  const at = await accessToken();
  await Promise.all(tokens.map(async (token) => {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: "POST",
      headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        message: {
          token, notification: { title, body }, data,
          android: { priority: "HIGH", notification: { channel_id: urgent ? "sos_v2" : "default_v2", sound: "default" } },
        },
      }),
    });
    if (r.status === 404 || r.status === 400) {
      const t = await r.text();
      if (t.includes("UNREGISTERED") || t.includes("INVALID_ARGUMENT")) await sb.from("push_tokens").delete().eq("token", token);
    }
  }));
}

async function tokensFor(userIds: string[]) {
  if (!userIds.length) return [];
  const { data } = await sb.from("push_tokens").select("token").in("user_id", userIds);
  return (data ?? []).map((t) => t.token as string);
}

async function familyUserIds(familyId: string, exceptUser?: string, groupId?: string | null) {
  if (groupId) {
    const { data } = await sb.from("group_members").select("user_id").eq("group_id", groupId);
    return (data ?? []).map((m) => m.user_id as string).filter((u) => u !== exceptUser);
  }
  const { data } = await sb.from("family_members").select("user_id").eq("family_id", familyId);
  return (data ?? []).map((m) => m.user_id as string).filter((u) => u !== exceptUser);
}

async function nameOf(uid: string) {
  const { data } = await sb.from("profiles").select("display_name,email").eq("id", uid).single();
  return data?.display_name || data?.email || "Alguien";
}

Deno.serve(async (req) => {
  if (req.headers.get("x-webhook-secret") !== Deno.env.get("WEBHOOK_SECRET")) {
    return new Response("forbidden", { status: 403 });
  }
  const { table, type, record } = await req.json();
  if (type !== "INSERT" || !record) return new Response("ignored");

  if (table === "sos_alerts") {
    const who = await nameOf(record.user_id);
    const tokens = await tokensFor(await familyUserIds(record.family_id, record.user_id));
    await push(tokens, "🚨 ¡ALERTA SOS!", `${who} necesita ayuda${record.message ? ": " + record.message : ""}`,
      { type: "sos", alert_id: record.id, lat: String(record.lat ?? ""), lng: String(record.lng ?? "") }, true);
  } else if (table === "messages") {
    const who = await nameOf(record.sender_id);
    const tokens = await tokensFor(await familyUserIds(record.family_id, record.sender_id, record.group_id));
    await push(tokens, who, String(record.body).slice(0, 140), { type: "message", family_id: record.family_id });
  } else if (table === "events") {
    const who = await nameOf(record.user_id);
    let body = "";
    if (record.kind === "arrive" || record.kind === "leave") {
      const { data: place } = await sb.from("places").select("name").eq("id", record.place_id).single();
      body = `${who} ${record.kind === "arrive" ? "llegó a" : "salió de"} ${place?.name ?? "un lugar"}`;
    } else if (record.kind === "low_battery") {
      body = `${who} tiene poca batería (${record.detail ?? ""})`;
    } else return new Response("ignored");
    const tokens = await tokensFor(await familyUserIds(record.family_id, record.user_id));
    await push(tokens, "Familia Segura", body, { type: record.kind, family_id: record.family_id });
  }
  return new Response("ok");
});
