begin;

alter table public.album_photos
  drop constraint if exists album_photos_mime_type_check,
  drop constraint if exists album_photos_size_bytes_check,
  drop constraint if exists album_photos_media_check,
  add constraint album_photos_media_check check (
    (mime_type in ('image/jpeg','image/png','image/webp') and size_bytes between 1 and 15728640)
    or (mime_type in ('video/mp4','video/quicktime','video/webm') and size_bytes between 1 and 52428800)
  );

update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm']
where id = 'album-originals';

commit;
