/*
 * Developer mode.
 *
 * `DEVELOPER_MODE=true` switches the paid tier / paid-code paywall off
 * completely. It is deliberately one variable and one evaluation: the same
 * boolean has to reach the route handlers (server enforcement) and the client
 * components (the paid button, dialog, model locks, quota UI), and those two
 * sides must never disagree or the client would offer a model the server
 * refuses with a 403.
 *
 * The value is mirrored onto `NEXT_PUBLIC_DEVELOPER_MODE` by `next.config.mjs`
 * so the browser bundle can read it without a second variable to keep in sync.
 * The public name is accepted on its own too, for hosts whose dashboards only
 * expose `NEXT_PUBLIC_*` variables. `process.env` is accessed by literal member
 * name throughout: the bundler only inlines those, so a computed
 * `process.env[name]` would ship `undefined` to the client.
 */

function isTruthy(value: string | undefined): boolean {
  if (typeof value !== "string") return false;
  return value.trim().toLowerCase() === "true";
}

export const DEVELOPER_MODE =
  isTruthy(process.env.NEXT_PUBLIC_DEVELOPER_MODE) ||
  isTruthy(process.env.DEVELOPER_MODE) ||
  isTruthy(process.env.developer_mode);

export function isDeveloperMode(): boolean {
  return DEVELOPER_MODE;
}
