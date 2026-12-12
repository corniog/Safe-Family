-- =====================================================================
-- Familia Segura - esquema completo (Supabase / PostgreSQL)
-- Ejecutar en: Supabase > SQL Editor (o `supabase db push`)
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- Perfiles ----------
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  display_name text,
  avatar_url text,
  phone text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------- Familias, miembros, grupos ----------
create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references public.profiles on delete cascade,
  invite_code text not null unique default upper(substr(encode(gen_random_bytes(6),'hex'),1,8)),
  created_at timestamptz not null default now()
);

create table public.family_members (
  family_id uuid not null references public.families on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  role text not null default 'member' check (role in ('admin','member','child')),
  share_location boolean not null default true,
  joined_at timestamptz not null default now(),
  primary key (family_id, user_id)
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families on delete cascade,
  name text not null,
  created_by uuid references public.profiles,
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  primary key (group_id, user_id)
);

-- Invitaciones por correo: la persona debe aceptarlas (consentimiento)
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families on delete cascade,
  email text not null,
  role text not null default 'member' check (role in ('admin','member','child')),
  invited_by uuid not null references public.profiles,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  unique (family_id, email)
);

-- ---------- Funciones auxiliares de seguridad ----------
create or replace function public.is_family_member(fid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists(select 1 from family_members where family_id = fid and user_id = auth.uid())
$$;

create or replace function public.is_family_admin(fid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select exists(select 1 from family_members where family_id = fid and user_id = auth.uid() and role = 'admin')
$$;

-- true si auth.uid() comparte una familia con uid y esa persona comparte su ubicacion
create or replace function public.can_see_location_of(uid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select uid = auth.uid() or exists(
    select 1 from family_members a join family_members b on a.family_id = b.family_id
    where a.user_id = auth.uid() and b.user_id = uid and b.share_location)
$$;

create or replace function public.shares_family_with(uid uuid) returns boolean
language sql security definer stable set search_path = public as $$
  select uid = auth.uid() or exists(
    select 1 from family_members a join family_members b on a.family_id = b.family_id
    where a.user_id = auth.uid() and b.user_id = uid)
$$;

-- ---------- Ubicaciones ----------
create table public.locations (
  id bigserial primary key,
  user_id uuid not null references public.profiles on delete cascade,
  lat double precision not null,
  lng double precision not null,
  accuracy real,
  speed real,
  battery int,
  recorded_at timestamptz not null default now()
);
create index locations_user_time on public.locations (user_id, recorded_at desc);

create table public.last_locations (
  user_id uuid primary key references public.profiles on delete cascade,
  lat double precision not null,
  lng double precision not null,
  accuracy real,
  speed real,
  battery int,
  recorded_at timestamptz not null default now()
);

-- ---------- Lugares (geocercas) y eventos ----------
create table public.places (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families on delete cascade,
  name text not null,
  lat double precision not null,
  lng double precision not null,
  radius_m int not null default 150 check (radius_m between 30 and 5000),
  created_by uuid references public.profiles,
  created_at timestamptz not null default now()
);

create table public.place_presence (
  place_id uuid not null references public.places on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  inside boolean not null,
  primary key (place_id, user_id)
);

create table public.events (
  id bigserial primary key,
  family_id uuid not null references public.families on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  kind text not null check (kind in ('arrive','leave','sos','low_battery')),
  place_id uuid references public.places on delete set null,
  detail text,
  created_at timestamptz not null default now()
);

-- ---------- SOS ----------
create table public.sos_alerts (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  lat double precision,
  lng double precision,
  message text,
  status text not null default 'active' check (status in ('active','resolved')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles
);

-- ---------- Mensajes ----------
create table public.messages (
  id bigserial primary key,
  family_id uuid not null references public.families on delete cascade,
  group_id uuid references public.groups on delete cascade,  -- null = chat de toda la familia
  sender_id uuid not null references public.profiles on delete cascade,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index messages_family_time on public.messages (family_id, created_at desc);

-- ---------- Dispositivos Bluetooth (Tagigo G u otros) ----------
create table public.devices (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families on delete cascade,
  name text not null,
  ble_id text not null,                 -- id/MAC que reporta el escaneo Bluetooth
  assigned_user_id uuid references public.profiles on delete set null,
  assigned_email text,                  -- cuenta/correo asociado
  added_by uuid not null references public.profiles,
  created_at timestamptz not null default now(),
  unique (family_id, ble_id)
);

create table public.device_locations (
  id bigserial primary key,
  device_id uuid not null references public.devices on delete cascade,
  lat double precision not null,
  lng double precision not null,
  rssi int,
  reported_by uuid references public.profiles,
  recorded_at timestamptz not null default now()
);
create index device_locations_time on public.device_locations (device_id, recorded_at desc);

create table public.device_last_locations (
  device_id uuid primary key references public.devices on delete cascade,
  lat double precision not null,
  lng double precision not null,
  rssi int,
  reported_by uuid references public.profiles,
  recorded_at timestamptz not null default now()
);

-- ---------- Tokens push ----------
create table public.push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles on delete cascade,
  platform text,
  updated_at timestamptz not null default now()
);

-- =====================================================================
-- Funciones RPC
-- =====================================================================
create or replace function public.distance_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

create or replace function public.create_family(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare fid uuid;
begin
  insert into families (name, owner_id) values (p_name, auth.uid()) returning id into fid;
  insert into family_members (family_id, user_id, role) values (fid, auth.uid(), 'admin');
  return fid;
end $$;

create or replace function public.join_family_by_code(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare fid uuid;
begin
  select id into fid from families where invite_code = upper(trim(p_code));
  if fid is null then raise exception 'Codigo invalido'; end if;
  insert into family_members (family_id, user_id) values (fid, auth.uid()) on conflict do nothing;
  return fid;
end $$;

create or replace function public.accept_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare inv invitations;
begin
  select * into inv from invitations where id = p_id and status = 'pending'
    and lower(email) = lower(auth.jwt()->>'email');
  if inv.id is null then raise exception 'Invitacion no encontrada'; end if;
  insert into family_members (family_id, user_id, role) values (inv.family_id, auth.uid(), inv.role)
    on conflict do nothing;
  update invitations set status = 'accepted' where id = p_id;
end $$;

create or replace function public.decline_invitation(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update invitations set status = 'declined'
  where id = p_id and lower(email) = lower(auth.jwt()->>'email');
$$;

-- Reporta ubicacion: guarda historial, actualiza la ultima y detecta llegadas/salidas
create or replace function public.report_location(
  p_lat double precision, p_lng double precision,
  p_accuracy real default null, p_speed real default null, p_battery int default null,
  p_recorded_at timestamptz default now()) returns void
language plpgsql security definer set search_path = public as $$
declare pl record; d double precision; was boolean; is_in boolean; fam record;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;

  insert into locations (user_id, lat, lng, accuracy, speed, battery, recorded_at)
  values (auth.uid(), p_lat, p_lng, p_accuracy, p_speed, p_battery, p_recorded_at);

  insert into last_locations (user_id, lat, lng, accuracy, speed, battery, recorded_at)
  values (auth.uid(), p_lat, p_lng, p_accuracy, p_speed, p_battery, p_recorded_at)
  on conflict (user_id) do update set lat = excluded.lat, lng = excluded.lng,
    accuracy = excluded.accuracy, speed = excluded.speed, battery = excluded.battery,
    recorded_at = excluded.recorded_at
  where last_locations.recorded_at <= excluded.recorded_at;

  for pl in select p.* from places p join family_members fm on fm.family_id = p.family_id
            where fm.user_id = auth.uid() and fm.share_location loop
    d := distance_m(p_lat, p_lng, pl.lat, pl.lng);
    is_in := d <= pl.radius_m;
    select inside into was from place_presence where place_id = pl.id and user_id = auth.uid();
    if was is null then
      insert into place_presence values (pl.id, auth.uid(), is_in);
    elsif was <> is_in then
      update place_presence set inside = is_in where place_id = pl.id and user_id = auth.uid();
      insert into events (family_id, user_id, kind, place_id)
      values (pl.family_id, auth.uid(), case when is_in then 'arrive' else 'leave' end, pl.id);
    end if;
  end loop;

  if p_battery is not null and p_battery <= 15 then
    for fam in select family_id from family_members where user_id = auth.uid() loop
      if not exists (select 1 from events where user_id = auth.uid() and family_id = fam.family_id
                     and kind = 'low_battery' and created_at > now() - interval '3 hours') then
        insert into events (family_id, user_id, kind, detail)
        values (fam.family_id, auth.uid(), 'low_battery', p_battery || '%');
      end if;
    end loop;
  end if;
end $$;

-- Boton SOS: crea una alerta en cada familia de la persona
create or replace function public.trigger_sos(
  p_lat double precision default null, p_lng double precision default null, p_message text default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; fam record;
begin
  for fam in select family_id from family_members where user_id = auth.uid() loop
    insert into sos_alerts (family_id, user_id, lat, lng, message)
    values (fam.family_id, auth.uid(), p_lat, p_lng, p_message);
    insert into events (family_id, user_id, kind, detail) values (fam.family_id, auth.uid(), 'sos', p_message);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.resolve_sos(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a sos_alerts;
begin
  select * into a from sos_alerts where id = p_id;
  if a.id is null or not is_family_member(a.family_id) then raise exception 'No permitido'; end if;
  update sos_alerts set status = 'resolved', resolved_at = now(), resolved_by = auth.uid() where id = p_id;
end $$;

-- Un telefono de la familia vio una etiqueta Bluetooth: guarda donde estaba
create or replace function public.report_device_sighting(
  p_ble_id text, p_lat double precision, p_lng double precision, p_rssi int default null)
returns int language plpgsql security definer set search_path = public as $$
declare dev record; n int := 0;
begin
  for dev in select d.id from devices d join family_members fm on fm.family_id = d.family_id
             where fm.user_id = auth.uid() and upper(d.ble_id) = upper(p_ble_id) loop
    insert into device_locations (device_id, lat, lng, rssi, reported_by) values (dev.id, p_lat, p_lng, p_rssi, auth.uid());
    insert into device_last_locations (device_id, lat, lng, rssi, reported_by)
    values (dev.id, p_lat, p_lng, p_rssi, auth.uid())
    on conflict (device_id) do update set lat = excluded.lat, lng = excluded.lng, rssi = excluded.rssi,
      reported_by = excluded.reported_by, recorded_at = now();
    n := n + 1;
  end loop;
  return n;
end $$;

-- Limpieza automatica del historial (ejecutar con pg_cron si se desea)
create or replace function public.purge_old_locations(days int default 30) returns void
language sql security definer set search_path = public as $$
  delete from locations where recorded_at < now() - make_interval(days => days);
  delete from device_locations where recorded_at < now() - make_interval(days => days);
$$;

-- =====================================================================
-- Seguridad a nivel de fila (RLS)
-- =====================================================================
alter table profiles enable row level security;
alter table families enable row level security;
alter table family_members enable row level security;
alter table groups enable row level security;
alter table group_members enable row level security;
alter table invitations enable row level security;
alter table locations enable row level security;
alter table last_locations enable row level security;
alter table places enable row level security;
alter table place_presence enable row level security;
alter table events enable row level security;
alter table sos_alerts enable row level security;
alter table messages enable row level security;
alter table devices enable row level security;
alter table device_locations enable row level security;
alter table device_last_locations enable row level security;
alter table push_tokens enable row level security;

-- profiles
create policy "ver perfiles de mi familia" on profiles for select using (shares_family_with(id));
create policy "editar mi perfil" on profiles for update using (id = auth.uid());

-- families
create policy "ver mis familias" on families for select using (is_family_member(id));
create policy "admin edita familia" on families for update using (is_family_admin(id));
create policy "admin borra familia" on families for delete using (owner_id = auth.uid());

-- family_members (altas se hacen por RPC)
create policy "ver miembros de mi familia" on family_members for select using (is_family_member(family_id));
create policy "editar mi opcion de compartir" on family_members for update using (user_id = auth.uid());
create policy "admin cambia roles" on family_members for update using (is_family_admin(family_id));
create policy "salir o admin expulsa" on family_members for delete
  using (user_id = auth.uid() or is_family_admin(family_id));

-- groups
create policy "ver grupos" on groups for select using (is_family_member(family_id));
create policy "crear grupos" on groups for insert with check (is_family_member(family_id) and created_by = auth.uid());
create policy "admin edita grupos" on groups for update using (is_family_admin(family_id));
create policy "admin borra grupos" on groups for delete using (is_family_admin(family_id));

create policy "ver miembros de grupo" on group_members for select
  using (exists (select 1 from groups g where g.id = group_id and is_family_member(g.family_id)));
create policy "admin gestiona miembros de grupo" on group_members for all
  using (exists (select 1 from groups g where g.id = group_id and is_family_admin(g.family_id)))
  with check (exists (select 1 from groups g where g.id = group_id and is_family_admin(g.family_id)));

-- invitaciones
create policy "ver invitaciones" on invitations for select
  using (is_family_admin(family_id) or lower(email) = lower(auth.jwt()->>'email'));
create policy "admin invita" on invitations for insert
  with check (is_family_admin(family_id) and invited_by = auth.uid());
create policy "admin borra invitacion" on invitations for delete using (is_family_admin(family_id));

-- ubicaciones
create policy "ver ubicaciones permitidas" on locations for select using (can_see_location_of(user_id));
create policy "ver ultima ubicacion permitida" on last_locations for select using (can_see_location_of(user_id));
create policy "borrar mi historial" on locations for delete using (user_id = auth.uid());

-- lugares y eventos
create policy "ver lugares" on places for select using (is_family_member(family_id));
create policy "admin crea lugares" on places for insert with check (is_family_admin(family_id) and created_by = auth.uid());
create policy "admin edita lugares" on places for update using (is_family_admin(family_id));
create policy "admin borra lugares" on places for delete using (is_family_admin(family_id));
create policy "ver eventos" on events for select using (is_family_member(family_id));

-- sos
create policy "ver sos" on sos_alerts for select using (is_family_member(family_id));

-- mensajes
create policy "leer mensajes" on messages for select using (
  is_family_member(family_id) and (group_id is null or exists
    (select 1 from group_members gm where gm.group_id = messages.group_id and gm.user_id = auth.uid())));
create policy "enviar mensajes" on messages for insert with check (
  sender_id = auth.uid() and is_family_member(family_id) and (group_id is null or exists
    (select 1 from group_members gm where gm.group_id = messages.group_id and gm.user_id = auth.uid())));

-- dispositivos
create policy "ver dispositivos" on devices for select using (is_family_member(family_id));
create policy "agregar dispositivos" on devices for insert
  with check (is_family_member(family_id) and added_by = auth.uid());
create policy "admin edita dispositivos" on devices for update using (is_family_admin(family_id) or added_by = auth.uid());
create policy "admin borra dispositivos" on devices for delete using (is_family_admin(family_id) or added_by = auth.uid());
create policy "ver historial de dispositivos" on device_locations for select
  using (exists (select 1 from devices d where d.id = device_id and is_family_member(d.family_id)));
create policy "ver ultima posicion de dispositivos" on device_last_locations for select
  using (exists (select 1 from devices d where d.id = device_id and is_family_member(d.family_id)));

-- tokens push
create policy "mis tokens" on push_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- =====================================================================
-- Tiempo real
-- =====================================================================
alter publication supabase_realtime add table
  last_locations, messages, sos_alerts, events, device_last_locations, family_members, invitations;
