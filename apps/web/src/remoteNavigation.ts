/** Lets a TV remote's arrows move between controls. */
export function enableRemoteNavigation(): void {
  window.addEventListener('keydown', (event) => {
    // The player uses the arrows for seeking.
    if (document.querySelector('.player')) return;
    const isVertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    const isHorizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
    // In a text box, left and right still move the cursor.
    if (!isVertical && !(isHorizontal && !(document.activeElement instanceof HTMLInputElement))) return;
    const controls = Array.from(document.querySelectorAll<HTMLElement>('input, button:not(:disabled)'));
    if (controls.length === 0) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
    const currentIndex = controls.indexOf(document.activeElement as HTMLElement);
    const nextIndex = currentIndex < 0 ? 0 : Math.min(controls.length - 1, Math.max(0, currentIndex + step));
    controls[nextIndex]?.focus();
  });
}
