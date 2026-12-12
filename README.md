# Familia Segura

App tipo Life360 / FindMyKids: familias y grupos, ubicación en tiempo real, historial de recorrido,
botón SOS, chat, lugares con alertas de llegada/salida, etiquetas Bluetooth, web + APK Android.

**Tecnología:** React + Vite + Capacitor (web y APK con un solo código) · Supabase (cuentas, base de datos, tiempo real) ·
Firebase Cloud Messaging (notificaciones push) · Mapas OpenStreetMap/Leaflet.

## 1. Supabase (base de datos y cuentas)

1. Crea un proyecto en https://supabase.com
2. **SQL Editor** → pega y ejecuta `supabase/migrations/001_schema.sql`.
3. **Authentication → Providers**: deja Email activo. (Para probar rápido puedes desactivar "Confirm email".)
4. **Project Settings → API**: copia *Project URL* y la clave *anon public*.
5. Copia `.env.example` a `.env` y pega esos dos valores.

## 2. Notificaciones push (Firebase)

1. Crea un proyecto en https://console.firebase.google.com
2. Agrega una app **Android** con el nombre de paquete `com.familiasegura.app`.
3. Descarga `google-services.json` y colócalo en `android/app/google-services.json`.
4. **Project Settings → Service accounts → Generate new private key** (descarga un JSON).
5. Despliega la función (necesitas la CLI de Supabase):
   ```bash
   supabase login && supabase link --project-ref TU_REF
   supabase secrets set FIREBASE_SERVICE_ACCOUNT="$(cat cuenta-de-servicio.json)" WEBHOOK_SECRET="una-clave-larga-que-elijas"
   supabase functions deploy notify --no-verify-jwt
   ```
6. En Supabase → **Database → Webhooks** crea 3 webhooks (evento *Insert*, método POST) hacia
   `https://TU_REF.supabase.co/functions/v1/notify` con el header `x-webhook-secret: <tu clave>` para las tablas:
   `sos_alerts`, `events` y `messages`.

## 3. Ejecutar la web

```bash
npm install --legacy-peer-deps
npm run dev          # desarrollo en http://localhost:5173
npm run build        # genera /dist para publicar (Netlify, Vercel, Cloudflare Pages o Supabase Hosting)
```
En Supabase → Authentication → URL Configuration agrega la URL donde publiques la web.

## 4. Generar la APK

Requisitos: Android Studio instalado.
```bash
npm run android      # compila la web, sincroniza y abre Android Studio
```
En Android Studio: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
Para publicar en Play Store usa **Generate Signed Bundle** (AAB).

> En el teléfono, la primera vez la app pedirá ubicación: elige **"Permitir todo el tiempo"** para que el
> recorrido siga registrándose con la pantalla apagada. En algunos fabricantes (Xiaomi, Huawei, Samsung)
> hay que desactivar el ahorro de batería para la app.

## 5. Cómo funciona cada cosa

| Función | Detalle |
|---|---|
| Familias | Se crea una y se invita por **código** o por **correo**. La persona invitada debe aceptar. |
| Roles | Admin, Miembro, Niño/a. Solo el admin invita, quita miembros y crea lugares/grupos. |
| Grupos | Subconjuntos de la familia con su propio chat. |
| Tiempo real | Cada teléfono envía su posición (mín. 10 s entre envíos); el mapa se actualiza solo. |
| Historial | Cada punto se guarda; pantalla *Historial* muestra el recorrido por día, km y velocidad máxima. |
| SOS | Botón rojo: mantener 2 s. Avisa a toda la familia con push + banner con la ubicación. |
| Lugares | Geocercas: avisa cuando alguien llega o sale de Casa, Colegio, etc. |
| Batería | Aviso a la familia cuando alguien baja de 15 %. |
| Privacidad | Cada persona puede pausar el compartir su ubicación. El historial se puede purgar con `purge_old_locations(30)`. |

## 6. Etiquetas Bluetooth (Tagigo G)

Una etiqueta Bluetooth **no tiene GPS ni internet propios**. La app funciona así:
los teléfonos de la familia (con la APK) escanean Bluetooth; cuando uno ve una etiqueta registrada,
guarda **su propia posición** como la última ubicación conocida de esa etiqueta.
- Solo se actualiza si algún teléfono de la familia pasa cerca (alcance ~10–50 m).
- No se conecta a la red de otros fabricantes: si la Tagigo G funciona con su propia app/red, esa red
  no es accesible desde aquí salvo que el fabricante entregue una API.
- Si el dispositivo es un **GPS con SIM** (envía por internet a su propia plataforma), se integra distinto:
  hay que apuntarlo a un servidor propio o usar la API del fabricante. Pasa el modelo exacto y su manual.

## Pendiente / recomendado antes de usarla con menores

- Revisar el aviso legal y de privacidad de tu país (en Chile, Ley 21.719 de datos personales) y
  pedir consentimiento de cada persona.
- Para menores de edad, el consentimiento lo da su tutor.
- Publicar en Play Store exige declarar el uso de ubicación en segundo plano y una política de privacidad.
