import { inviteClient } from './client-auth.js';
import { createMomentsClient } from './supabase-client.js';
import { coverFormats, prepareCover, saveCover } from './cover.js';

const status = document.querySelector('#status');
const login = document.querySelector('#login');
const account = document.querySelector('#account');
const create = document.querySelector('#create');
const logout = document.querySelector('#logout');
const albums = document.querySelector('#albums');
const dateTime = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
const fields = 'id,title,event_date,description,guests_until,download_until';

document.querySelector('#timezone').textContent = dateTime.resolvedOptions().timeZone;

const clientEmailInput = create.elements.clientEmail;
const saveButton = create.querySelector('button[type="submit"]');
clientEmailInput.addEventListener('input', () => {
  saveButton.textContent = clientEmailInput.value.trim() ? 'Guardar e invitar' : 'Guardar álbum';
});
create.addEventListener('reset', () => { saveButton.textContent = 'Guardar álbum'; });

const coverInput = document.querySelector('#cover-input');
const coverPreview = document.querySelector('#cover-preview');
let coverPreviewUrl;

function clearCoverPreview() {
  if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
  coverPreviewUrl = undefined;
  coverPreview.removeAttribute('src');
  coverPreview.hidden = true;
}

coverInput.addEventListener('change', () => {
  clearCoverPreview();
  const file = coverInput.files[0];
  if (!file) return;
  coverPreviewUrl = URL.createObjectURL(file);
  coverPreview.src = coverPreviewUrl;
  coverPreview.hidden = false;
});

function coverEditor(album, client) {
  const editor = document.createElement('div');
  const choose = document.createElement('button');
  choose.type = 'button';
  choose.className = 'secondary';
  choose.textContent = 'Cambiar portada';
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = coverFormats;
  input.hidden = true;
  const notice = document.createElement('p');
  notice.setAttribute('role', 'status');
  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    choose.disabled = true;
    notice.textContent = 'Guardando portada…';
    try {
      const photo = await prepareCover(file);
      await saveCover(client, album.id, photo);
      notice.textContent = 'Portada actualizada.';
    } catch (error) {
      notice.textContent = error instanceof Error ? error.message : 'No se pudo guardar la portada. Inténtalo de nuevo.';
    } finally {
      choose.disabled = false;
    }
  });
  editor.append(choose, input, notice);
  return editor;
}

function albumDeleteButton(album, client, card) {
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'secondary danger';
  remove.textContent = album.deleting_at ? 'Continuar eliminación' : 'Eliminar álbum';
  const notice = document.createElement('p');
  notice.className = 'album-delete-status';
  notice.setAttribute('role', 'status');
  if (album.deleting_at) notice.textContent = 'El enlace de invitados está cerrado. La eliminación aún no ha terminado.';
  remove.addEventListener('click', async () => {
    if (!confirm('¿Eliminar «' + album.title + '»? Se borrarán la portada y todas las fotos y los videos del álbum. Esta acción es permanente.')) return;
    remove.disabled = true;
    notice.textContent = 'Eliminando álbum…';
    try {
      const { data: paths, error } = await client.rpc('moments_begin_album_delete', { target_album: album.id });
      if (error) throw error;
      const actions = remove.parentElement;
      for (const action of Array.from(actions.children)) {
        if (action !== remove && action !== notice) action.remove();
      }
      remove.textContent = 'Continuar eliminación';
      const bucket = client.storage.from('album-originals');
      for (let offset = 0; offset < paths.length; offset += 40) {
        const { error: storageError } = await bucket.remove(paths.slice(offset, offset + 40));
        if (storageError) throw storageError;
      }
      const { error: finishError } = await client.rpc('moments_finish_album_delete', { target_album: album.id });
      if (finishError) throw finishError;
      if (card.isConnected) {
        card.remove();
        if (!albums.childElementCount) albums.textContent = 'Todavía no tienes álbumes guardados.';
        status.textContent = 'Álbum eliminado.';
      }
    } catch (error) {
      notice.textContent = error?.code === 'PGRST202'
        ? 'Primero activa la migración de eliminación en Supabase.'
        : 'No se pudo completar la eliminación. Puedes volver a intentarlo.';
    } finally {
      remove.disabled = false;
    }
  });
  return [remove, notice];
}

function clientInvitation(album, client) {
  const form = document.createElement('form');
  form.className = 'stack client-invite';
  const label = document.createElement('label');
  label.textContent = 'Correo del cliente';
  const email = document.createElement('input');
  email.type = 'email';
  email.maxLength = 254;
  email.required = true;
  label.append(email);
  const send = document.createElement('button');
  send.type = 'submit';
  send.className = 'secondary';
  send.textContent = 'Invitar al cliente';
  const notice = document.createElement('p');
  notice.className = 'album-delete-status';
  notice.setAttribute('role', 'status');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    send.disabled = true;
    notice.textContent = 'Preparando invitación…';
    try {
      notice.textContent = await inviteClient(client, album.id, email.value.trim());
    } catch {
      notice.textContent = 'No se pudo completar la invitación. Inténtalo de nuevo.';
    } finally {
      send.disabled = false;
    }
  });
  const hint = document.createElement('small');
  hint.textContent = 'Si cambias el correo, se sustituye el acceso anterior.';
  form.append(label, hint, send, notice);
  return form;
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
  if (!album.deleting_at && Date.parse(album.download_until) > Date.now()) {
    const view = document.createElement('a');
    view.className = 'button';
    view.textContent = 'Ver este álbum';
    view.href = './album/?id=' + encodeURIComponent(album.id);
    actions.append(view, coverEditor(album, client), clientInvitation(album, client));
  }
  if (!album.deleting_at && Date.parse(album.guests_until) > Date.now()) {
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
  actions.append(...albumDeleteButton(album, client, card));
  card.append(actions);
  return card;
}

async function start() {
  const client = createMomentsClient('moments-organizer-session');
  let owner = null;
  let revision = 0;

  async function refresh(nextOwner) {
    const currentRevision = ++revision;
    owner = nextOwner;
    login.hidden = Boolean(owner);
    account.hidden = !owner;
    albums.replaceChildren();
    document.querySelector('#email').textContent = owner?.email ?? '';
    if (!owner) {
      create.reset();
      clearCoverPreview();
      status.textContent = '';
      return;
    }
    const { data, error } = await client.from('albums').select('*').eq('owner_id', owner.id).order('created_at', { ascending: false });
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
    const { title, date, description, closes, clientEmail } = create.elements;
    const email = clientEmail.value.trim();
    const closeDate = new Date(closes.value);
    if (!title.value.trim() || !(closeDate.getTime() > Date.now())) {
      status.textContent = 'Escribe un nombre y elige una fecha de cierre futura.';
      return;
    }
    button.disabled = true;
    coverInput.disabled = true;
    status.textContent = 'Guardando…';
    try {
      const selected = coverInput.files[0];
      let cover;
      if (selected) {
        try {
          cover = await prepareCover(selected);
        } catch (error) {
          status.textContent = error.message;
          return;
        }
      }
      if (owner?.id !== ownerId) return;
      const { data, error } = await client.from('albums').insert({
        title: title.value.trim(),
        event_date: date.value || null,
        description: description.value.trim(),
        guests_until: closeDate.toISOString()
      }).select(fields).single();
      if (error) throw error;
      if (owner?.id !== ownerId) return;
      create.reset();
      clearCoverPreview();
      if (!albums.childElementCount) albums.replaceChildren();
      const card = showAlbum(data, client);
      card.open = true;
      albums.prepend(card);
      let savedMessage = 'Álbum guardado.';
      if (cover) {
        status.textContent = 'Álbum guardado. Subiendo portada…';
        try {
          await saveCover(client, data.id, cover);
          savedMessage = 'Álbum y portada guardados.';
        } catch {
          savedMessage = 'El álbum se guardó. Puedes reintentar la imagen con Cambiar portada.';
        }
      }
      if (owner?.id !== ownerId) return;
      status.textContent = savedMessage;
      if (email) {
        try {
          const outcome = await inviteClient(client, data.id, email);
          if (owner?.id === ownerId) status.textContent = savedMessage + ' ' + outcome;
        } catch {
          if (owner?.id === ownerId) status.textContent = savedMessage + ' Puedes reintentar el envío desde Invitar al cliente.';
        }
      }
    } catch {
      if (owner?.id === ownerId) status.textContent = 'No se pudo guardar el álbum. Inténtalo de nuevo.';
    } finally {
      button.disabled = false;
      coverInput.disabled = false;
    }
  });

  const { data, error } = await client.auth.getSession();
  await refresh(error ? null : data.session?.user);
}

start().catch(() => {
  status.textContent = 'No se pudo conectar con Supabase. Recarga para reintentar.';
});

