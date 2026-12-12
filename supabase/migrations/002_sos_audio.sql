-- Audio corto adjunto a una alerta SOS. Solo lo sube la propia persona que disparo la alerta,
-- y solo lo pueden escuchar los miembros de esa familia (misma regla que el resto de la app).
alter table public.sos_alerts add column if not exists audio_url text;

insert into storage.buckets (id, name, public)
values ('sos-audio', 'sos-audio', false)
on conflict (id) do nothing;

-- Las rutas se guardan como "<family_id>/<alert_id>.webm"
create policy "subir audio de sos" on storage.objects for insert to authenticated
  with check (bucket_id = 'sos-audio' and is_family_member((storage.foldername(name))[1]::uuid));

create policy "escuchar audio de sos de mi familia" on storage.objects for select to authenticated
  using (bucket_id = 'sos-audio' and is_family_member((storage.foldername(name))[1]::uuid));

create or replace function public.attach_sos_audio(p_id uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare a sos_alerts;
begin
  select * into a from sos_alerts where id = p_id;
  -- Solo quien disparo la alerta puede adjuntarle audio (no un tercero, ni otro miembro)
  if a.id is null or a.user_id <> auth.uid() then raise exception 'No permitido'; end if;
  update sos_alerts set audio_url = p_path where id = p_id;
end $$;
