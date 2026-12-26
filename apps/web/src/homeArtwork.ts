/** Await first-screen artwork, leaving the rest of a large library lazy-loaded. */
export function waitForHomeArtwork(container: HTMLElement, signal: AbortSignal): Promise<void> {
  const images = Array.from(container.querySelectorAll<HTMLImageElement>('.poster img')).filter((image) => {
    const box = image.getBoundingClientRect();
    if (box.bottom <= 0 || box.top >= innerHeight || box.right <= 0 || box.left >= innerWidth) return false;
    const row = image.closest('.media-row')?.getBoundingClientRect();
    return !row || (box.right > row.left && box.left < row.right);
  });
  return Promise.all(images.map((image) => new Promise<void>((resolve) => {
    const finish = () => {
      image.removeEventListener('load', finish);
      image.removeEventListener('error', finish);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    image.addEventListener('load', finish);
    image.addEventListener('error', finish);
    signal.addEventListener('abort', finish, { once: true });
    image.loading = 'eager';
    if (image.complete || signal.aborted) finish();
  }))).then(() => undefined);
}
