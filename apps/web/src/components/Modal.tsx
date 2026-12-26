import { Icon } from "./Icon";
import { createUniqueId, JSX, onCleanup, onMount } from 'solid-js';
import { Portal } from 'solid-js/web';
import { isBackKey } from '../navigator';

/** A focus-contained dialog. Mount it to open; unmount it to restore focus. */
export function Modal(props: { title: string; children: JSX.Element; onCancel(): void }) {
  const titleId = createUniqueId();
  let dialog!: HTMLDivElement;
  const previousFocus = document.activeElement as HTMLElement | null;
  function handleKey(event: KeyboardEvent): void {
    if (isBackKey(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      props.onCancel();
    } else if (event.key === 'Tab') {
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]'));
      const index = controls.indexOf(document.activeElement as HTMLElement);
      event.preventDefault();
      controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
    }
  }
  onMount(() => {
    (dialog.querySelector<HTMLElement>('[data-modal-cancel]') ?? dialog.querySelector<HTMLElement>('button'))?.focus();
    document.addEventListener('keydown', handleKey, true);
    const keepFocus = (event: FocusEvent) => {
      if (!dialog.contains(event.target as Node)) dialog.querySelector<HTMLElement>('button')?.focus();
    };
    document.addEventListener('focusin', keepFocus);
    const handleBack = (event: Event) => { event.preventDefault(); props.onCancel(); };
    window.addEventListener('app-back', handleBack);
    onCleanup(() => {
      document.removeEventListener('keydown', handleKey, true);
      document.removeEventListener('focusin', keepFocus);
      window.removeEventListener('app-back', handleBack);
      if (previousFocus?.isConnected) previousFocus.focus();
    });
  });
  return <Portal>
    <div class="modal-backdrop" onClick={(event) => { if (event.target === event.currentTarget) props.onCancel(); }}>
      <div class="modal" data-light="opaque" ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{props.title}</h2>
        {props.children}
      </div>
    </div>
  </Portal>;
}

export function ConfirmModal(props: { title: string; message: string; confirmLabel: string; onCancel(): void; onConfirm(): void }) {
  return <Modal title={props.title} onCancel={props.onCancel}>
    <p>{props.message}</p>
    <div class="modal-actions">
      <button class="secondary" data-modal-cancel onClick={props.onCancel}><Icon name="xmark" /> Cancel</button>
      <button onClick={props.onConfirm}><Icon name="right-from-bracket" /> {props.confirmLabel}</button>
    </div>
  </Modal>;
}
