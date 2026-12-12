import { NavLink, Route, Routes, Navigate } from "react-router-dom";
import { supabase } from "./lib/supabase";
import { useApp } from "./state";
import Auth from "./pages/Auth";
import MapPage from "./pages/MapPage";
import History from "./pages/History";
import Chat from "./pages/Chat";
import Devices from "./pages/Devices";
import FamilyPage from "./pages/FamilyPage";
import Sos from "./components/Sos";

export default function App() {
  const { session, ready, families, family, setFamilyId, invitations } = useApp();

  if (!ready) return <div className="center">Cargando…</div>;
  if (!session) return <Auth />;

  return (
    <div className="shell">
      <header>
        <strong>📍 Familia Segura</strong>
        {families.length > 0 && (
          <select value={family?.id} onChange={(e) => setFamilyId(e.target.value)}>
            {families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        )}
        <button className="link" onClick={() => supabase.auth.signOut()}>Salir</button>
      </header>

      {!family ? (
        <main><FamilyPage /></main>
      ) : (
        <>
          <Sos />
          <main>
            <Routes>
              <Route path="/" element={<MapPage />} />
              <Route path="/historial" element={<History />} />
              <Route path="/chat" element={<Chat />} />
              <Route path="/dispositivos" element={<Devices />} />
              <Route path="/familia" element={<FamilyPage />} />
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </main>
          <nav>
            <NavLink to="/" end>🗺️<span>Mapa</span></NavLink>
            <NavLink to="/historial">🕒<span>Historial</span></NavLink>
            <NavLink to="/chat">💬<span>Chat</span></NavLink>
            <NavLink to="/dispositivos">📡<span>Etiquetas</span></NavLink>
            <NavLink to="/familia">👨‍👩‍👧<span>Familia{invitations.length ? ` (${invitations.length})` : ""}</span></NavLink>
          </nav>
        </>
      )}
    </div>
  );
}
