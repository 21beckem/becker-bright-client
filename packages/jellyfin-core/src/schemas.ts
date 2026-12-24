import { booleanValue, objectOf, optional, stringValue, Validated } from './validation';

export const publicServerInfo = objectOf({ Id: stringValue, ServerName: stringValue, Version: stringValue });
export const quickConnectRequest = objectOf({ Secret: stringValue, Code: stringValue, Authenticated: booleanValue });
export const user = objectOf({ Id: stringValue, Name: stringValue });
export const authenticationResult = objectOf({ AccessToken: stringValue, User: user });
export const storedSession = objectOf({
  serverUrl: stringValue,
  serverName: stringValue,
  accessToken: optional(stringValue),
});
export type StoredSession = Validated<typeof storedSession>;
