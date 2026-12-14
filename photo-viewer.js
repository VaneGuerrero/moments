export function createPhotoViewer(dialog) {
  const image = dialog.querySelector('img');
  const video = document.createElement('video');
  video.controls = video.playsInline = video.hidden = true;
  image.after(video);
  video.addEventListener('error', () => {
    if (!video.hidden) status.textContent = 'Este navegador no puede reproducir el video. Prueba en otro dispositivo.';
  });
  const previous = dialog.querySelector('[data-viewer-step="-1"]');
  const next = dialog.querySelector('[data-viewer-step="1"]');
  const position = dialog.querySelector('[data-viewer-position]');
  const status = dialog.querySelector('[data-viewer-status]');
  const download = dialog.querySelector('#download-preview');
  let session;
  let revision = 0;
  let currentPhoto;

  function clearPhoto() {
    if (!video.hidden) {
      video.pause();
      video.hidden = true;
      video.removeAttribute('src');
      video.load();
    }
    image.removeAttribute('src');
    image.hidden = true;
    if (download) {
      download.removeAttribute('href');
      download.hidden = true;
    }
    currentPhoto?.release?.();
    currentPhoto = undefined;
  }

  async function show(index) {
    if (!session || index < 0 || index >= session.count) return;
    const currentRevision = ++revision;
    session.index = index;
    previous.disabled = index === 0;
    next.disabled = index === session.count - 1;
    position.textContent = (index + 1) + ' / ' + session.count;
    clearPhoto();
    status.textContent = 'Cargando archivo…';
    try {
      const photo = await session.load(index);
      if (currentRevision !== revision || !dialog.open) {
        photo.release?.();
        return;
      }
      currentPhoto = photo;
      if (photo.video) {
        video.hidden = false;
        video.src = photo.url;
      } else {
        image.src = photo.url;
        image.alt = photo.alt ?? ('Foto ' + (index + 1) + ' del álbum');
        image.hidden = false;
      }
      if (download && photo.name) {
        download.href = photo.url;
        download.download = photo.name;
        download.hidden = false;
      }
      status.textContent = '';
    } catch {
      if (currentRevision === revision && dialog.open) {
        status.textContent = 'No se pudo cargar este archivo.';
      }
    }
  }

  function move(step) {
    if (session) void show(session.index + step);
  }

  previous.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  dialog.addEventListener('keydown', event => {
    if (event.target === video) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    move(event.key === 'ArrowLeft' ? -1 : 1);
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    revision++;
    session = undefined;
    clearPhoto();
  });

  return {
    open(index, count, load) {
      if (!count || index < 0 || index >= count) return;
      session = { index, count, load };
      if (!dialog.open) dialog.showModal();
      void show(index);
    }
  };
}
