begin;

alter table public.albums add column deleting_at timestamptz;

create function moments_private.album_id_from_object_path(object_name text)
returns uuid language sql immutable set search_path = ''
as $$
    select case
        when split_part(object_name, '/', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
         and split_part(object_name, '/', 2) <> ''
        then split_part(object_name, '/', 1)::uuid
    end;
$$;

create function moments_private.owner_can_purge_object(object_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.albums a
        where a.id = moments_private.album_id_from_object_path(object_name)
          and a.owner_id = auth.uid() and a.deleting_at is not null
    );
$$;

-- Serialize uploads and cover replacements with starting/finalizing deletion.
create function moments_private.album_accepts_object_writes(object_name text)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
declare deletion_started timestamptz;
begin
    select a.deleting_at into deletion_started
    from public.albums a
    where a.id = moments_private.album_id_from_object_path(object_name)
    for share;
    return found and deletion_started is null;
end;
$$;

revoke all on function moments_private.album_id_from_object_path(text),
    moments_private.owner_can_purge_object(text),
    moments_private.album_accepts_object_writes(text) from public;

grant execute on function moments_private.owner_can_purge_object(text),
    moments_private.album_accepts_object_writes(text) to authenticated;

create policy moments_album_purge_read on storage.objects
    for select to authenticated using (
        bucket_id = 'album-originals' and moments_private.owner_can_purge_object(name)
    );

create policy moments_album_purge_delete on storage.objects
    for delete to authenticated using (
        bucket_id = 'album-originals' and moments_private.owner_can_purge_object(name)
    );

create policy moments_album_must_accept_uploads on storage.objects
    as restrictive for insert to authenticated with check (
        bucket_id <> 'album-originals' or moments_private.album_accepts_object_writes(name)
    );

create policy moments_album_must_accept_replacements on storage.objects
    as restrictive for update to authenticated
    using (bucket_id <> 'album-originals' or moments_private.album_accepts_object_writes(name))
    with check (bucket_id <> 'album-originals' or moments_private.album_accepts_object_writes(name));

create or replace function public.moments_invite(target_album uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare invite_code uuid;
begin
    if coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then
        raise exception 'Álbum no disponible' using errcode = '42501';
    end if;
    perform 1 from public.albums a where a.id = target_album
      and a.owner_id = auth.uid() and a.guests_until > now() and a.deleting_at is null
      for share;
    if not found then
        raise exception 'Álbum no disponible' using errcode = '42501';
    end if;
    insert into moments_private.invites (album_id) values (target_album)
    on conflict (album_id) do nothing;
    select i.code into invite_code from moments_private.invites i where i.album_id = target_album;
    return invite_code;
end;
$$;

create function public.moments_begin_album_delete(target_album uuid)
returns text[] language plpgsql security definer set search_path = ''
as $$
begin
    update public.albums a
    set deleting_at = coalesce(a.deleting_at, now())
    where a.id = target_album and a.owner_id = auth.uid();
    if not found then
        raise exception 'Álbum no disponible' using errcode = '42501';
    end if;

    -- Removing the invitation also revokes the existing guest memberships.
    delete from moments_private.invites i where i.album_id = target_album;

    return array(
        select o.name from storage.objects o
        where o.bucket_id = 'album-originals'
          and starts_with(o.name, target_album::text || '/')
        order by o.name
    );
end;
$$;

create function public.moments_finish_album_delete(target_album uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
    perform 1 from public.albums a where a.id = target_album
      and a.owner_id = auth.uid() and a.deleting_at is not null for update;
    if not found then
        raise exception 'Álbum no disponible' using errcode = '42501';
    end if;
    if exists (
        select 1 from storage.objects o where o.bucket_id = 'album-originals'
          and starts_with(o.name, target_album::text || '/')
    ) then
        raise exception 'Todavía quedan archivos en el álbum';
    end if;

    delete from public.album_photos p where p.album_id = target_album;
    delete from public.albums a where a.id = target_album;
end;
$$;

revoke all on function public.moments_begin_album_delete(uuid),
    public.moments_finish_album_delete(uuid) from public, anon, authenticated;
grant execute on function public.moments_begin_album_delete(uuid),
    public.moments_finish_album_delete(uuid) to authenticated;

commit;
