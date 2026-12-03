begin;

create table moments_private.organizers (
    user_id uuid primary key references auth.users (id) on delete cascade
);
alter table moments_private.organizers enable row level security;

-- Keep the existing verified staff accounts eligible to create events.
insert into moments_private.organizers (user_id)
select id from auth.users
where not is_anonymous and email_confirmed_at is not null;

create table moments_private.album_clients (
    album_id uuid primary key references public.albums (id) on delete cascade,
    email text not null,
    assigned_at timestamptz not null default now()
);
alter table moments_private.album_clients enable row level security;

create function public.moments_is_organizer()
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from moments_private.organizers o where o.user_id = auth.uid()
    );
$$;

create policy albums_staff_creation on public.albums
    as restrictive for insert to authenticated
    with check (public.moments_is_organizer());

create function public.moments_assign_client(target_album uuid, client_email text)
returns void language plpgsql security definer set search_path = ''
as $$
declare normalized text := lower(btrim(client_email));
begin
    if normalized is null or char_length(normalized) > 254
       or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
        raise exception 'Correo inválido' using errcode = '22023';
    end if;
    perform 1 from public.albums a
    where a.id = target_album and a.owner_id = auth.uid()
      and a.deleting_at is null and a.download_until > now()
    for share;
    if not found then
        raise exception 'Álbum no disponible' using errcode = '42501';
    end if;
    insert into moments_private.album_clients (album_id, email)
    values (target_album, normalized)
    on conflict (album_id) do update set email = excluded.email, assigned_at = now();
end;
$$;

create function moments_private.client_can_read_album(target_album uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from moments_private.album_clients c
        join public.albums a on a.id = c.album_id
        join auth.users u on u.id = auth.uid()
        where c.album_id = target_album and c.email = lower(u.email)
          and u.email_confirmed_at is not null and not u.is_anonymous
          and a.deleting_at is null and a.download_until > now()
    );
$$;

create function public.moments_client_albums()
returns table (id uuid, title text, event_date date, download_until timestamptz)
language sql stable security definer set search_path = ''
as $$
    select a.id, a.title, a.event_date, a.download_until
    from moments_private.album_clients c join public.albums a on a.id = c.album_id
    join auth.users u on u.id = auth.uid()
    where c.email = lower(u.email) and u.email_confirmed_at is not null
      and not u.is_anonymous and a.deleting_at is null and a.download_until > now()
    order by a.created_at desc;
$$;

create function moments_private.client_can_read_object(object_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from (select moments_private.album_id_from_object_path(object_name) as album_id) a
        where moments_private.client_can_read_album(a.album_id)
          and (object_name = a.album_id::text || '/cover.jpg' or exists (
              select 1 from public.album_photos p where p.album_id = a.album_id and p.object_path = object_name
          ))
    );
$$;

revoke all on function public.moments_is_organizer(), public.moments_assign_client(uuid, text),
    public.moments_client_albums(), moments_private.client_can_read_album(uuid),
    moments_private.client_can_read_object(text) from public, anon, authenticated;
grant execute on function public.moments_is_organizer(), public.moments_assign_client(uuid, text),
    public.moments_client_albums(), moments_private.client_can_read_album(uuid),
    moments_private.client_can_read_object(text) to authenticated;

create policy albums_client_read on public.albums
    for select to authenticated using (moments_private.client_can_read_album(id));

create policy album_photos_client_read on public.album_photos
    for select to authenticated using (moments_private.client_can_read_album(album_id));

create policy moments_client_objects_read on storage.objects
    for select to authenticated using (
        bucket_id = 'album-originals' and moments_private.client_can_read_object(name)
    );

create index album_clients_email_idx on moments_private.album_clients (email);

commit;
