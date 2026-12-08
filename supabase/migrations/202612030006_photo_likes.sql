begin;

create table moments_private.photo_likes (
    photo_id uuid not null references public.album_photos (id) on delete cascade,
    guest_id uuid not null references auth.users (id) on delete cascade,
    primary key (photo_id, guest_id)
);
alter table moments_private.photo_likes enable row level security;

create function public.moments_gallery_likes(target_album uuid)
returns table (photo_id uuid, like_count integer, liked boolean)
language sql stable security definer set search_path = ''
as $$
    select p.id, count(l.guest_id)::integer,
           coalesce(bool_or(l.guest_id = auth.uid()), false)
    from public.album_photos p
    join storage.objects o on o.bucket_id = 'album-originals' and o.name = p.object_path
    left join moments_private.photo_likes l on l.photo_id = p.id
    where p.album_id = target_album and moments_private.guest_can_use(target_album)
    group by p.id;
$$;

create function public.moments_set_photo_like(target_photo uuid, wants_like boolean)
returns table (like_count integer, liked boolean)
language plpgsql security definer set search_path = ''
as $$
begin
    if wants_like is null or not exists (
        select 1
        from public.album_photos p
        join storage.objects o on o.bucket_id = 'album-originals' and o.name = p.object_path
        where p.id = target_photo and moments_private.guest_can_use(p.album_id)
    ) then
        raise exception 'Foto no disponible' using errcode = '42501';
    end if;

    if wants_like then
        insert into moments_private.photo_likes (photo_id, guest_id)
        values (target_photo, auth.uid()) on conflict do nothing;
    else
        delete from moments_private.photo_likes l
        where l.photo_id = target_photo and l.guest_id = auth.uid();
    end if;

    return query
    select count(l.guest_id)::integer, coalesce(bool_or(l.guest_id = auth.uid()), false)
    from moments_private.photo_likes l where l.photo_id = target_photo;
end;
$$;

revoke all on function public.moments_gallery_likes(uuid),
    public.moments_set_photo_like(uuid, boolean) from public, anon, authenticated;
grant execute on function public.moments_gallery_likes(uuid),
    public.moments_set_photo_like(uuid, boolean) to authenticated;

commit;
