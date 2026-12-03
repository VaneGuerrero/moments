const status = document.querySelector('#status');
const login = document.querySelector('#login');
const account = document.querySelector('#account');
const create = document.querySelector('#create');
const logout = document.querySelector('#logout');
const albums = document.querySelector('#albums');
const dateTime = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
const fields = 'id,title,event_date,description,guests_until,download_until';

document.querySelector('#timezone').textContent = dateTime.resolvedOptions().timeZone;

function showAlbum(album) {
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
  return card;
}

async function start() {
  const client = window.supabase.createClient(
    'https://telwoyauxllovckgvvye.supabase.co',
    'sb_publishable_8kj-0vlxEIdwNgdB3KPrVQ_b3oAa-8p',
    { auth: { storageKey: 'moments-organizer-session', detectSessionInUrl: false } }
  );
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
    if (data.length) albums.replaceChildren(...data.map(showAlbum));
    else albums.textContent = 'Todavía no tienes álbumes guardados.';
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
      const card = showAlbum(data);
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
