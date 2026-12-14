import { preview, validateMedia, formats, accepted } from '../media.js';
import { createPhotoViewer } from '../photo-viewer.js';
import { getAlbum, saveAlbum, updateAlbum } from '../storage.js?demo';
import { event } from './event.js';

const byId = id => document.getElementById(id);
const status = byId('status');
const photos = byId('photos');
const camera = byId('camera');
const files = byId('files');
files.accept = accepted + ',image/heic,image/heif,.heic,.heif';
const take = byId('take');
const pick = byId('pick');
const viewer = createPhotoViewer(byId('viewer'));
const photoUrls = [];

byId('event-title').textContent = event.name;
byId('event-type').textContent = event.type;
byId('event-message').textContent = event.message;
byId('event-date').textContent = new Intl.DateTimeFormat('es', {
  dateStyle: 'long', timeZone: 'UTC'
}).format(new Date(event.date + 'T12:00:00Z'));
document.querySelector('.event-cover').style.setProperty('--event-cover', 'url("' + event.cover + '")');

function render(album) {
  photos.replaceChildren();
  photoUrls.splice(0).forEach(url => URL.revokeObjectURL(url));
  const images = [...event.samplePhotos, ...(album?.photos ?? [])];
  byId('count').textContent = images.length === 1 ? '1 archivo' : images.length + ' archivos';
  images.forEach(({ file, src, alt }, index) => {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'tile image-button';
    tile.setAttribute('aria-label', (file?.type.startsWith('video/') ? 'Reproducir video ' : 'Ampliar foto ') + (index + 1));
    const video = file?.type.startsWith('video/');
    const url = file ? URL.createObjectURL(file) : src;
    if (file) photoUrls.push(url);
    tile.append(preview(url, video));
    tile.addEventListener('click', () => viewer.open(index, images.length, position => {
      const photo = images[position];
      if (!photo.file) return { url: photo.src, alt: photo.alt };
      const url = URL.createObjectURL(photo.file);
      return { url, video: photo.file.type.startsWith('video/'), release: () => URL.revokeObjectURL(url) };
    }));
    photos.append(tile);
  });
}

const albumReady = getAlbum(event.id).then(async album => {
  if (album) return album;
  const initial = { id: event.id, title: event.name, date: event.date, description: event.message, createdAt: Date.now(), photos: [] };
  // add rejects if another tab initialized the album first.
  try {
    await saveAlbum(initial, { createOnly: true });
    return initial;
  } catch (error) {
    if (error?.name === 'ConstraintError') return getAlbum(event.id);
    throw error;
  }
});

take.addEventListener('click', () => camera.click());
pick.addEventListener('click', () => files.click());

async function addPhotos(input) {
  const selected = Array.from(input.files);
  input.value = '';
  if (!selected.length) return;
  if (selected.length > 20) {
    status.textContent = 'Elige hasta 20 archivos por vez.';
    return;
  }
  take.disabled = pick.disabled = true;
  status.textContent = 'Guardando archivos…';
  let rejected = 0;
  const added = [];
  try {
    await albumReady;
    for (const original of selected) {
      try {
        const file = await validateMedia(original, true);
        added.push({ id: crypto.randomUUID(), file });
      } catch {
        rejected++;
      }
    }
    if (added.length) {
      await updateAlbum(event.id, album => ({ ...album, photos: [...album.photos, ...added] }));
      render(await getAlbum(event.id));
      status.textContent = added.length === 1 ? 'Se añadió 1 archivo al álbum.' : 'Se añadieron ' + added.length + ' archivos al álbum.';
    } else {
      status.textContent = '';
    }
    if (rejected) {
      status.textContent += ' ' + rejected + ' archivos rechazados. ' + formats;
    }
  } catch {
    status.textContent = 'No se pudieron guardar los archivos. Comprueba el espacio disponible e inténtalo de nuevo.';
  } finally {
    take.disabled = pick.disabled = false;
  }
}

for (const input of [camera, files]) {
  input.addEventListener('change', () => void addPhotos(input));
}

render();
albumReady.then(render).catch(() => {
  status.textContent = 'No se pudo acceder al almacenamiento de este navegador.';
});
