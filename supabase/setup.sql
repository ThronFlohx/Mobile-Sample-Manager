-- Sample Hub – einmalige Einrichtung (Version 3: Posts mit Patterns) in Supabase (Dashboard → SQL Editor → einfügen → Run)
-- Legt die Tabelle für Posts, die Zugriffsregeln und den Speicher-Bucket für die Sample-Kits an.
-- Kann gefahrlos mehrfach ausgeführt werden.

-- ---------------------------------------------------------------- Posts
create table if not exists public.posts (
  id           uuid primary key,
  created_at   timestamptz not null default now(),
  author       text not null check (char_length(author) between 1 and 40),
  description  text not null default '' check (char_length(description) <= 1000),
  samples      jsonb not null default '[]'::jsonb,   -- [{ name, dur, cat, loop }]
  sample_count int not null default 0 check (sample_count >= 0),
  bytes        bigint not null default 0,
  file         text not null unique,                 -- Ordner im Bucket "kits" (= Post-ID), darin 0.msz, 1.msz …
  delete_hash  text not null,                        -- SHA-256 des Lösch-Schlüssels (nur der Uploader kennt ihn)
  pattern      jsonb                                 -- Pattern-Post: { name, f, off, bpm, bars, fw, parts } (sonst null)
);
-- Version 3: Patterns teilen (Posts ohne Samples erlaubt, wenn ein Pattern dabei ist)
alter table public.posts add column if not exists pattern jsonb;
alter table public.posts drop constraint if exists posts_sample_count_check;
alter table public.posts add constraint posts_sample_count_check check (sample_count >= 0 and (sample_count >= 1 or pattern is not null));
create index if not exists posts_pattern_fw_idx on public.posts ((pattern->>'fw'));
-- Likes (Version 3): Zähler am Post, einzelne Likes in eigener Tabelle (nicht direkt les- oder schreibbar)
alter table public.posts add column if not exists likes int not null default 0;
create index if not exists posts_likes_idx on public.posts (likes desc, created_at desc);
create index if not exists posts_created_idx on public.posts (created_at desc);

alter table public.posts enable row level security;

-- Jeder darf lesen und posten – aber nicht ändern oder fremde Posts löschen.
drop policy if exists "posts lesen" on public.posts;
create policy "posts lesen" on public.posts for select to anon, authenticated using (true);
drop policy if exists "posts erstellen" on public.posts;
create policy "posts erstellen" on public.posts for insert to anon, authenticated
  with check (created_at > now() - interval '5 minutes' and likes = 0);

-- Lösch-Hash ist nicht lesbar
revoke select on public.posts from anon, authenticated;
grant select (id, created_at, author, description, samples, sample_count, bytes, file, pattern, likes) on public.posts to anon, authenticated;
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

-- ---------------------------------------------------------------- Likes
-- liker = anonyme Kennung (HMAC des Hub-Schlüssels, 32 Hex-Zeichen). Pro Kennung ein Like je Post.
create table if not exists public.likes (
  post_id    uuid not null references public.posts(id) on delete cascade,
  liker      text not null check (liker ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now(),
  primary key (post_id, liker)
);
alter table public.likes enable row level security;   -- keine Regeln: nur über die Funktionen unten
revoke all on public.likes from anon, authenticated;

create or replace function public.like_post(pid uuid, who text, liked boolean)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if liked then
    insert into public.likes (post_id, liker) values (pid, who) on conflict do nothing;
  else
    delete from public.likes where post_id = pid and liker = who;
  end if;
  update public.posts set likes = (select count(*) from public.likes where post_id = pid) where id = pid returning likes into n;
  return n;
end $$;
revoke all on function public.like_post(uuid, text, boolean) from public;
grant execute on function public.like_post(uuid, text, boolean) to anon, authenticated;

create or replace function public.my_likes(who text, ids uuid[])
returns setof uuid language sql stable security definer set search_path = public as $$
  select post_id from public.likes where liker = who and post_id = any(ids);
$$;
revoke all on function public.my_likes(text, uuid[]) from public;
grant execute on function public.my_likes(text, uuid[]) to anon, authenticated;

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
  with check (bucket_id = 'kits' and (name like '%/%.msz' or name like '%/pattern.e2spat'));
-- Dateien dürfen nur gelöscht werden, wenn kein Post mehr darauf zeigt (also nach delete_post)
drop policy if exists "verwaiste kits loeschen" on storage.objects;
create policy "verwaiste kits loeschen" on storage.objects for delete to anon, authenticated
  using (bucket_id = 'kits' and not exists (select 1 from public.posts p where p.file = split_part(objects.name, '/', 1)));
