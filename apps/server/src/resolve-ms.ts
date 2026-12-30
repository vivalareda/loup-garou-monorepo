/** A duration from the env var `name`, or `defaultMs` when it is not set. */
export function resolveMs(name: string, defaultMs: number) {
  const raw = process.env[name];

  return raw === undefined || raw === '' ? defaultMs : Number(raw);
}
