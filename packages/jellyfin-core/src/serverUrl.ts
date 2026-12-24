import { JellyfinError } from './errors';

/** Tidies a typed server address. Written without the URL class, which Roku lacks. */
export function normalizeServerUrl(typedAddress: string): string {
  const trimmed = typedAddress.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const match = /^(https?):\/\/([^\/?#@\s]+)(\/[^?#\s]*)?$/i.exec(withScheme);
  if (!match) throw new JellyfinError('invalidServerUrl', 'Enter a server address like https://media.example.com');
  const [, scheme = '', host = '', basePath = ''] = match;
  return `${scheme.toLowerCase()}://${host}${basePath.replace(/\/+$/, '')}`;
}
