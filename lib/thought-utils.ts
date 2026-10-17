export function hasMeaningfulThoughtText(text?: string | null): boolean {
  if (typeof text !== "string") return false;

  const normalized = text.trim();
  return normalized.length > 0 && !/^[\s.。…]+$/u.test(normalized);
}
