export const coverFormats = 'image/jpeg,image/png,image/webp';

export async function prepareCover(file) {
  if (!coverFormats.split(',').includes(file.type) || !file.size || file.size > 15 * 1024 * 1024) {
    throw new Error('Elige una imagen JPG, PNG o WebP de hasta 15 MB.');
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('No se pudo abrir la imagen de portada.');
  }
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('No se pudo preparar la portada.');
    context.fillStyle = '#faf8f3';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    if (!photo) throw new Error('No se pudo preparar la portada.');
    return photo;
  } finally {
    bitmap.close();
  }
}

export async function saveCover(client, albumId, photo) {
  const { error } = await client.storage.from('album-originals').upload(albumId + '/cover.jpg', photo, {
    contentType: 'image/jpeg', upsert: true, cacheControl: '0'
  });
  if (error) throw error;
}

export async function readCover(bucket, albumId) {
  const { data, error } = await bucket.download(albumId + '/cover.jpg');
  return error ? null : data;
}
