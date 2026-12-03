import { getAlbum, saveAlbum, updateAlbum } from '../storage.js?demo';
import { event } from './event.js';

const byId = id => document.getElementById(id);
const status = byId('status');
const photos = byId('photos');
const camera = byId('camera');
const files = byId('files');
const take = byId('take');
const pick = byId('pick');
const viewer = byId('viewer');
const viewerImage = viewer.querySelector('img');
const photoUrls = [];
let viewerUrl;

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
  byId('count').textContent = images.length === 1 ? '1 foto' : images.length + ' fotos';
  images.forEach(({ file, src, alt }, index) => {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = 'tile image-button';
    tile.setAttribute('aria-label', 'Ampliar foto ' + (index + 1));
    const thumbnail = document.createElement('img');
    const url = file ? URL.createObjectURL(file) : src;
    if (file) photoUrls.push(url);
    thumbnail.src = url;
    thumbnail.alt = '';
    thumbnail.loading = 'lazy';
    tile.append(thumbnail);
    tile.addEventListener('click', () => {
      viewerUrl = file ? URL.createObjectURL(file) : undefined;
      viewerImage.src = viewerUrl ?? src;
      viewerImage.alt = alt ?? ('Foto ' + (index + 1) + ' del álbum');
      viewer.showModal();
    });
    photos.append(tile);
  });
}

viewer.addEventListener('close', () => {
  viewerImage.removeAttribute('src');
  if (viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = undefined;
});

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
    status.textContent = 'Elige hasta 20 fotos por vez.';
    return;
  }
  take.disabled = pick.disabled = true;
  status.textContent = 'Guardando fotos…';
  let rejected = 0;
  const added = [];
  try {
    await albumReady;
    for (const file of selected) {
      if (!file.size || file.size > 15 * 1024 * 1024) {
        rejected++;
        continue;
      }
      try {
        const bitmap = await createImageBitmap(file);
        bitmap.close();
        added.push({ id: crypto.randomUUID(), file });
      } catch {
        rejected++;
      }
    }
    if (added.length) {
      await updateAlbum(event.id, album => ({ ...album, photos: [...album.photos, ...added] }));
      render(await getAlbum(event.id));
      status.textContent = added.length === 1 ? 'Se añadió 1 foto al álbum.' : 'Se añadieron ' + added.length + ' fotos al álbum.';
    } else {
      status.textContent = '';
    }
    if (rejected) {
      status.textContent += ' ' + rejected + ' fotos no se pudieron abrir o superaban los 15 MB. Prueba con JPG, PNG o WebP.';
    }
  } catch {
    status.textContent = 'No se pudieron guardar las fotos. Comprueba el espacio disponible e inténtalo de nuevo.';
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
