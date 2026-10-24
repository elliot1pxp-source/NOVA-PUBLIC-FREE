function isTruthy(value: string | undefined): boolean {
  if (typeof value !== "string") return false;
  return value.trim().toLowerCase() === "true";
}

export const LOCAL_MODE =
  isTruthy(process.env.NEXT_PUBLIC_LOCAL) ||
  isTruthy(process.env.LOCAL) ||
  isTruthy(process.env.local);

export function isLocalMode(): boolean {
  return LOCAL_MODE;
}
