const videoTypes = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
export const accepted = 'image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm';
export const formats = 'JPG, PNG o WebP hasta 15 MB. MP4, MOV o WebM hasta 50 MB.';

export async function validateMedia(original, demo = false) {
  const ext = original.name.split('.').pop().toLowerCase();
  const fallback = !original.type || original.type === 'application/octet-stream';
  const file = fallback && Object.hasOwn(videoTypes, ext)
    ? new File([original], original.name, { type: videoTypes[ext] }) : original;
  const video = Object.values(videoTypes).includes(file.type);
  if (!file.size || file.size > (video ? 50 : 15) * 1024 * 1024) throw new Error(formats);
  if (!video) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) &&
        !(demo && ['image/heic','image/heif'].includes(file.type))) throw new Error(formats);
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    return file;
  }
  const header = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const box = String.fromCharCode(...header.slice(4, 8));
  const webm = header.length >= 4 && new DataView(header.buffer).getUint32(0) === 0x1a45dfa3;
  if (file.type === 'video/webm' ? !webm : !['ftyp','wide','mdat','moov','free'].includes(box)) {
    throw new Error(formats);
  }
  // Accept original phone videos even when this browser lacks their codec.
  return file;
}

export function preview(url, video, alt = '') {
  const node = document.createElement(video ? 'video' : 'img');
  if (video) {
    node.muted = node.playsInline = true;
    node.preload = 'metadata';
    node.tabIndex = -1;
  } else {
    node.alt = alt;
    node.loading = 'lazy';
  }
  node.src = url;
  return node;
}
