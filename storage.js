const databaseName = new URL(import.meta.url).searchParams.has('demo') ? 'moments-demo' : 'moments-local';

const database = new Promise((resolve, reject) => {
  const request = indexedDB.open(databaseName, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('albums', { keyPath: 'id' });
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function operate(mode, action) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('albums', mode);
    const request = action(transaction.objectStore('albums'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = event => reject(event.target.error ?? transaction.error);
  });
}

export const listAlbums = () => operate('readonly', store => store.getAll());
export const getAlbum = id => operate('readonly', store => store.get(id));
export function saveAlbum(album, { createOnly = false } = {}) {
  return operate('readwrite', store => createOnly ? store.add(album) : store.put(album));
}

export function updateAlbum(id, change) {
  return operate('readwrite', store => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result) store.put(change(request.result));
    };
    return request;
  });
}
