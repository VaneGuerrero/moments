import { createPhotoViewer } from './photo-viewer.js';
import { preview, validateMedia, formats, accepted } from './media.js';
import { listAlbums, getAlbum, saveAlbum, updateAlbum } from './storage.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#visor');
const viewer = createPhotoViewer(dialog);
const maximumBatch = 20;
const urls = [];
let requestedView = 0;
function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function photoImage(photo, alt) {
  const url = URL.createObjectURL(photo.file);
  urls.push(url);
  return preview(url, photo.file.type.startsWith('video/'), alt);
}

function showAlbums(albums) {
  if (location.hash !== '#locales') {
    const hero = element('section', '', 'hero');
    hero.innerHTML = '<div><h1>Tus fotos, tus recuerdos</h1><p>Crea un álbum para tu evento y reúne tus fotos favoritas en un solo lugar.</p><a class="button" href="organizador.html#create">Crear mi álbum</a></div>';
    app.append(hero);
    return;
  }
  app.append(element('h1', 'Álbumes locales'));
  if (!albums.length) {
    app.append(element('p', 'Aquí aparecerán los álbumes que crees en la prueba local.', 'empty'));
    const link = element('a', 'Crear álbum local', 'button');
    link.href = '#crear';
    app.append(link);
    return;
  }
  const grid = element('div', '', 'grid');
  for (const album of albums.sort((a, b) => b.createdAt - a.createdAt)) {
    const card = element('a', '', 'album-card');
    card.href = '#album/' + album.id;
    const cover = album.photos.find(photo => photo.id === album.coverId);
    card.append(cover ? photoImage(cover, '') : element('div', '', 'placeholder'));
    const copy = element('div', '', 'card-copy');
    copy.append(element('h3', album.title), element('small', photoCount(album)));
    card.append(copy);
    grid.append(card);
  }
  app.append(grid);
}

function photoCount(album) {
  return album.photos.length === 1 ? '1 archivo' : album.photos.length + ' archivos';
}

async function readPhotos(input) {
  const files = Array.from(input.files);
  if (files.length > maximumBatch) throw new Error('Selecciona hasta 20 archivos por vez.');
  const photos = [];
  for (const original of files) {
    let file;
    try {
      file = await validateMedia(original);
    } catch {
      throw new Error('No se pudo abrir ' + original.name + '. ' + formats);
    }
    photos.push({ id: crypto.randomUUID(), file });
  }
  return photos;
}

function showForm(album) {
  const panel = element('section', '', 'panel');
  const cancel = element('a', 'Cancelar');
  cancel.href = album ? '#album/' + album.id : '#locales';
  const heading = element('h1', album ? 'Editar álbum' : 'Crear álbum');
  const form = element('form', '', 'stack');
  form.innerHTML = `
    <label>Nombre del álbum<input name="title" maxlength="100" required placeholder="Ej. Boda de Laura y Carlos"></label>
    <label>Fecha del evento <small>Opcional</small><input type="date" name="date"></label>
    <label>Descripción <small>Opcional</small><textarea name="description" rows="3" maxlength="500"></textarea></label>
    <label>Añadir fotos y videos <small>${formats} Hasta 20 por vez.</small>
      <input type="file" name="photos" accept="${accepted}" multiple></label>
    <div role="status"></div>
    <button type="submit">${album ? 'Guardar cambios' : 'Crear álbum'}</button>
  `;
  const { title, date, description, photos } = form.elements;
  title.value = album?.title ?? '';
  date.value = album?.date ?? '';
  description.value = album?.description ?? '';
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    const status = form.querySelector('[role="status"]');
    button.disabled = true;
    status.textContent = 'Guardando…';
    const id = album?.id ?? crypto.randomUUID();
    try {
      if (!title.value.trim()) throw new Error('Escribe un nombre para el álbum.');
      const fields = { title: title.value.trim(), date: date.value, description: description.value.trim() };
      const added = await readPhotos(photos);
      if (album) {
        await updateAlbum(id, current => ({
          ...current, ...fields,
          photos: [...current.photos, ...added],
          coverId: current.coverId ?? added.find(item => item.file.type.startsWith('image/'))?.id
        }));
      } else {
        await saveAlbum({ id, ...fields, createdAt: Date.now(), photos: added, coverId: added.find(item => item.file.type.startsWith('image/'))?.id });
      }
      if (form.isConnected) location.hash = 'album/' + id;
    } catch (error) {
      status.textContent = error instanceof DOMException
        ? 'No se pudo guardar. Comprueba el espacio disponible en el navegador.'
        : error.message;
    } finally {
      button.disabled = false;
    }
  });
  panel.append(heading, form, cancel);
  app.append(panel);
}

function showAlbum(album) {
  const section = element('section', '', 'album');
  const header = element('div', '', 'section-head');
  const edit = element('a', 'Editar o añadir fotos y videos', 'button');
  edit.href = '#editar/' + album.id;
  header.append(element('h1', album.title), edit);
  section.append(header);
  if (album.date) {
    const date = new Date(album.date + 'T12:00:00Z');
    section.append(element('p', new Intl.DateTimeFormat('es', { dateStyle: 'long', timeZone: 'UTC' }).format(date)));
  }
  if (album.description) section.append(element('p', album.description));
  const cover = album.photos.find(photo => photo.id === album.coverId);
  if (cover) {
    const coverImage = photoImage(cover, 'Portada del álbum');
    coverImage.className = 'album-cover';
    section.append(coverImage);
  }
  section.append(element('p', photoCount(album), 'muted'));
  if (!album.photos.length) {
    section.append(element('p', 'Añade tus primeras fotos o videos para empezar la galería.', 'empty'));
  }
  const status = element('p');
  status.setAttribute('role', 'status');
  section.append(status);

  async function changePhoto(change, button) {
    button.disabled = true;
    try {
      await updateAlbum(album.id, change);
      if (section.isConnected) await render();
    } catch {
      status.textContent = 'No se pudo guardar el cambio. Inténtalo de nuevo.';
    } finally {
      button.disabled = false;
    }
  }

  const grid = element('div', '', 'grid');
  album.photos.forEach((photo, index) => {
    const tile = element('article', '', 'tile');
    const open = element('button', '', 'image-button');
    open.setAttribute('aria-label', 'Abrir archivo ' + (index + 1));
    const thumbnail = photoImage(photo, photo.file.name);
    thumbnail.loading = 'lazy';
    open.append(thumbnail);
    open.addEventListener('click', () => {
      viewer.open(index, album.photos.length, position => {
        const { file } = album.photos[position];
        const url = URL.createObjectURL(file);
        return { url, video: file.type.startsWith('video/'), release: () => URL.revokeObjectURL(url) };
      });
    });

    const actions = element('div', '', 'tile-actions');
    const setCover = element('button', photo.id === album.coverId ? 'Portada actual' : 'Usar de portada', 'secondary');
    setCover.hidden = photo.file.type.startsWith('video/');
    setCover.disabled = photo.id === album.coverId;
    setCover.addEventListener('click', () => changePhoto(current => (
      current.photos.some(item => item.id === photo.id) ? { ...current, coverId: photo.id } : current
    ), setCover));
    const remove = element('button', 'Quitar', 'secondary');
    remove.setAttribute('aria-label', 'Quitar archivo ' + (index + 1));
    remove.addEventListener('click', () => {
      if (!confirm('¿Quitar este archivo del álbum?')) return;
      void changePhoto(current => {
        const photos = current.photos.filter(item => item.id !== photo.id);
        const coverId = current.coverId === photo.id ? photos.find(item => item.file.type.startsWith('image/'))?.id : current.coverId;
        return { ...current, photos, coverId };
      }, remove);
    });
    actions.append(setCover, remove);
    tile.append(open, actions);
    grid.append(tile);
  });
  section.append(grid);
  app.append(section);
}

async function render() {
  const view = ++requestedView;
  const [route, id] = location.hash.slice(1).split('/');
  if (route === 'albumes') {
    location.replace('organizador.html#mis-albumes');
    return;
  }
  app.setAttribute('aria-busy', 'true');
  try {
    const albumRoute = route === 'album' || route === 'editar';
    const album = albumRoute && id ? await getAlbum(id) : undefined;
    const albums = route === 'locales' ? await listAlbums() : [];
    if (view !== requestedView) return;
    if (dialog.open) dialog.close();
    urls.splice(0).forEach(url => URL.revokeObjectURL(url));
    app.replaceChildren();
    if (route === 'crear' || (route === 'editar' && album)) showForm(album);
    else if (album) showAlbum(album);
    else if (albumRoute) app.append(element('p', 'Este álbum no está guardado en este navegador.', 'empty'));
    else showAlbums(albums);
  } catch {
    if (view === requestedView) {
      app.replaceChildren(element('p', 'No se pudo abrir el almacenamiento del navegador.', 'empty'));
    }
  } finally {
    if (view === requestedView) app.removeAttribute('aria-busy');
  }
}

window.addEventListener('hashchange', () => {
  window.scrollTo(0, 0);
  void render();
});
void render();
