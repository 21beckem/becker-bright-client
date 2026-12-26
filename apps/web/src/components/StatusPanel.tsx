import { createSignal, onCleanup, onMount } from 'solid-js';
import { Icon } from './Icon';
import { config } from '../config';

export function StatusPanel(props: { serverName: string }) {
  const [now, setNow] = createSignal(new Date());
  const [online, setOnline] = createSignal(navigator.onLine);
  const connectionLabel = () => online() ? `Network available · ${props.serverName}` : 'Network offline';
  onMount(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15000);
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    onCleanup(() => {
      window.clearInterval(timer);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    });
  });
  return <aside class="status-capsule" classList={{ 'bb-glass': config.light.enabled }} aria-label="Connection and time"
    data-light="translucent" data-light-tint="#ffb070" data-light-transmit="0.5" data-light-diffuse="0.9">
    <span class="connection" role="img" aria-label={connectionLabel()} title={connectionLabel()}>
      <Icon name={online() ? 'wifi' : 'plug-circle-xmark'} />
    </span>
    <time dateTime={now().toISOString()}>{now().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
  </aside>;
}
