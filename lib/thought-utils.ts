export function sanitizeThoughtText(text?: string | null): string {
  if (typeof text !== "string") return "";

  return text.replace(/<\|[^|]*(?:\|>|$)/gu, "");
}

export function createThoughtTextFilter() {
  let pending = "";

  return {
    push(chunk: string): string {
      pending += chunk;
      let visible = "";

      while (pending.length > 0) {
        const tokenStart = pending.indexOf("<|");
        if (tokenStart < 0) {
          if (pending.endsWith("<")) {
            visible += pending.slice(0, -1);
            pending = "<";
          } else {
            visible += pending;
            pending = "";
          }
          break;
        }

        visible += pending.slice(0, tokenStart);
        const tokenEnd = pending.indexOf("|>", tokenStart + 2);
        if (tokenEnd < 0) {
          pending = pending.slice(tokenStart);
          break;
        }

        pending = pending.slice(tokenEnd + 2);
      }

      return visible;
    },
    reset(): void {
      pending = "";
    },
  };
}

export function hasMeaningfulThoughtText(text?: string | null): boolean {
  if (typeof text !== "string") return false;

  return /\p{L}/u.test(sanitizeThoughtText(text));
}
