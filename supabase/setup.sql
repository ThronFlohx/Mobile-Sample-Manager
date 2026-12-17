-- Sample Hub – einmalige Einrichtung (Version 2: ein komprimiertes File pro Sample) in Supabase (Dashboard → SQL Editor → einfügen → Run)
-- Legt die Tabelle für Posts, die Zugriffsregeln und den Speicher-Bucket für die Sample-Kits an.
-- Kann gefahrlos mehrfach ausgeführt werden.

-- ---------------------------------------------------------------- Posts
create table if not exists public.posts (
  id           uuid primary key,
  created_at   timestamptz not null default now(),
  author       text not null check (char_length(author) between 1 and 40),
  description  text not null default '' check (char_length(description) <= 1000),
  samples      jsonb not null default '[]'::jsonb,   -- [{ name, dur, cat, loop }]
  sample_count int not null default 0 check (sample_count >= 1),
  bytes        bigint not null default 0,
  file         text not null unique,                 -- Ordner im Bucket "kits" (= Post-ID), darin 0.msz, 1.msz …
  delete_hash  text not null                         -- SHA-256 des Lösch-Schlüssels (nur der Uploader kennt ihn)
);
create index if not exists posts_created_idx on public.posts (created_at desc);

alter table public.posts enable row level security;

-- Jeder darf lesen und posten – aber nicht ändern oder fremde Posts löschen.
drop policy if exists "posts lesen" on public.posts;
create policy "posts lesen" on public.posts for select to anon, authenticated using (true);
drop policy if exists "posts erstellen" on public.posts;
create policy "posts erstellen" on public.posts for insert to anon, authenticated
  with check (created_at > now() - interval '5 minutes');

-- Lösch-Hash ist nicht lesbar
revoke select on public.posts from anon, authenticated;
grant select (id, created_at, author, description, samples, sample_count, bytes, file) on public.posts to anon, authenticated;
grant insert on public.posts to anon, authenticated;

-- Eigenen Post löschen (mit dem Schlüssel, den nur das Gerät des Uploaders kennt)
create or replace function public.delete_post(pid uuid, token text)
returns text language plpgsql security definer set search_path = public as $$
declare f text;
begin
  delete from public.posts
   where id = pid and delete_hash = encode(sha256(convert_to(token, 'UTF8')), 'hex')
  returning file into f;
  return f;
end $$;
revoke all on function public.delete_post(uuid, text) from public;
grant execute on function public.delete_post(uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------- Wach halten
-- Kostenlose Projekte pausieren nach 7 Tagen ohne Datenbank-Aktivität. Der GitHub-Workflow
-- "Sample Hub wach halten" ruft diese Funktion alle 3 Tage auf (schreibt nur einen Zeitstempel).
create table if not exists public.heartbeat (id int primary key, at timestamptz not null default now());
alter table public.heartbeat enable row level security;
create or replace function public.keepalive()
returns timestamptz language plpgsql security definer set search_path = public as $$
declare t timestamptz := now();
begin
  insert into public.heartbeat (id, at) values (1, t) on conflict (id) do update set at = excluded.at;
  return t;
end $$;
revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;

-- ---------------------------------------------------------------- Speicher
insert into storage.buckets (id, name, public, file_size_limit)
values ('kits', 'kits', true, 52428800)
on conflict (id) do update set public = true, file_size_limit = 52428800;

drop policy if exists "kits lesen" on storage.objects;
create policy "kits lesen" on storage.objects for select to anon, authenticated using (bucket_id = 'kits');
drop policy if exists "kits hochladen" on storage.objects;
create policy "kits hochladen" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'kits' and name like '%/%.msz');
-- Dateien dürfen nur gelöscht werden, wenn kein Post mehr darauf zeigt (also nach delete_post)
drop policy if exists "verwaiste kits loeschen" on storage.objects;
create policy "verwaiste kits loeschen" on storage.objects for delete to anon, authenticated
  using (bucket_id = 'kits' and not exists (select 1 from public.posts p where p.file = split_part(objects.name, '/', 1)));
