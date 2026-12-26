/** Moves focus to the nearest control in the direction of the pressed arrow. */
export function enableRemoteNavigation(): void {
  window.addEventListener('keydown', (event) => {
    const direction = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as
      Record<string, [number, number]>)[event.key];
    // With its controls hidden, the player uses the arrows for seeking.
    if (event.defaultPrevented || !direction || document.querySelector('.player:not(.overlay-open)')) return;
    const [x, y] = direction;
    const focused = document.activeElement;
    // In a text box, left and right still move the cursor.
    if (x !== 0 && focused instanceof HTMLInputElement && (x > 0 || focused.selectionStart !== 0)) return;
    const scope = document.querySelector('[role="dialog"]') ?? document;
    const controls = Array.from(scope.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled)'))
      .filter((control) => control.getClientRects().length > 0 && !control.closest('[inert]'));
    event.preventDefault();
    if (!focused || !controls.includes(focused as HTMLElement)) {
      return controls.find((control) => !control.closest('.sidebar'))?.focus();
    }

    const from = focused.getBoundingClientRect();
    const inSidebar = !!focused.closest('.sidebar');
    const hasContentToLeft = x < 0 && !inSidebar && controls.some((control) => {
      if (control.closest('.sidebar')) return false;
      const bounds = control.getBoundingClientRect();
      return bounds.right <= from.left + 1 && bounds.top < from.bottom && bounds.bottom > from.top;
    });
    let best: HTMLElement | undefined;
    let bestScore = Infinity;
    let bestIsAligned = false;
    for (const control of controls) {
      const isSidebar = !!control.closest('.sidebar');
      if (y !== 0 && isSidebar !== inSidebar) continue;
      if (!inSidebar && x !== 0) {
        if (isSidebar && (x > 0 || hasContentToLeft)) continue;
        if (!isSidebar && x < 0 && !hasContentToLeft && document.querySelector('.sidebar')) continue;
      }
      const to = control.getBoundingClientRect();
      const acrossX = to.left + to.width / 2 - (from.left + from.width / 2);
      const acrossY = to.top + to.height / 2 - (from.top + from.height / 2);
      // Must start beyond the focused control in the pressed direction.
      const isAhead = x > 0 ? to.left >= from.right - 1 : x < 0 ? to.right <= from.left + 1
        : y > 0 ? to.top >= from.bottom - 1 : to.bottom <= from.top + 1;
      if (!isAhead) continue;
      // Stay in the same column/row before considering diagonal controls such as the sidebar.
      const isAligned = x !== 0 ? to.top < from.bottom && to.bottom > from.top
        : to.left < from.right && to.right > from.left;
      const score = x !== 0 ? Math.abs(acrossX) + Math.abs(acrossY) * 4 : Math.abs(acrossY) * 4 + Math.abs(acrossX);
      if ((isAligned && !bestIsAligned) || (isAligned === bestIsAligned && score < bestScore)) {
        best = control; bestScore = score; bestIsAligned = isAligned;
      }
    }
    best?.focus();
    best?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}
