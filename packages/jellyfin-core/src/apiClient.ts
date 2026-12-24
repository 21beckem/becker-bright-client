import { JellyfinError } from './errors';
import { HttpRequest, HttpResponse, Platform } from './platform';
import { parseJson, Validator } from './validation';

const REQUEST_TIMEOUT_MILLISECONDS = 15000;

export interface ApiRequest {
  method: HttpRequest['method'];
  serverUrl: string;
  path: string;
  query?: Record<string, string>;
  body?: object;
  accessToken?: string;
}

/** The only code that touches the network. */
export function createApiClient(platform: Platform) {
  function authorizationHeader(accessToken?: string): string {
    const { clientName, clientVersion, deviceName, deviceId } = platform.device;
    const fields: Record<string, string> = {
      Client: clientName, Version: clientVersion, Device: deviceName, DeviceId: deviceId,
    };
    if (accessToken) fields.Token = accessToken;
    return 'MediaBrowser ' + Object.entries(fields)
      .map(([name, value]) => `${name}="${encodeURIComponent(value)}"`)
      .join(', ');
  }

  function sendWithTimeout(request: HttpRequest): Promise<HttpResponse> {
    return new Promise((resolve, reject) => {
      // Platforms throw different things, so every failure becomes a JellyfinError here.
      const unreachable = () => new JellyfinError('network', 'Could not reach the server');
      let pending;
      try {
        pending = platform.http.send(request);
      } catch {
        reject(unreachable());
        return;
      }
      const cancelTimeout = platform.timers.schedule(() => {
        reject(new JellyfinError('timeout', 'The server took too long to answer'));
        pending.abort();
      }, REQUEST_TIMEOUT_MILLISECONDS);
      pending.response.then(
        (response) => { cancelTimeout(); resolve(response); },
        () => { cancelTimeout(); reject(unreachable()); },
      );
    });
  }

  async function send(apiRequest: ApiRequest): Promise<string> {
    const { method, serverUrl, path, query = {}, body, accessToken } = apiRequest;
    const queryText = Object.entries(query)
      .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
      .join('&');
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: authorizationHeader(accessToken),
    };
    if (body) headers['Content-Type'] = 'application/json';

    const response = await sendWithTimeout({
      method,
      url: serverUrl + path + (queryText ? `?${queryText}` : ''),
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status < 200 || response.status >= 300) {
      throw new JellyfinError('http', `${path} returned status ${response.status}`, response.status);
    }
    return response.bodyText;
  }

  return {
    async requestValidated<Value>(apiRequest: ApiRequest, validator: Validator<Value>): Promise<Value> {
      return parseJson(await send(apiRequest), validator, apiRequest.path);
    },
    /** For endpoints whose response body is empty or unused. */
    async requestIgnoringBody(apiRequest: ApiRequest): Promise<void> {
      await send(apiRequest);
    },
  };
}
