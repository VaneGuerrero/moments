import { preview } from '../media.js';
import { createPhotoViewer } from '../photo-viewer.js';
import { customerStorageKey } from '../client-auth.js';
import { readCover } from '../cover.js';
import { createMomentsClient } from '../supabase-client.js';

const byId = id => document.getElementById(id);
const status = byId('status');
const zipStatus = byId('zip-status');
const zipButton = byId('zip');
const zipReady = byId('zip-ready');
const more = byId('more');
const gallery = byId('gallery');
const viewer = byId('viewer');
const photoViewer = createPhotoViewer(viewer);
const pageSize = 12;
const maxZipBytes = 250 * 1024 * 1024;
const urls = new Set();

function filename(name, fallback) {
  const clean = name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').trim().replace(/^\.+|[. ]+$/g, '');
  return clean || fallback;
}

function downloadLink(link, url, name) {
  link.href = url;
  link.download = name;
}

function remember(blob) {
  const url = URL.createObjectURL(blob);
  urls.add(url);
  return url;
}

window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  for (const url of urls) URL.revokeObjectURL(url);
});

function photoCard({ url, name, video }, index, openPhoto) {
  const tile = document.createElement('article');
  tile.className = 'tile';
  const button = document.createElement('button');
  button.className = 'image-button';
  button.type = 'button';
  button.setAttribute('aria-label', (video ? 'Reproducir video ' : 'Ampliar foto ') + (index + 1));
  button.append(preview(url, video));
  button.addEventListener('click', openPhoto);
  const actions = document.createElement('div');
  actions.className = 'photo-card-actions';
  const download = document.createElement('a');
  download.className = 'button secondary';
  download.textContent = 'Descargar archivo';
  download.setAttribute('aria-label', 'Descargar archivo ' + (index + 1));
  downloadLink(download, url, name);
  actions.append(download);
  tile.append(button, actions);
  return tile;
}

async function start() {
  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  const customerView = params.get('cliente') === '1';
  if (customerView) {
    for (const link of document.querySelectorAll('header a')) link.href = '../cliente.html';
  }
  if (!id || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    status.textContent = 'Selecciona un álbum desde Mis álbumes.';
    return;
  }
  const client = createMomentsClient(customerView ? customerStorageKey : 'moments-organizer-session');
  const { data: { session }, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session) {
    status.textContent = 'Inicia sesión desde Mis álbumes para abrir la galería.';
    return;
  }
  const { data: album, error } = await client.from('albums')
    .select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!album || album.deleting_at || Date.parse(album.download_until) <= Date.now()) {
    status.textContent = 'Este álbum ya no está disponible para tu cuenta.';
    return;
  }
  byId('album-title').textContent = album.title;
  document.title = album.title + ' · Moments';
  if (album.event_date) {
    byId('event-date').textContent = new Intl.DateTimeFormat('es', {
      dateStyle: 'long', timeZone: 'UTC'
    }).format(new Date(album.event_date + 'T12:00:00Z'));
    byId('event-date').hidden = false;
  }
  if (album.description) {
    byId('description').textContent = album.description;
    byId('description').hidden = false;
  }

  const bucket = client.storage.from('album-originals');
  const [rows, objects, cover] = await Promise.all([
    client.from('album_photos').select('object_path,original_name,size_bytes')
      .eq('album_id', id).order('created_at', { ascending: false }).order('id', { ascending: false }),
    bucket.list(id, { limit: 201 }),
    readCover(bucket, id)
  ]);
  if (rows.error || objects.error) throw rows.error ?? objects.error;
  const coverImage = byId('album-cover');
  if (cover && Date.parse(album.download_until) > Date.now()) {
    coverImage.src = remember(cover);
    coverImage.hidden = false;
  }
  const storedPaths = new Set(objects.data.map(object => id + '/' + object.name));
  const photos = rows.data.filter(photo => storedPaths.has(photo.object_path));
  const count = photos.length === 1 ? '1 archivo' : photos.length + ' archivos';
  status.textContent = photos.length ? count : 'Todavía no hay archivos en este álbum.';
  zipButton.hidden = !photos.length;
  let next = 0;
  let expired = false;

  function checkDeadline() {
    const remaining = Date.parse(album.download_until) - Date.now();
    if (remaining > 0) {
      setTimeout(checkDeadline, Math.min(remaining, 2147483647));
      return;
    }
    expired = true;
    if (viewer.open) viewer.close();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
    gallery.replaceChildren();
    coverImage.removeAttribute('src');
    coverImage.hidden = true;
    zipReady.removeAttribute('href');
    zipReady.hidden = zipButton.hidden = more.hidden = true;
    zipStatus.textContent = '';
    status.textContent = 'Terminó el plazo para consultar y descargar este álbum.';
  }
  checkDeadline();

  const downloaded = new Map();

  async function loadPhoto(index) {
    const photo = photos[index];
    const cached = downloaded.get(photo.object_path);
    if (cached) return cached;
    const request = (async () => {
      const { data, error } = await bucket.download(photo.object_path);
      if (expired || error || !data) throw error ?? new Error('Foto no disponible');
      return { url: remember(data), video: data.type.startsWith('video/'), name: filename(photo.original_name, 'foto-' + (index + 1)) };
    })();
    downloaded.set(photo.object_path, request);
    try {
      return await request;
    } catch (error) {
      downloaded.delete(photo.object_path);
      throw error;
    }
  }

  async function loadPage() {
    if (expired) return;
    more.disabled = true;
    const end = Math.min(next + pageSize, photos.length);
    try {
      while (next < end) {
        const index = next;
        const photo = await loadPhoto(index);
        if (expired) return;
        gallery.append(photoCard(photo, index, () => photoViewer.open(index, photos.length, loadPhoto)));
        next++;
      }
      more.textContent = 'Ver más archivos';
      status.textContent = count;
    } catch {
      if (expired) return;
      more.textContent = 'Reintentar';
      status.textContent = 'Algunos archivos no se pudieron cargar.';
    } finally {
      more.hidden = expired || next >= photos.length;
      more.disabled = false;
    }
  }

  more.addEventListener('click', () => void loadPage());
  zipButton.addEventListener('click', async () => {
    if (expired) return;
    if (photos.reduce((bytes, photo) => bytes + photo.size_bytes, 0) > maxZipBytes) {
      zipStatus.textContent = 'El álbum supera el límite de 250 MB del ZIP en el navegador. Puedes descargar archivos individuales.';
      return;
    }
    zipButton.disabled = true;
    const previousUrl = zipReady.getAttribute('href');
    if (previousUrl) {
      URL.revokeObjectURL(previousUrl);
      urls.delete(previousUrl);
      zipReady.removeAttribute('href');
    }
    zipReady.hidden = true;
    try {
      const archive = await createZip(photos, bucket, () => expired);
      if (expired) return;
      downloadLink(zipReady, remember(archive), filename(album.title, 'moments') + '.zip');
      zipReady.hidden = false;
      zipStatus.textContent = 'El ZIP está listo para guardar.';
      zipReady.focus();
    } catch {
      if (!expired) zipStatus.textContent = 'No se pudo preparar el ZIP completo. Actualiza la página o descarga los archivos individualmente.';
    } finally {
      zipButton.disabled = false;
    }
  });
  if (photos.length) await loadPage();
}

async function createZip(photos, bucket, hasExpired) {
  const { Zip, ZipPassThrough } = window.fflate;
  const chunks = [];
  let archiveError;
  let bytes = 0;
  const zip = new Zip((error, chunk) => {
    if (error) archiveError = error;
    else chunks.push(chunk);
  });
  try {
    for (const [index, photo] of photos.entries()) {
      if (hasExpired()) throw new Error('Álbum cerrado');
      zipStatus.textContent = 'Preparando archivo ' + (index + 1) + ' de ' + photos.length + '…';
      const { data: file, error } = await bucket.download(photo.object_path);
      if (error || !file) throw error ?? new Error('Foto no disponible');
      bytes += file.size;
      if (bytes > maxZipBytes) throw new Error('Límite de tamaño');
      const name = String(index + 1).padStart(3, '0') + '-' + filename(photo.original_name, 'foto');
      const entry = new ZipPassThrough(name);
      zip.add(entry);
      entry.push(new Uint8Array(await file.arrayBuffer()), true);
      if (archiveError) throw archiveError;
    }
    zip.end();
    if (archiveError) throw archiveError;
    return new Blob(chunks, { type: 'application/zip' });
  } catch (error) {
    zip.terminate();
    throw error;
  }
}

start().catch(() => {
  status.textContent = 'No se pudo abrir el álbum. Recarga para reintentar.';
});
