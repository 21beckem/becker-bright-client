/** Center focus within each scrolling container; expose headings and padding at its edges. */
export function focusAndScroll(element: HTMLElement, options: { behavior?: ScrollBehavior } = {}): void {
  element.focus({ preventScroll: true });
  if (element.closest('.sidebar, .player, [role="dialog"]')) return;
  const root = document.scrollingElement as HTMLElement;
  for (let container = element.parentElement; container; container = container.parentElement) {
    const isRoot = container === root;
    const style = getComputedStyle(container);
    const horizontal = container.scrollWidth > container.clientWidth && (isRoot || /auto|scroll/.test(style.overflowX));
    const vertical = container.scrollHeight > container.clientHeight && (isRoot || /auto|scroll/.test(style.overflowY));
    if (!horizontal && !vertical) continue;
    const box = element.getBoundingClientRect();
    const viewport = isRoot ? { left: 0, top: 0, width: innerWidth, height: innerHeight } : container.getBoundingClientRect();
    const peers = Array.from(container.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'))
      .filter((peer) => !peer.closest('.sidebar, .player, [role="dialog"]') && peer.getClientRects().length);
    const bounds = peers.map((peer) => peer.getBoundingClientRect());
    let left = container.scrollLeft;
    let top = container.scrollTop;
    if (horizontal) left = !bounds.some((peer) => peer.right <= box.left - 1) ? 0
      : !bounds.some((peer) => peer.left >= box.right + 1) ? container.scrollWidth
      : left + box.left + box.width / 2 - viewport.left - viewport.width / 2;
    if (vertical) top = !bounds.some((peer) => peer.bottom <= box.top - 1) ? 0
      : !bounds.some((peer) => peer.top >= box.bottom + 1) ? container.scrollHeight
      : top + box.top + box.height / 2 - viewport.top - viewport.height / 2;
    container.scrollTo({ left, top, behavior: options.behavior ?? 'auto' });
  }
}
