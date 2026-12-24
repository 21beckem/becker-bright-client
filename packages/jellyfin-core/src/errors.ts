export type JellyfinErrorKind =
  | 'invalidServerUrl' | 'notConnected' | 'network' | 'timeout' | 'http'
  | 'invalidResponse' | 'quickConnectDisabled' | 'quickConnectExpired' | 'cancelled';

export class JellyfinError extends Error {
  constructor(
    readonly kind: JellyfinErrorKind,
    message: string,
    readonly httpStatus?: number,
  ) {
    super(message);
    this.name = 'JellyfinError';
  }
}
