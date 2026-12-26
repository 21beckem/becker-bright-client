import { JellyfinError } from './errors';

/** Checks an unknown value at runtime and returns it typed, or throws. */
export type Validator<Value> = (input: unknown, path: string) => Value;
export type Validated<SomeValidator> = SomeValidator extends Validator<infer Value> ? Value : never;

function fail(path: string, expected: string): never {
  // The received value is left out on purpose: it could be a token.
  throw new JellyfinError('invalidResponse', `Expected ${expected} at ${path}`);
}

export const stringValue: Validator<string> = (input, path) =>
  typeof input === 'string' ? input : fail(path, 'a string');

export const booleanValue: Validator<boolean> = (input, path) =>
  typeof input === 'boolean' ? input : fail(path, 'a boolean');

export const numberValue: Validator<number> = (input, path) =>
  typeof input === 'number' && Number.isFinite(input) ? input : fail(path, 'a number');

export function optional<Value>(validator: Validator<Value>): Validator<Value | undefined> {
  return (input, path) => (input === undefined || input === null ? undefined : validator(input, path));
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === 'object' && input !== null && !Array.isArray(input);
}

export function recordOf<Value>(validator: Validator<Value>): Validator<Record<string, Value>> {
  return (input, path) => {
    if (!isRecord(input)) return fail(path, 'an object');
    const result: Record<string, Value> = {};
    for (const [key, value] of Object.entries(input)) result[key] = validator(value, `${path}.${key}`);
    return result;
  };
}

/** Validates the listed fields and drops all others. */
export function objectOf<Shape extends Record<string, Validator<unknown>>>(
  shape: Shape,
): Validator<{ [Key in keyof Shape]: Validated<Shape[Key]> }> {
  return (input, path) => {
    if (!isRecord(input)) return fail(path, 'an object');
    const result: Record<string, unknown> = {};
    for (const [key, validator] of Object.entries(shape)) {
      result[key] = validator(input[key], `${path}.${key}`);
    }
    return result as { [Key in keyof Shape]: Validated<Shape[Key]> };
  };
}

/** For lists: an invalid item is logged and skipped. A non-list still fails. */
export function listSkippingInvalidItems<Item>(
  validator: Validator<Item>,
  onSkippedItem: (reason: string) => void,
): Validator<Item[]> {
  return (input, path) => {
    if (!Array.isArray(input)) return fail(path, 'a list');
    const validItems: Item[] = [];
    input.forEach((item, index) => {
      try {
        validItems.push(validator(item, `${path}[${index}]`));
      } catch (error) {
        if (!(error instanceof JellyfinError)) throw error;
        onSkippedItem(error.message);
      }
    });
    return validItems;
  };
}

export function parseJson<Value>(text: string, validator: Validator<Value>, path: string): Value {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail(path, 'valid JSON');
  }
  return validator(parsed, path);
}
