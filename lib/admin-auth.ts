

export function getAdminKey(): string {
  return process.env.ADMIN_KEY?.trim() ?? "";
}


export function isAdminAuthorized(req: Request): boolean {
  const adminKey = getAdminKey();
  if (!adminKey) return false;
  const authHeader = req.headers.get("authorization");
  return authHeader === `Bearer ${adminKey}`;
}
