begin;

create function moments_private.can_access_cover(object_name text, write_access boolean)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1
        from public.albums a
        where a.id = case
            when split_part(object_name, '/', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
            then split_part(object_name, '/', 1)::uuid
        end
          and object_name = a.id::text || '/cover.jpg'
          and (
              (a.owner_id = auth.uid() and a.download_until > now())
              or (not write_access and moments_private.guest_can_use(a.id))
          )
    );
$$;

revoke all on function moments_private.can_access_cover(text, boolean) from public;
grant execute on function moments_private.can_access_cover(text, boolean) to authenticated;

create policy moments_cover_read on storage.objects
    for select to authenticated using (
        bucket_id = 'album-originals' and moments_private.can_access_cover(name, false)
    );

create policy moments_cover_insert on storage.objects
    for insert to authenticated with check (
        bucket_id = 'album-originals' and moments_private.can_access_cover(name, true)
    );

create policy moments_cover_replace on storage.objects
    for update to authenticated using (
        bucket_id = 'album-originals' and moments_private.can_access_cover(name, true)
    )
    with check (
        bucket_id = 'album-originals' and moments_private.can_access_cover(name, true)
    );

commit;
