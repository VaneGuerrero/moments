import { createPhotoViewer } from '../photo-viewer.js';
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
const photoViewer = createPhotoViewer(viewer);
const supported = new Set(['image/jpeg', 'image/png', 'image/webp']);
let client;
let bucket;
let album;
const pageSize = 30;
const tiles = new Map();
const imageQueue = [];
const removed = new Set();
let likes = new Map();
let likesAvailable = false;
let likesRevision = 0;
const pendingLikes = new Set();
let imageDownloads = 0;
let galleryRevision = 0;
let catalog = [];
let catalogComplete = false;
let visibleLimit = pageSize;
let busy = false;
let expiration;
let coverUrl;
const eventCover = document.querySelector('.event-cover');

function clearCover() {
  if (!coverUrl) return;
  URL.revokeObjectURL(coverUrl);
  coverUrl = undefined;
  eventCover.style.removeProperty('--event-cover');
  eventCover.classList.remove('has-cover');
}

async function showCover(id) {
  const file = await readCover(bucket, id);
  if (!file || album?.id !== id) return;
  coverUrl = URL.createObjectURL(file);
  eventCover.style.setProperty('--event-cover', 'url("' + coverUrl + '")');
  eventCover.classList.add('has-cover');
}

function updateCount() {
  const count = catalog.length;
  byId('empty').hidden = !catalogComplete || count > 0;
  byId('count').textContent = catalogComplete
    ? (count === 1 ? '1 foto' : count + ' fotos')
    : (count ? count + ' fotos encontradas · contando…' : 'Contando fotos…');
  more.hidden = count <= visibleLimit;
}

function discardTile(entry) {
  observer?.unobserve(entry.tile);
  if (entry.url) URL.revokeObjectURL(entry.url);
  tiles.delete(entry.photo.id);
  entry.tile.remove();
}

function closeAlbum() {
  clearCover();
  if (viewer.open) viewer.close();
  album = null;
  galleryRevision++;
  likesRevision++;
  likes.clear();
  for (const entry of tiles.values()) discardTile(entry);
  catalog = [];
  imageQueue.length = 0;
  byId('count').textContent = '';
  byId('empty').hidden = true;
  more.hidden = true;
  take.disabled = pick.disabled = true;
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

const observer = typeof IntersectionObserver === 'function'
  ? new IntersectionObserver(records => {
      for (const record of records) {
        if (!record.isIntersecting) continue;
        observer.unobserve(record.target);
        const entry = tiles.get(record.target.dataset.photoId);
        if (entry) enqueueImage(entry);
      }
    }, { rootMargin: '250px' })
  : null;

function enqueueImage(entry) {
  if (entry.url || entry.queued) return;
  entry.queued = true;
  imageQueue.push(entry);
  pumpImages();
}

function pumpImages() {
  while (album && imageDownloads < 3 && imageQueue.length) {
    const entry = imageQueue.shift();
    if (tiles.get(entry.photo.id) !== entry) continue;
    imageDownloads++;
    void loadImage(entry).finally(() => {
      entry.queued = false;
      imageDownloads--;
      pumpImages();
    });
  }
}

async function loadImage(entry) {
  try {
    const { data, error } = await bucket.download(entry.photo.object_path);
    if (tiles.get(entry.photo.id) !== entry) return;
    if (error || !data) throw error ?? new Error('Foto no disponible');
    entry.url = URL.createObjectURL(data);
    entry.image.src = entry.url;
    entry.open.replaceChildren(entry.image);
    entry.open.setAttribute('aria-label', 'Ampliar foto');
    entry.open.disabled = false;
  } catch {
    if (tiles.get(entry.photo.id) !== entry) return;
    entry.open.textContent = 'Reintentar foto';
    entry.open.setAttribute('aria-label', 'Reintentar cargar foto');
    entry.open.disabled = false;
  }
}

function updateLikeButton(entry) {
  const vote = likes.get(entry.photo.id);
  const liked = vote?.liked ?? false;
  const count = vote?.like_count ?? 0;
  const button = entry.likeButton;
  button.hidden = !likesAvailable;
  button.disabled = pendingLikes.has(entry.photo.id);
  button.setAttribute('aria-pressed', String(liked));
  button.setAttribute('aria-label', 'Me gusta · ' + count);
  button.textContent = (liked ? '♥ ' : '♡ ') + count;
}

async function refreshLikes(albumId) {
  const revision = ++likesRevision;
  try {
    const { data, error } = await client.rpc('moments_gallery_likes', { target_album: albumId });
    if (error || revision !== likesRevision || album?.id !== albumId) return;
    if (!pendingLikes.size) likes = new Map(data.map(vote => [vote.photo_id, vote]));
    likesAvailable = true;
    for (const entry of tiles.values()) updateLikeButton(entry);
  } catch {
    // The gallery is still available if reactions could not be loaded.
  }
}

async function toggleLike(photoId) {
  if (!album || pendingLikes.has(photoId)) return;
  likesRevision++;
  pendingLikes.add(photoId);
  updateLikeButton(tiles.get(photoId));
  try {
    const { data, error } = await client.rpc('moments_set_photo_like', {
      target_photo: photoId,
      wants_like: !(likes.get(photoId)?.liked ?? false)
    }).single();
    if (error) throw error;
    if (album && !removed.has(photoId)) likes.set(photoId, data);
  } catch {
    if (album) status.textContent = 'No se pudo guardar tu me gusta. Inténtalo de nuevo.';
  } finally {
    pendingLikes.delete(photoId);
    likesRevision++;
    const entry = tiles.get(photoId);
    if (entry) updateLikeButton(entry);
  }
}

function makeTile(photo) {
  const tile = document.createElement('article');
  tile.className = 'tile';
  tile.dataset.photoId = photo.id;
  const open = document.createElement('button');
  open.className = 'image-button';
  open.type = 'button';
  open.disabled = true;
  open.setAttribute('aria-label', 'Cargando foto');
  const img = document.createElement('img');
  img.alt = '';
  img.decoding = 'async';
  const likeButton = document.createElement('button');
  likeButton.type = 'button';
  likeButton.className = 'secondary like-button';
  const entry = { photo, tile, open, image: img, likeButton, url: null, queued: false };
  open.addEventListener('click', () => {
    if (!entry.url) {
      open.disabled = true;
      open.textContent = '';
      enqueueImage(entry);
      return;
    }
    const selection = catalog;
    photoViewer.open(selection.findIndex(item => item.id === photo.id), selection.length, async index => {
      const item = selection[index];
      const cached = tiles.get(item.id)?.url;
      if (cached) return { url: cached };
      const { data, error } = await bucket.download(item.object_path);
      if (error || !data) throw error ?? new Error('Foto no disponible');
      const url = URL.createObjectURL(data);
      return { url, release: () => URL.revokeObjectURL(url) };
    });
  });
  tile.append(open);

  const actions = document.createElement('div');
  actions.className = 'tile-actions';
  updateLikeButton(entry);
  likeButton.addEventListener('click', () => void toggleLike(photo.id));
  actions.append(likeButton);
  if (photo.is_mine) {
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
        removed.add(photo.id);
        likes.delete(photo.id);
        catalog = catalog.filter(item => item.id !== photo.id);
        const current = tiles.get(photo.id);
        if (current) discardTile(current);
        showVisible();
        await release(photo.id);
        if (album) status.textContent = 'Foto eliminada del álbum.';
      } catch {
        if (album) status.textContent = 'No se pudo confirmar la eliminación. Actualiza el álbum e inténtalo de nuevo.';
      } finally {
        remove.disabled = false;
      }
    });
    actions.append(remove);
  }
  tile.append(actions);
  return entry;
}

function showVisible() {
  const visible = catalog.slice(0, visibleLimit);
  const visibleIds = new Set(visible.map(photo => photo.id));
  for (const entry of tiles.values()) if (!visibleIds.has(entry.photo.id)) discardTile(entry);
  visible.forEach((photo, index) => {
    let entry = tiles.get(photo.id);
    const isNew = !entry;
    if (isNew) {
      entry = makeTile(photo);
      tiles.set(photo.id, entry);
    }
    if (photos.children[index] !== entry.tile) photos.insertBefore(entry.tile, photos.children[index] ?? null);
    if (isNew) {
      if (observer) observer.observe(entry.tile);
      else enqueueImage(entry);
    }
  });
  updateCount();
}

async function refreshPhotos() {
  if (!album) return;
  const revision = ++galleryRevision;
  const albumId = album.id;
  void refreshLikes(albumId);
  const collected = [];
  let cursor;
  catalogComplete = false;
  updateCount();
  try {
    do {
      const { data, error } = await client.rpc('moments_gallery', {
        target_album: albumId,
        before_photo: cursor?.created_at ?? null,
        before_id: cursor?.id ?? null
      });
      if (error) throw error;
      if (revision !== galleryRevision) return;
      collected.push(...data);
      catalogComplete = data.length < pageSize;
      cursor = data.at(-1);
      catalog = collected.filter(photo => !removed.has(photo.id));
      showVisible();
    } while (!catalogComplete);
  } catch {
    if (revision !== galleryRevision) return;
    byId('count').textContent = catalog.length + ' fotos encontradas · total sin confirmar';
    status.textContent = 'No se pudo actualizar todo el álbum. Pulsa Ver álbum para reintentar.';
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
  let capacity = 0;
  let failed = 0;
  let started = 0;

  async function uploadNext() {
    while (album?.id === albumId && started < selected.length) {
      const file = selected[started++];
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
      } catch (error) {
        if (error?.message?.includes('límite')) capacity++;
        else failed++;
        if (reservation) await release(reservation.id).catch(() => {});
      }
      if (album) status.textContent = 'Procesadas ' + (saved + capacity + failed) + ' de ' + selected.length + ' fotos…';
    }
  }

  status.textContent = 'Subiendo fotos…';
  try {
    await Promise.all([uploadNext(), uploadNext()]);
    if (album) {
      status.textContent = [
        saved ? (saved === 1 ? 'Se añadió 1 foto al álbum.' : 'Se añadieron ' + saved + ' fotos al álbum.') : '',
        capacity ? 'El álbum alcanzó su límite de fotos o almacenamiento.' : '',
        failed ? 'Algunas fotos no se pudieron subir. Usa JPG, PNG o WebP de hasta 15 MB y comprueba la conexión.' : ''
      ].filter(Boolean).join(' ');
      if (saved) void refreshPhotos();
    }
  } finally {
    busy = false;
    take.disabled = pick.disabled = !album;
  }
}

take.addEventListener('click', () => camera.click());
pick.addEventListener('click', () => files.click());
more.addEventListener('click', () => {
  visibleLimit += pageSize;
  showVisible();
});
camera.addEventListener('change', () => void addPhotos(camera));
files.addEventListener('change', () => void addPhotos(files));
byId('view-album').addEventListener('click', () => {
  byId('album').focus({ preventScroll: true });
  byId('album').scrollIntoView();
  void refreshPhotos();
});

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
  take.disabled = pick.disabled = !album;
  void refreshPhotos();
  void showCover(data.id).catch(() => {});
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
