// One picture per address for canvases that draw an image in once it has loaded (src/world/Kit.js T.screenOwn and
// src/entities/npcs/Zz.js both show 彥霖's wallpaper). Two `new Image()` for the same file are two requests whenever
// the second asks before the first answer has been handled, and the busy boot is just such a time (#486).
// whenImage(url, fn): fn(image) once it has loaded, always after the call returns (as an onload handler would be);
// a picture that never loads never calls back. Returns the shared image.
const IMG = new Map();

export function whenImage(url, fn) {
  let im = IMG.get(url);
  if (!im) {
    im = new Image();
    im.src = url;
    IMG.set(url, im);
  }
  if (im.complete && im.naturalWidth) queueMicrotask(() => fn(im));
  else im.addEventListener('load', () => fn(im), { once: true });
  return im;
}
