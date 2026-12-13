import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.familiasegura.app",
  appName: "Familia Segura",
  webDir: "dist",
  // Evita que Android bloquee las peticiones de red salidas del WebView cuando la app
  // lleva un rato en segundo plano (el GPS seguía funcionando, pero el envio a Supabase no).
  android: { useLegacyBridge: true },
  plugins: {
    PushNotifications: { presentationOptions: ["badge", "sound", "alert"] },
    // Hace que fetch() use la red nativa de Android en vez de la del WebView, que Android
    // limita fuerte despues de unos minutos en segundo plano.
    CapacitorHttp: { enabled: true },
  },
};

export default config;
