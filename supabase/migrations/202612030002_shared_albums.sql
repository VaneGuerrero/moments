begin;

alter table public.album_photos add column uploader_id uuid references auth.users (id) on delete set null;
create index album_photos_uploader_idx on public.album_photos (uploader_id);

create schema if not exists moments_private;
revoke all on schema moments_private from public;

create table moments_private.invites (
    album_id uuid primary key references public.albums (id) on delete cascade,
    code uuid not null unique default gen_random_uuid()
);

create table moments_private.guests (
    album_id uuid not null references moments_private.invites (album_id) on delete cascade,
    guest_id uuid not null references auth.users (id) on delete cascade,
    primary key (album_id, guest_id)
);

-- Anonymous Auth sessions have the authenticated database role, but are guests.
create policy albums_permanent_accounts_only on public.albums
    as restrictive for all to authenticated
    using (not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false))
    with check (not coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false));

create function moments_private.guest_can_use(target_album uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from moments_private.guests g
        join public.albums a on a.id = g.album_id
        where g.album_id = target_album and g.guest_id = (select auth.uid())
          and a.guests_until > now()
    );
$$;

create function public.moments_invite(target_album uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare invite_code uuid;
begin
    if coalesce((auth.jwt()->>'is_anonymous')::boolean, false) or not exists (
        select 1 from public.albums a where a.id = target_album
          and a.owner_id = auth.uid() and a.guests_until > now()
    ) then
        raise exception 'Álbum no disponible' using errcode = '42501';
    end if;
    insert into moments_private.invites (album_id) values (target_album)
    on conflict (album_id) do nothing;
    select i.code into invite_code from moments_private.invites i where i.album_id = target_album;
    return invite_code;
end;
$$;

create function public.moments_join(invite_code uuid)
returns table (id uuid, title text, event_date date, description text, guests_until timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare target_album uuid;
begin
    if auth.uid() is null or not coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then
        raise exception 'Sesión de invitado requerida' using errcode = '42501';
    end if;
    select a.id into target_album from moments_private.invites i
    join public.albums a on a.id = i.album_id
    where i.code = invite_code and a.guests_until > now();
    if target_album is null then return; end if;
    insert into moments_private.guests (album_id, guest_id)
        values (target_album, auth.uid()) on conflict do nothing;
    return query select a.id, a.title, a.event_date, a.description, a.guests_until
        from public.albums a where a.id = target_album;
end;
$$;

create function public.moments_reserve_photo(target_album uuid, filename text, photo_type text, photo_bytes integer)
returns table (id uuid, object_path text)
language plpgsql security definer set search_path = ''
as $$
begin
    if not moments_private.guest_can_use(target_album) then
        raise exception 'Álbum no disponible' using errcode = '42501';
    end if;
    perform 1 from public.albums a where a.id = target_album for update;
    if (select count(*) from public.album_photos p where p.album_id = target_album) >= 200
       or (select coalesce(sum(p.size_bytes), 0) from public.album_photos p where p.album_id = target_album)
          + photo_bytes > 262144000 then
        raise exception 'El álbum alcanzó el límite de la prueba';
    end if;
    return query insert into public.album_photos as p
        (album_id, uploader_id, original_name, mime_type, size_bytes)
        values (target_album, auth.uid(), filename, photo_type, photo_bytes)
        returning p.id, p.object_path;
end;
$$;

create function public.moments_gallery(target_album uuid, before_photo timestamptz default null, before_id uuid default null)
returns table (id uuid, object_path text, created_at timestamptz, is_mine boolean)
language sql stable security definer set search_path = ''
as $$
    select p.id, p.object_path, p.created_at, coalesce(p.uploader_id = auth.uid(), false)
    from public.album_photos p
    join storage.objects o on o.bucket_id = 'album-originals' and o.name = p.object_path
    where p.album_id = target_album and moments_private.guest_can_use(target_album)
      and (before_photo is null or (p.created_at, p.id) < (before_photo, before_id))
    order by p.created_at desc, p.id desc
    limit 30;
$$;

create function public.moments_release_photo(target_photo uuid)
returns void language sql security definer set search_path = ''
as $$
    delete from public.album_photos p
    where p.id = target_photo and p.uploader_id = auth.uid()
      and not exists (
          select 1 from storage.objects o
          where o.bucket_id = 'album-originals' and o.name = p.object_path
      );
$$;

create function moments_private.can_access_photo(path text, write_access boolean)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.album_photos p
        join public.albums a on a.id = p.album_id
        where p.object_path = path and (
            (moments_private.guest_can_use(p.album_id)
                and (not write_access or p.uploader_id = auth.uid()))
            or (not write_access and a.owner_id = auth.uid() and a.download_until > now())
        )
    );
$$;

create policy moments_original_read on storage.objects
    for select to authenticated using (
        bucket_id = 'album-originals' and moments_private.can_access_photo(name, false)
    );

create policy moments_original_upload on storage.objects
    for insert to authenticated with check (
        bucket_id = 'album-originals' and moments_private.can_access_photo(name, true)
    );

create policy moments_original_delete on storage.objects
    for delete to authenticated using (
        bucket_id = 'album-originals' and moments_private.can_access_photo(name, true)
    );

revoke all on function moments_private.guest_can_use(uuid),
    moments_private.can_access_photo(text, boolean) from public;
grant execute on function moments_private.can_access_photo(text, boolean) to authenticated;

revoke all on function public.moments_invite(uuid), public.moments_join(uuid),
    public.moments_reserve_photo(uuid, text, text, integer), public.moments_gallery(uuid, timestamptz, uuid),
    public.moments_release_photo(uuid) from public, anon, authenticated;
grant execute on function public.moments_invite(uuid), public.moments_join(uuid),
    public.moments_reserve_photo(uuid, text, text, integer), public.moments_gallery(uuid, timestamptz, uuid),
    public.moments_release_photo(uuid) to authenticated;

commit;
