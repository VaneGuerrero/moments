import { createMomentsClient } from './supabase-client.js';

const status = document.querySelector('#status');
const login = document.querySelector('#login');
const account = document.querySelector('#account');
const create = document.querySelector('#create');
const logout = document.querySelector('#logout');
const albums = document.querySelector('#albums');
const dateTime = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
const fields = 'id,title,event_date,description,guests_until,download_until';

document.querySelector('#timezone').textContent = dateTime.resolvedOptions().timeZone;

const gallery = document.querySelector('#album-gallery');
const galleryTitle = document.querySelector('#gallery-title');
const galleryStatus = document.querySelector('#gallery-status');
const galleryPhotos = document.querySelector('#gallery-photos');
const galleryMore = document.querySelector('#gallery-more');
const pageSize = 12;
let galleryRevision = 0;

function clearGalleryPhotos() {
  for (const photo of galleryPhotos.querySelectorAll('img')) URL.revokeObjectURL(photo.src);
  galleryPhotos.replaceChildren();
}

gallery.addEventListener('close', () => {
  if (gallery.open) return;
  galleryRevision++;
  clearGalleryPhotos();
  galleryMore.onclick = null;
});

function openGallery(album, client) {
  clearGalleryPhotos();
  galleryTitle.textContent = album.title;
  galleryMore.hidden = true;
  gallery.showModal();
  const revision = ++galleryRevision;
  const isCurrent = () => gallery.open && revision === galleryRevision;
  let offset = 0;
  let unavailable = 0;

  async function loadPage() {
    galleryMore.disabled = true;
    galleryStatus.textContent = 'Cargando fotos…';
    try {
      const { data, error } = await client.from('album_photos')
        .select('object_path,original_name')
        .eq('album_id', album.id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) throw error;
      if (!isCurrent()) return;
      const bucket = client.storage.from('album-originals');
      for (const photo of data) {
        const { data: file, error: downloadError } = await bucket.download(photo.object_path);
        if (!isCurrent()) return;
        if (downloadError || !file) {
          unavailable++;
          continue;
        }
        const tile = document.createElement('div');
        tile.className = 'tile';
        const image = document.createElement('img');
        image.src = URL.createObjectURL(file);
        image.alt = photo.original_name;
        tile.append(image);
        galleryPhotos.append(tile);
      }
      offset += data.length;
      galleryMore.textContent = 'Ver más fotos';
      galleryMore.hidden = data.length < pageSize;
      galleryStatus.textContent = unavailable
        ? 'Algunas fotos aún no están disponibles. Puedes cerrar y volver a abrir el álbum.'
        : galleryPhotos.childElementCount ? '' : 'Todavía no hay fotos en este álbum.';
    } catch {
      if (!isCurrent()) return;
      galleryStatus.textContent = 'No se pudieron cargar las fotos.';
      galleryMore.textContent = 'Reintentar';
      galleryMore.hidden = false;
    } finally {
      if (isCurrent()) galleryMore.disabled = false;
    }
  }

  galleryMore.onclick = () => void loadPage();
  void loadPage();
}

function showAlbum(album, client) {
  const card = document.createElement('details');
  card.className = 'card-copy album-card';
  const name = document.createElement('summary');
  name.textContent = album.title;
  card.append(name);
  for (const text of [
    album.event_date && 'Fecha del evento · ' + album.event_date,
    album.description,
    'Cierre para invitados · ' + dateTime.format(new Date(album.guests_until)),
    'Fin del plazo de descarga · ' + dateTime.format(new Date(album.download_until))
  ].filter(Boolean)) {
    const line = document.createElement('p');
    line.textContent = text;
    card.append(line);
  }
  const actions = document.createElement('div');
  actions.className = 'album-actions';
  if (Date.parse(album.download_until) > Date.now()) {
    const view = document.createElement('button');
    view.type = 'button';
    view.textContent = 'Ver este álbum';
    view.addEventListener('click', () => openGallery(album, client));
    actions.append(view);
  }
  if (Date.parse(album.guests_until) > Date.now()) {
    const invite = document.createElement('button');
    invite.type = 'button';
    invite.className = 'secondary';
    invite.textContent = 'Generar enlace para invitados';
    invite.addEventListener('click', async () => {
      invite.disabled = true;
      try {
        const { data, error } = await client.rpc('moments_invite', { target_album: album.id });
        if (error || !data) throw error ?? new Error('Enlace vacío');
        const url = new URL('./evento/', location.href);
        url.hash = data;
        const label = document.createElement('label');
        label.textContent = 'Enlace para compartir';
        const input = document.createElement('input');
        input.value = url.href;
        input.readOnly = true;
        input.addEventListener('focus', () => input.select());
        label.append(input);
        invite.replaceWith(label);
        input.focus();
      } catch {
        status.textContent = 'No se pudo generar el enlace. Comprueba que el álbum sigue abierto.';
      } finally {
        invite.disabled = false;
      }
    });
    actions.append(invite);
  }
  if (actions.childElementCount) card.append(actions);
  return card;
}

async function start() {
  const client = createMomentsClient('moments-organizer-session');
  let owner = null;
  let revision = 0;

  async function refresh(nextOwner) {
    const currentRevision = ++revision;
    owner = nextOwner;
    if (!owner && gallery.open) gallery.close();
    login.hidden = Boolean(owner);
    account.hidden = !owner;
    albums.replaceChildren();
    document.querySelector('#email').textContent = owner?.email ?? '';
    if (!owner) {
      status.textContent = '';
      return;
    }
    const { data, error } = await client.from('albums').select(fields).order('created_at', { ascending: false });
    if (currentRevision !== revision) return;
    if (error) {
      status.textContent = 'No se pudieron consultar tus álbumes. Recarga para reintentar.';
      return;
    }
    status.textContent = '';
    if (data.length) albums.replaceChildren(...data.map(album => showAlbum(album, client)));
    else albums.textContent = 'Todavía no tienes álbumes guardados.';
    const destination = location.hash === '#mis-albumes'
      ? document.getElementById('mis-albumes')
      : location.hash === '#create' ? create : null;
    destination?.scrollIntoView();
  }

  login.addEventListener('submit', async event => {
    event.preventDefault();
    const button = login.querySelector('button');
    const { email, password } = login.elements;
    button.disabled = true;
    status.textContent = 'Iniciando sesión…';
    try {
      const { data, error } = await client.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
      if (error) throw error;
      login.reset();
      await refresh(data.user);
    } catch {
      status.textContent = 'No se pudo iniciar sesión. Revisa tus datos e inténtalo de nuevo.';
    } finally {
      button.disabled = false;
    }
  });

  logout.addEventListener('click', async () => {
    logout.disabled = true;
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      await refresh(null);
    } catch {
      status.textContent = 'No se pudo cerrar la sesión. Inténtalo de nuevo.';
    } finally {
      logout.disabled = false;
    }
  });

  create.addEventListener('submit', async event => {
    event.preventDefault();
    if (!owner) return;
    const ownerId = owner.id;
    const button = create.querySelector('button');
    const { title, date, description, closes } = create.elements;
    const closeDate = new Date(closes.value);
    if (!title.value.trim() || !(closeDate.getTime() > Date.now())) {
      status.textContent = 'Escribe un nombre y elige una fecha de cierre futura.';
      return;
    }
    button.disabled = true;
    status.textContent = 'Guardando…';
    try {
      const { data, error } = await client.from('albums').insert({
        title: title.value.trim(),
        event_date: date.value || null,
        description: description.value.trim(),
        guests_until: closeDate.toISOString()
      }).select(fields).single();
      if (error) throw error;
      if (owner?.id !== ownerId) return;
      create.reset();
      if (!albums.childElementCount) albums.replaceChildren();
      const card = showAlbum(data, client);
      card.open = true;
      albums.prepend(card);
      status.textContent = 'Álbum guardado.';
    } catch {
      if (owner?.id === ownerId) status.textContent = 'No se pudo guardar el álbum. Inténtalo de nuevo.';
    } finally {
      button.disabled = false;
    }
  });

  const { data, error } = await client.auth.getSession();
  await refresh(error ? null : data.session?.user);
}

start().catch(() => {
  status.textContent = 'No se pudo conectar con Supabase. Recarga para reintentar.';
});
