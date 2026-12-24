import { createSignal, onMount, Show } from 'solid-js';

export function ServerScreen(props: {
  initialAddress: string;
  isBusy: boolean;
  onConnect(address: string): void;
  onBack?(): void;
}) {
  const [address, setAddress] = createSignal(props.initialAddress);
  let addressInput!: HTMLInputElement;
  onMount(() => addressInput.focus());

  return (
    <form onSubmit={(event) => { event.preventDefault(); props.onConnect(address()); }}>
      <h1>Where is your server?</h1>
      <label for="server-address">Server address</label>
      <input id="server-address" ref={addressInput} value={address()} placeholder="media.example.com"
        autocapitalize="off" autocomplete="off" spellcheck={false}
        onInput={(event) => setAddress(event.currentTarget.value)} />
      <button type="submit" disabled={props.isBusy}>{props.isBusy ? 'Connecting…' : 'Connect'}</button>
      <Show when={props.onBack}>
        <button type="button" class="secondary" onClick={() => props.onBack?.()}>Back</button>
      </Show>
    </form>
  );
}
