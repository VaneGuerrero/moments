import { createMomentsClient } from './supabase-client.js';
import { customerStorageKey, sendClientLink } from './client-auth.js';

const status = document.querySelector('#client-status');
const login = document.querySelector('#client-login');
const account = document.querySelector('#client-account');
const albums = document.querySelector('#client-albums');
const logout = document.querySelector('#client-logout');
const date = new Intl.DateTimeFormat('es', { dateStyle: 'long', timeStyle: 'short' });

async function start() {
  const client = createMomentsClient(customerStorageKey, { detectSessionInUrl: true });
  const { data: { session }, error } = await client.auth.getSession();
  if (session && !error) {
    login.hidden = true;
    account.hidden = false;
    const { data, error: albumsError } = await client.rpc('moments_client_albums');
    if (albumsError) throw albumsError;
    status.textContent = data.length ? '' : 'Tu correo aún no tiene álbumes disponibles.';
    for (const album of data) {
      const card = document.createElement('article');
      card.className = 'card-copy album-card';
      const title = document.createElement('h2');
      title.textContent = album.title;
      const until = document.createElement('p');
      until.textContent = 'Descarga disponible hasta el ' + date.format(new Date(album.download_until));
      const link = document.createElement('a');
      link.className = 'button';
      link.href = './album/?id=' + encodeURIComponent(album.id) + '&cliente=1';
      link.textContent = 'Ver y descargar álbum';
      card.append(title, until, link);
      albums.append(card);
    }
  } else {
    login.hidden = false;
    status.textContent = 'Solicita acceso con el correo al que enviaron la invitación.';
  }

  login.addEventListener('submit', async event => {
    event.preventDefault();
    const button = login.querySelector('button');
    button.disabled = true;
    try {
      await sendClientLink(login.elements.email.value.trim());
      status.textContent = 'Revisa tu correo y abre el enlace que te envíe Moments.';
    } catch {
      status.textContent = 'No se pudo enviar el enlace. Espera un momento e inténtalo otra vez.';
    } finally {
      button.disabled = false;
    }
  });

  logout.addEventListener('click', async () => {
    logout.disabled = true;
    const { error: logoutError } = await client.auth.signOut({ scope: 'local' });
    if (logoutError) {
      status.textContent = 'No se pudo cerrar la sesión. Inténtalo de nuevo.';
      logout.disabled = false;
    } else {
      location.reload();
    }
  });
}

start().catch(() => { status.textContent = 'No se pudo cargar tu acceso. Recarga para reintentar.'; });
