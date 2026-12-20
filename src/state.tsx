import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import { registerPush, unregisterPush } from "./lib/push";
import { startTracking, stopTracking, syncNativeAuth, getNativeSession } from "./lib/tracking";

export type Family = { id: string; name: string; invite_code: string; owner_id: string };
export type Member = {
  family_id: string; user_id: string; role: "admin" | "member" | "child"; share_location: boolean;
  profiles: { id: string; display_name: string | null; email: string | null } | null;
};
export type Invitation = { id: string; family_id: string; email: string; role: string; status: string; families?: { name: string } | null };

type Ctx = {
  session: Session | null; ready: boolean;
  families: Family[]; family: Family | null; setFamilyId: (id: string) => void;
  members: Member[]; me: Member | null; isAdmin: boolean;
  invitations: Invitation[]; refresh: () => Promise<void>;
  nameOf: (uid: string) => string;
  silentSos: boolean; setSilentSos: (v: boolean) => void;
};

const C = createContext<Ctx>(null as any);
export const useApp = () => useContext(C);

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [families, setFamilies] = useState<Family[]>([]);
  const [familyId, setFamilyIdState] = useState<string | null>(localStorage.getItem("familyId"));
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [silentSos, setSilentSos] = useState(() => localStorage.getItem("sosSilencioso") === "1");
  useEffect(() => { localStorage.setItem("sosSilencioso", silentSos ? "1" : "0"); }, [silentSos]);

  useEffect(() => {
    (async () => {
      // El servicio nativo de ubicacion puede haber renovado la sesion por su cuenta mientras
      // la app estaba cerrada. Supabase invalida el refresh_token anterior apenas se usa uno
      // nuevo, asi que si la app confiara solo en LO SUYO (guardado desde antes de cerrarse),
      // ese token ya estaria invalidado por la renovacion nativa y la sesion se cerraria sola
      // al abrir. Por eso primero se adopta la version del servicio nativo, si existe.
      const native = await getNativeSession();
      if (native) {
        await supabase.auth.setSession({
          access_token: native.accessToken,
          refresh_token: native.refreshToken,
        }).catch(() => {});
      }
      const { data } = await supabase.auth.getSession();
      setSession(data.session);
      setReady(true);
      syncNativeAuth(data.session);
    })();
    // onAuthStateChange tambien dispara en cada refresco automatico del token (TOKEN_REFRESHED),
    // asi que esta es tambien la forma de mantener al dia el token que usa el servicio nativo.
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      syncNativeAuth(s);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const refresh = useCallback(async () => {
    if (!session) return;
    const { data: fams } = await supabase.from("families").select("*").order("created_at");
    setFamilies((fams as Family[]) ?? []);
    const { data: inv } = await supabase.from("invitations")
      .select("*, families(name)").eq("status", "pending").ilike("email", session.user.email ?? "");
    setInvitations((inv as any) ?? []);
  }, [session]);

  useEffect(() => { refresh(); }, [refresh]);

  // Familia activa
  const family = families.find((f) => f.id === familyId) ?? families[0] ?? null;
  const setFamilyId = (id: string) => { localStorage.setItem("familyId", id); setFamilyIdState(id); };

  const loadMembers = useCallback(async () => {
    if (!family) { setMembers([]); return; }
    const { data } = await supabase.from("family_members")
      .select("*, profiles(id, display_name, email)").eq("family_id", family.id);
    setMembers((data as any) ?? []);
  }, [family?.id]);

  useEffect(() => {
    loadMembers();
    if (!family) return;
    const ch = supabase.channel("members-" + family.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "family_members", filter: `family_id=eq.${family.id}` }, loadMembers)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [loadMembers]);

  // Invitaciones nuevas en tiempo real
  useEffect(() => {
    if (!session) return;
    const ch = supabase.channel("inv-" + session.user.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "invitations" }, refresh)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [session?.user.id, refresh]);

  // Push + seguimiento de ubicacion mientras haya sesion
  useEffect(() => {
    if (!session) { stopTracking(); unregisterPush(); return; }
    registerPush(session.user.id);
  }, [session?.user.id]);

  const me = members.find((m) => m.user_id === session?.user.id) ?? null;

  useEffect(() => {
    if (session && me?.share_location) startTracking(); else stopTracking();
  }, [session?.user.id, me?.share_location]);

  const nameOf = (uid: string) => {
    const m = members.find((x) => x.user_id === uid);
    return m?.profiles?.display_name || m?.profiles?.email || "Alguien";
  };

  return (
    <C.Provider value={{
      session, ready, families, family, setFamilyId, members, me,
      isAdmin: me?.role === "admin", invitations, refresh, nameOf, silentSos, setSilentSos,
    }}>{children}</C.Provider>
  );
}
