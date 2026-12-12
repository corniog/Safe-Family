import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { useApp } from "../state";

type Msg = { id: number; sender_id: string; body: string; created_at: string; group_id: string | null };

export default function Chat() {
  const { family, session, nameOf } = useApp();
  const [groups, setGroups] = useState<any[]>([]);
  const [channel, setChannel] = useState<string>("family"); // "family" o id de grupo
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!family) return;
    supabase.from("group_members").select("groups(id,name,family_id)").eq("user_id", session!.user.id)
      .then(({ data }) => setGroups((data ?? []).map((r: any) => r.groups).filter((g: any) => g && g.family_id === family.id)));
  }, [family?.id]);

  useEffect(() => {
    if (!family) return;
    let q = supabase.from("messages").select("*").eq("family_id", family.id).order("created_at", { ascending: false }).limit(100);
    q = channel === "family" ? q.is("group_id", null) : q.eq("group_id", channel);
    q.then(({ data }) => setMsgs(((data as Msg[]) ?? []).reverse()));

    const ch = supabase.channel("chat-" + family.id + channel)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `family_id=eq.${family.id}` }, (p: any) => {
        const m = p.new as Msg;
        if ((channel === "family" && m.group_id === null) || m.group_id === channel) setMsgs((prev) => [...prev, m]);
      }).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [family?.id, channel]);

  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs.length]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || !family) return;
    setText("");
    const { error } = await supabase.from("messages").insert({
      family_id: family.id, group_id: channel === "family" ? null : channel, sender_id: session!.user.id, body,
    });
    if (error) alert(error.message);
  }

  return (
    <div className="chat">
      <div className="toolbar">
        <select value={channel} onChange={(e) => setChannel(e.target.value)}>
          <option value="family">👨‍👩‍👧 Toda la familia</option>
          {groups.map((g) => <option key={g.id} value={g.id}>👥 {g.name}</option>)}
        </select>
      </div>
      <div className="msgs">
        {msgs.map((m) => (
          <div key={m.id} className={"msg" + (m.sender_id === session!.user.id ? " mine" : "")}>
            {m.sender_id !== session!.user.id && <small>{nameOf(m.sender_id)}</small>}
            <p>{m.body}</p>
            <small>{new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={send}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe un mensaje…" maxLength={2000} />
        <button className="primary">Enviar</button>
      </form>
    </div>
  );
}
