begin;

create table public.albums (
    id uuid primary key default gen_random_uuid(),
    owner_id uuid not null default auth.uid() references auth.users (id) on delete restrict,
    title text not null check (char_length(btrim(title)) between 1 and 100),
    event_date date,
    description text not null default '' check (char_length(description) <= 500),
    guests_until timestamptz not null check (isfinite(guests_until)),
    -- Store the deadline independently of the connection time zone.
    download_until timestamptz generated always as (
        ((guests_until at time zone 'UTC') + interval '30 days') at time zone 'UTC'
    ) stored,
    created_at timestamptz not null default now()
);

create index albums_owner_created_idx on public.albums (owner_id, created_at desc);
create index albums_download_until_idx on public.albums (download_until);

create table public.album_photos (
    id uuid primary key default gen_random_uuid(),
    album_id uuid not null references public.albums (id) on delete restrict,
    original_name text not null check (char_length(original_name) between 1 and 255),
    mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
    size_bytes integer not null check (size_bytes between 1 and 15728640),
    object_path text generated always as (album_id::text || '/' || id::text) stored unique,
    created_at timestamptz not null default now()
);

create index album_photos_album_created_idx on public.album_photos (album_id, created_at, id);

alter table public.albums enable row level security;
alter table public.album_photos enable row level security;

revoke all on public.albums, public.album_photos from anon, authenticated;
grant select on public.albums, public.album_photos to authenticated;
grant insert (title, event_date, description, guests_until) on public.albums to authenticated;
grant update (title, event_date, description) on public.albums to authenticated;

create policy albums_owner_select on public.albums
    for select to authenticated using (owner_id = (select auth.uid()));

create policy albums_owner_insert on public.albums
    for insert to authenticated with check (owner_id = (select auth.uid()) and guests_until > now());

create policy albums_owner_update on public.albums
    for update to authenticated
    using (owner_id = (select auth.uid()) and download_until > now())
    with check (owner_id = (select auth.uid()) and download_until > now());

create policy album_photos_owner_select on public.album_photos
    for select to authenticated using (
        exists (
            select 1 from public.albums
            where albums.id = album_photos.album_id
              and albums.owner_id = (select auth.uid())
              and albums.download_until > now()
        )
    );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('album-originals', 'album-originals', false, 15728640,
        array['image/jpeg', 'image/png', 'image/webp']);

-- The backend will authorize each upload and download.
-- This migration intentionally grants no direct Storage access to client roles.

commit;
