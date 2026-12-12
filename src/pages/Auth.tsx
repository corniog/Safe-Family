import { useState } from "react";
import { supabase, configured } from "../lib/supabase";

export default function Auth() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg("");
    const { error, data } = mode === "login"
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { data: { display_name: name || email.split("@")[0] } } });
    setBusy(false);
    if (error) setMsg(error.message);
    else if (mode === "signup" && !data.session) setMsg("Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.");
  }

  async function reset() {
    if (!email) return setMsg("Escribe tu correo primero.");
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    setMsg(error ? error.message : "Te enviamos un correo para restablecer la contraseña.");
  }

  return (
    <div className="auth">
      <h1>📍 Familia Segura</h1>
      <p className="muted">Ubicación en tiempo real, SOS y chat para tu familia.</p>
      {!configured && <p className="warn">Falta configurar Supabase: copia <code>.env.example</code> a <code>.env</code> con tus claves.</p>}
      <form onSubmit={submit}>
        {mode === "signup" && <input placeholder="Tu nombre" value={name} onChange={(e) => setName(e.target.value)} required />}
        <input type="email" placeholder="Correo" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input type="password" placeholder="Contraseña (mín. 6)" value={password} minLength={6} onChange={(e) => setPassword(e.target.value)} required />
        <button className="primary" disabled={busy}>{mode === "login" ? "Entrar" : "Crear cuenta"}</button>
      </form>
      {msg && <p className="warn">{msg}</p>}
      <p className="muted">
        {mode === "login" ? "¿No tienes cuenta? " : "¿Ya tienes cuenta? "}
        <a href="#" onClick={(e) => { e.preventDefault(); setMode(mode === "login" ? "signup" : "login"); }}>
          {mode === "login" ? "Regístrate" : "Inicia sesión"}
        </a>
        {mode === "login" && <> · <a href="#" onClick={(e) => { e.preventDefault(); reset(); }}>Olvidé mi contraseña</a></>}
      </p>
    </div>
  );
}
