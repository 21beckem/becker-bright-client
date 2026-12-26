import { Icon } from "../components/Icon";
import { For, onMount, Show } from 'solid-js';

export function SignInScreen(props: {
  serverName: string;
  code?: string;
  isBusy: boolean;
  onGetCode(): void;
  onCancel(): void;
  onChangeServer(): void;
}) {
  let getCodeButton: HTMLButtonElement | undefined;
  onMount(() => getCodeButton?.focus());

  return (
    <section>
      <h1>Sign in to {props.serverName}</h1>
      <Show when={props.code} fallback={
        <button ref={getCodeButton} disabled={props.isBusy} onClick={() => props.onGetCode()}>
          Get a sign-in code
        </button>
      }>
        <p>Read this code to whoever manages your server. This screen continues once they approve it.</p>
        <div class="code" role="img" aria-label={props.code}>
          <For each={props.code?.split('')}>{(digit) => <span aria-hidden="true">{digit}</span>}</For>
        </div>
        <button ref={(element) => window.setTimeout(() => element.focus())} onClick={() => props.onCancel()}><Icon name="xmark" /> Cancel</button>
      </Show>
      <button class="secondary" onClick={() => props.onChangeServer()}>Change server</button>
    </section>
  );
}
