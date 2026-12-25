/** Moves focus to the nearest control in the direction of the pressed arrow. */
export function enableRemoteNavigation(): void {
  window.addEventListener('keydown', (event) => {
    const direction = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as
      Record<string, [number, number]>)[event.key];
    // With its controls hidden, the player uses the arrows for seeking.
    if (!direction || document.querySelector('.player:not(.overlay-open)')) return;
    const [x, y] = direction;
    const focused = document.activeElement;
    // In a text box, left and right still move the cursor.
    if (x !== 0 && focused instanceof HTMLInputElement) return;
    const controls = Array.from(document.querySelectorAll<HTMLElement>('input, button:not(:disabled)'));
    event.preventDefault();
    if (!focused || !controls.includes(focused as HTMLElement)) return controls[0]?.focus();

    const from = focused.getBoundingClientRect();
    let best: HTMLElement | undefined;
    let bestScore = Infinity;
    for (const control of controls) {
      const to = control.getBoundingClientRect();
      const acrossX = to.left + to.width / 2 - (from.left + from.width / 2);
      const acrossY = to.top + to.height / 2 - (from.top + from.height / 2);
      // Must start beyond the focused control in the pressed direction.
      const isAhead = x > 0 ? to.left >= from.right - 1 : x < 0 ? to.right <= from.left + 1
        : y > 0 ? to.top >= from.bottom - 1 : to.bottom <= from.top + 1;
      if (!isAhead) continue;
      const score = x !== 0 ? Math.abs(acrossX) + Math.abs(acrossY) * 4 : Math.abs(acrossY) * 4 + Math.abs(acrossX);
      if (score < bestScore) { best = control; bestScore = score; }
    }
    best?.focus();
  });
}
