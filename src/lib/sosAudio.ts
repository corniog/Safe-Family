import { supabase } from "./supabase";

let recorder: MediaRecorder | null = null;
let chunks: BlobPart[] = [];

/** Graba un clip corto desde el micrófono (requiere permiso, el usuario lo otorga la primera vez). */
export async function recordClip(maxMs = 12000): Promise<Blob | null> {
  if (!navigator.mediaDevices?.getUserMedia) return null;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return null; // permiso denegado o no hay micrófono
  }
  return new Promise((resolve) => {
    chunks = [];
    const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
    recorder = new MediaRecorder(stream, { mimeType: mime });
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      resolve(chunks.length ? new Blob(chunks, { type: mime }) : null);
    };
    recorder.start();
    setTimeout(() => { if (recorder?.state === "recording") recorder.stop(); }, maxMs);
  });
}

export function stopRecording() {
  if (recorder?.state === "recording") recorder.stop();
}

/** Sube el audio y lo adjunta a esa alerta SOS (solo lo puede hacer quien la disparó). */
export async function uploadSosAudio(alertId: string, familyId: string, blob: Blob): Promise<boolean> {
  const ext = blob.type.includes("mp4") ? "m4a" : "webm";
  const path = `${familyId}/${alertId}.${ext}`;
  const up = await supabase.storage.from("sos-audio").upload(path, blob, { contentType: blob.type, upsert: true });
  if (up.error) { console.warn("subir audio sos", up.error.message); return false; }
  const rpc = await supabase.rpc("attach_sos_audio", { p_id: alertId, p_path: path });
  if (rpc.error) { console.warn("attach_sos_audio", rpc.error.message); return false; }
  return true;
}

/** Genera un enlace temporal para escuchar el audio (solo funciona si eres de esa familia). */
export async function signedAudioUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from("sos-audio").createSignedUrl(path, 3600);
  return error ? null : data.signedUrl;
}
