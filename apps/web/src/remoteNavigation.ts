import { focusAndScroll } from './focusScroll';
import { config } from './config';
/** Moves focus to the nearest control in the direction of the pressed arrow. */
export function enableRemoteNavigation(): void {
  function focusFromArrow(element: HTMLElement): void {
    const smooth = config.arrowScrollBehavior === 'smooth' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    focusAndScroll(element, { behavior: smooth ? 'smooth' : 'auto' });
  }
  let lastContentControl: HTMLElement | undefined;
  let menuOrigin: HTMLElement | undefined;
  document.addEventListener('focusin', (event) => {
    const control = event.target as HTMLElement;
    if (control.closest('.sidebar')) {
      if (!(event.relatedTarget as HTMLElement | null)?.closest('.sidebar')) menuOrigin = lastContentControl;
    } else if (control.matches('button, input') && !control.closest('.player, [role="dialog"]')) {
      lastContentControl = control;
    }
  });

  function firstInOriginRow(origin: HTMLElement): HTMLElement {
    const row = origin.closest('.media-row, .grid, .keyboard, [data-focus-row]');
    if (!row) return origin;
    const top = origin.getBoundingClientRect().top;
    const peers = Array.from(row.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [role="slider"]:not([aria-disabled="true"])'))
      .filter((peer) => peer.getClientRects().length && (row.matches('.media-row') || Math.abs(peer.getBoundingClientRect().top - top) < 2));
    return peers.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)[0] ?? origin;
  }
  // Pointer movement and remote navigation share the browser's single focus state.
  let pointerX: number | undefined;
  let pointerY: number | undefined;
  document.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || (event.clientX === pointerX && event.clientY === pointerY)) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    const control = (event.target as Element | null)?.closest<HTMLElement>('button:not(:disabled), input:not(:disabled), [role="slider"]:not([aria-disabled="true"])');
    if (!control || control === document.activeElement || control.closest('[hidden], [inert]')) return;
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog && !dialog.contains(control)) return;
    // Do not scroll a moving pointer's target out from underneath it.
    control.focus({ preventScroll: true });
  });
  window.addEventListener('keydown', (event) => {
    const direction = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as
      Record<string, [number, number]>)[event.key];
    // With its controls hidden, the player uses the arrows for seeking.
    if (event.defaultPrevented || !direction || document.querySelector('.player:not(.overlay-open)')) return;
    const [x, y] = direction;
    const focused = document.activeElement;
    if (focused?.matches('[role="slider"]') && x !== 0) return;
    // In a text box, left and right still move the cursor.
    if (x !== 0 && focused instanceof HTMLInputElement && (x > 0 || focused.selectionStart !== 0)) return;
    const scope = document.querySelector('[role="dialog"]') ?? document;
    const controls = Array.from(scope.querySelectorAll<HTMLElement>('input:not(:disabled), button:not(:disabled), [role="slider"]:not([aria-disabled="true"])'))
      .filter((control) => control.getClientRects().length > 0 && !control.closest('[inert]'));
    event.preventDefault();
    if (!focused || !controls.includes(focused as HTMLElement)) {
      const first = controls.find((control) => !control.closest('.sidebar'));
      if (first) focusFromArrow(first);
      return;
    }

    const from = focused.getBoundingClientRect();
    const inSidebar = !!focused.closest('.sidebar');
    if (inSidebar && x > 0) {
      const origin = menuOrigin?.isConnected ? menuOrigin : lastContentControl?.isConnected ? lastContentControl : undefined;
      if (origin && controls.includes(origin)) {
        focusFromArrow(firstInOriginRow(origin));
        return;
      }
    }
    const hasContentToLeft = x < 0 && !inSidebar && controls.some((control) => {
      if (control.closest('.sidebar')) return false;
      const bounds = control.getBoundingClientRect();
      return bounds.right <= from.left + 1 && bounds.top < from.bottom && bounds.bottom > from.top;
    });
    if (x < 0 && !inSidebar && !hasContentToLeft) {
      const activeSection = controls.find((control) => control.matches('.sidebar [aria-current="page"]'));
      if (activeSection) { focusFromArrow(activeSection); return; }
    }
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
    const row = best?.closest('[data-focus-row]');
    if (y !== 0 && row && row !== focused.closest('[data-focus-row]')) {
      best = row.querySelector<HTMLElement>('[data-default-focus]') ?? best;
    }
    if (best) focusFromArrow(best);
    else focusFromArrow(focused as HTMLElement);
  });
}
