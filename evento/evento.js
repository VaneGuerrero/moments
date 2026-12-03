import { readCover } from '../cover.js';
import { createMomentsClient } from '../supabase-client.js';

const byId = id => document.getElementById(id);
const status = byId('status');
const take = byId('take');
const pick = byId('pick');
const more = byId('more');
const camera = byId('camera');
const files = byId('files');
const photos = byId('photos');
const viewer = byId('viewer');
const viewerImage = viewer.querySelector('img');
const supported = new Set(['image/jpeg', 'image/png', 'image/webp']);
let client;
let bucket;
let album;
let last;
let loading = false;
let busy = false;
let expiration;
let coverUrl;
const eventCover = document.querySelector('.event-cover');

function clearCover() {
  if (!coverUrl) return;
  URL.revokeObjectURL(coverUrl);
  coverUrl = undefined;
  eventCover.style.removeProperty('--event-cover');
}

async function showCover(id) {
  const file = await readCover(bucket, id);
  if (!file || album?.id !== id) return;
  coverUrl = URL.createObjectURL(file);
  eventCover.style.setProperty('--event-cover', 'url("' + coverUrl + '")');
}

function updateCount() {
  const count = photos.childElementCount;
  byId('empty').hidden = count > 0;
  byId('count').textContent = count === 1 ? '1 foto' : count + ' fotos';
}

function closeAlbum() {
  clearCover();
  if (viewer.open) viewer.close();
  for (const image of photos.querySelectorAll('img')) URL.revokeObjectURL(image.src);
  photos.replaceChildren();
  byId('count').textContent = '';
  byId('empty').hidden = true;
  more.hidden = true;
  take.disabled = pick.disabled = true;
  album = null;
  status.textContent = 'El enlace del álbum ha caducado o ya no está disponible.';
}

function checkExpiration() {
  if (!album) return;
  const remaining = Date.parse(album.guests_until) - Date.now();
  if (remaining <= 0) closeAlbum();
  else expiration = setTimeout(checkExpiration, Math.min(remaining, 2147483647));
}

async function release(id) {
  return client.rpc('moments_release_photo', { target_photo: id });
}

function makeTile(photo, url) {
  const tile = document.createElement('article');
  tile.className = 'tile';
  const open = document.createElement('button');
  open.className = 'image-button';
  open.type = 'button';
  open.setAttribute('aria-label', 'Ampliar foto');
  const img = document.createElement('img');
  img.src = url;
  img.alt = '';
  img.loading = 'lazy';
  open.append(img);
  open.addEventListener('click', () => {
    viewerImage.src = url;
    viewerImage.alt = 'Foto del álbum';
    viewer.showModal();
  });
  tile.append(open);

  if (photo.is_mine) {
    const actions = document.createElement('div');
    actions.className = 'tile-actions';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary';
    remove.textContent = 'Eliminar foto';
    remove.addEventListener('click', async () => {
      if (!confirm('¿Eliminar esta foto del álbum compartido?')) return;
      remove.disabled = true;
      status.textContent = 'Eliminando foto…';
      try {
        const { data, error } = await bucket.remove([photo.object_path]);
        if (error || !data?.length) throw error ?? new Error('Foto no eliminada');
        tile.remove();
        URL.revokeObjectURL(url);
        updateCount();
        await release(photo.id);
        status.textContent = 'Foto eliminada del álbum.';
      } catch {
        status.textContent = 'No se pudo confirmar la eliminación. Actualiza el álbum e inténtalo de nuevo.';
      } finally {
        remove.disabled = false;
      }
    });
    actions.append(remove);
    tile.append(actions);
  }
  return tile;
}

async function loadPhotos(next = false) {
  if (!album || loading) return;
  const albumId = album.id;
  loading = true;
  more.disabled = true;
  try {
    const { data, error } = await client.rpc('moments_gallery', {
      target_album: albumId,
      before_photo: next ? last?.created_at : null,
      before_id: next ? last?.id : null
    });
    if (error) throw error;
    if (album?.id !== albumId) return;
    if (!next) {
      for (const image of photos.querySelectorAll('img')) URL.revokeObjectURL(image.src);
      photos.replaceChildren();
    }
    let unavailable = 0;
    for (const photo of data) {
      const result = await bucket.download(photo.object_path);
      if (album?.id !== albumId) return;
      if (result.error || !result.data) {
        unavailable++;
        continue;
      }
      photos.append(makeTile(photo, URL.createObjectURL(result.data)));
    }
    last = data.at(-1);
    more.hidden = data.length < 30;
    updateCount();
    if (unavailable) status.textContent = 'Algunas fotos no se pudieron mostrar. Actualiza el álbum para reintentar.';
  } catch {
    status.textContent = 'No se pudieron cargar las fotos. Actualiza el álbum para reintentar.';
  } finally {
    loading = false;
    more.disabled = false;
  }
}

async function addPhotos(input) {
  const selected = Array.from(input.files);
  input.value = '';
  if (!album || !selected.length || busy) return;
  if (selected.length > 10) {
    status.textContent = 'Elige hasta 10 fotos por vez.';
    return;
  }
  const albumId = album.id;
  take.disabled = pick.disabled = busy = true;
  let saved = 0;
  let failed = 0;
  try {
    for (const [index, file] of selected.entries()) {
      if (!album) break;
      status.textContent = 'Subiendo foto ' + (index + 1) + ' de ' + selected.length + '…';
      let reservation;
      try {
        if (!supported.has(file.type) || !file.size || file.size > 15728640) throw new Error('Formato o tamaño');
        const bitmap = await createImageBitmap(file);
        bitmap.close();
        const { data, error } = await client.rpc('moments_reserve_photo', {
          target_album: albumId, filename: Array.from(file.name || 'foto').slice(0, 255).join(''),
          photo_type: file.type, photo_bytes: file.size
        }).single();
        if (error) throw error;
        reservation = data;
        const result = await bucket.upload(data.object_path, file, { contentType: file.type, upsert: false, cacheControl: '0' });
        if (result.error) throw result.error;
        saved++;
      } catch {
        failed++;
        if (reservation) await release(reservation.id);
      }
    }
    if (album) {
      status.textContent = [
        saved ? (saved === 1 ? 'Se añadió 1 foto al álbum.' : 'Se añadieron ' + saved + ' fotos al álbum.') : '',
        failed ? 'Algunas fotos no se pudieron subir. Usa JPG, PNG o WebP de hasta 15 MB y comprueba la conexión.' : ''
      ].filter(Boolean).join(' ');
      await loadPhotos();
    }
  } finally {
    busy = false;
    take.disabled = pick.disabled = !album;
  }
}

take.addEventListener('click', () => camera.click());
pick.addEventListener('click', () => files.click());
more.addEventListener('click', () => void loadPhotos(true));
camera.addEventListener('change', () => void addPhotos(camera));
files.addEventListener('change', () => void addPhotos(files));
byId('view-album').addEventListener('click', () => {
  byId('album').focus({ preventScroll: true });
  byId('album').scrollIntoView();
  void loadPhotos();
});
viewer.addEventListener('close', () => viewerImage.removeAttribute('src'));

async function start() {
  const token = location.hash.slice(1);
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token)) {
    byId('event-title').textContent = 'Álbum de invitados';
    status.textContent = 'Abre el enlace que te compartió la persona organizadora.';
    byId('empty').hidden = true;
    return;
  }
  client = createMomentsClient('moments-guest-session');
  bucket = client.storage.from('album-originals');
  const { data: { session }, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session) {
    const { error } = await client.auth.signInAnonymously();
    if (error) throw error;
  }
  const { data, error } = await client.rpc('moments_join', { invite_code: token }).maybeSingle();
  if (error) throw error;
  if (!data) {
    byId('event-title').textContent = 'Álbum cerrado';
    closeAlbum();
    return;
  }
  album = data;
  byId('event-title').textContent = data.title;
  byId('event-message').textContent = data.description;
  byId('event-date').textContent = data.event_date
    ? new Intl.DateTimeFormat('es', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(data.event_date + 'T12:00:00Z'))
    : '';
  checkExpiration();
  await Promise.all([loadPhotos(), showCover(data.id)]);
  take.disabled = pick.disabled = !album;
}

window.addEventListener('pagehide', event => { if (!event.persisted) clearCover(); });

window.addEventListener('hashchange', () => {
  clearTimeout(expiration);
  location.reload();
});
start().catch(() => {
  byId('event-title').textContent = 'Álbum de invitados';
  status.textContent = 'No se pudo conectar al álbum. Comprueba el enlace e inténtalo de nuevo.';
});
