export const UNSAFE_OBJECT_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);

/** Safely read an own property from a record without falling back to Object.prototype. */
export function getOwn<T>(
  record: Readonly<Record<string, T>> | undefined | null,
  key: string,
): T | undefined {
  if (!record || UNSAFE_OBJECT_KEYS.has(key)) return undefined;
  return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;
}
