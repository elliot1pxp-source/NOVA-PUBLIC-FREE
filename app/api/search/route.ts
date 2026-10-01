import { NextResponse } from "next/server";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const maxDuration = 20;

const SEARCH_TIMEOUT_MS = 8_000;
const PAGE_FETCH_TIMEOUT_MS = 5_000;

export type SearchResult = {
  title: string;
  snippet: string;
  url?: string;
  
  content?: string;
};





const SERVER_FETCH_INIT: RequestInit = {
  redirect: "manual",
  credentials: "omit",
};

const SEARCH_USER_AGENT = "Mozilla/5.0 (compatible; NOVA/1.0; web search)";







function isPublicIpAddress(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "");
  const ipVersion = isIP(normalized);
  if (ipVersion === 4) {
    const octets = normalized.split(".").map(Number);
    const [a, b, c] = octets;
    return !(
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224
    );
  }
  if (ipVersion !== 6) return false;

  if (normalized.startsWith("::ffff:")) return false;
  const firstHextet = Number.parseInt(normalized.split(":")[0] || "0", 16);
  return firstHextet >= 0x2000 && firstHextet <= 0x3fff && !normalized.startsWith("2001:db8:");
}

async function isPublicHttpUrl(url: string): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");

  
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return false;
  if (hostname === "0.0.0.0") return false;
  if (isIP(hostname)) return isPublicIpAddress(hostname);
  if (!/^[a-z0-9.-]+$/.test(hostname)) return false;

  try {
    const addresses = await lookup(hostname, { all: true, verbatim: true });
    return addresses.length > 0 && addresses.every(({ address }) => isPublicIpAddress(address));
  } catch {
    return false;
  }
}

const MAX_RESULTS = 20;
const MAX_PAGE_TEXT_LENGTH = 100_000;

const MAX_RESULT_CONTENT_LENGTH = 4_000;
const SEARCH_ENGINES = [
  {
    name: "DuckDuckGo",
    endpoint: "https://html.duckduckgo.com/html/",
    parse: parseDuckDuckGoHtml,
  },
  {
    name: "Brave Search",
    endpoint: "https://search.brave.com/search",
    parse: parseBraveHtml,
  },
];


function stripHtml(input: string): string {
  return input
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_match, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_match, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\s+/g, " ")
    .trim();
}

function extractDivBlocks(html: string, matchesClass: (className: string) => boolean): string[] {
  const blocks: string[] = [];
  const divTagPattern = /<\/?div\b[^>]*>/gi;
  const divStack: Array<{ start: number; captures: boolean }> = [];
  let match: RegExpExecArray | null;

  while ((match = divTagPattern.exec(html)) !== null) {
    if (/^<\//.test(match[0])) {
      const div = divStack.pop();
      if (div?.captures) blocks.push(html.slice(div.start, divTagPattern.lastIndex));
      continue;
    }

    const className = match[0].match(/\bclass=["']([^"']*)["']/i)?.[1] ?? "";
    divStack.push({ start: match.index, captures: matchesClass(className) });
  }

  return blocks;
}

function normalizeResultUrl(rawUrl: string, baseUrl: string): string | undefined {
  try {
    const normalizedHref = rawUrl.replace(/&amp;/g, "&");
    let url = new URL(normalizedHref, baseUrl);
    if (url.hostname.endsWith("duckduckgo.com") && url.pathname === "/l/") {
      const destination = url.searchParams.get("uddg");
      if (!destination) return undefined;
      url = new URL(destination);
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    url.hash = "";
    return url.href;
  } catch {
    return undefined;
  }
}

function parseDuckDuckGoHtml(html: string, limit = MAX_RESULTS): SearchResult[] {
  const results: SearchResult[] = [];

  const resultBlocks = extractDivBlocks(html, (className) => /(?:^|\s)result(?:\s|$)/.test(className));
  for (const block of resultBlocks) {
    const linkMatch = block.match(/<a\b[^>]*class=["'][^"']*\bresult__a\b[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i)
      ?? block.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*class=["'][^"']*\bresult__a\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;

    const url = normalizeResultUrl(linkMatch[1], "https://html.duckduckgo.com/");
    if (!url) continue;
    const title = stripHtml(linkMatch[2]);
    const snippetMatch = block.match(/<a\b[^>]*class=["'][^"']*\bresult__snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/i)
      ?? block.match(/<div\b[^>]*class=["'][^"']*\bresult__snippet\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const snippet = snippetMatch ? stripHtml(snippetMatch[1]) : "";
    if (title) results.push({ title, snippet, url });
    if (results.length >= limit) break;
  }

  return results;
}

function parseBraveHtml(html: string, limit = MAX_RESULTS): SearchResult[] {
  const results: SearchResult[] = [];
  const resultBlocks = extractDivBlocks(html, (className) => /(?:^|\s)snippet(?:\s|$)/.test(className));

  for (const block of resultBlocks) {
    const linkMatch = block.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>[\s\S]*?<div\b[^>]*class=["'][^"']*\bsearch-snippet-title\b[^"']*["'][^>]*>([\s\S]*?)<\/div>[\s\S]*?<\/a>/i);
    if (!linkMatch) continue;

    const url = normalizeResultUrl(linkMatch[1], "https://search.brave.com/");
    if (!url) continue;
    const title = stripHtml(linkMatch[2]);
    const snippetMatch = block.match(/<div\b[^>]*class=["'][^"']*\bcontent\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const snippet = snippetMatch ? stripHtml(snippetMatch[1]) : "";
    if (title) results.push({ title, snippet, url });
    if (results.length >= limit) break;
  }

  return results;
}

function pageHtmlToText(html: string): string {
  return stripHtml(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
      .replace(/<header[\s\S]*?<\/header>/gi, " ")
      .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
      .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
  );
}

async function fetchPageContent(url: string): Promise<string | undefined> {
  try {
    let currentUrl = new URL(url);
    for (let redirectCount = 0; redirectCount <= 5; redirectCount++) {
      if (!(await isPublicHttpUrl(currentUrl.href))) return undefined;

      const response = await fetch(currentUrl, {
        ...SERVER_FETCH_INIT,
        redirect: "manual",
        signal: AbortSignal.timeout(PAGE_FETCH_TIMEOUT_MS),
        headers: {
          Accept: "text/html,application/xhtml+xml",
        },
      });

      if (response.status >= 300 && response.status < 400 && response.status !== 304) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location || redirectCount === 5) return undefined;
        currentUrl = new URL(location, currentUrl);
        continue;
      }

      if (!response.ok) return undefined;
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
        return undefined;
      }

      const text = pageHtmlToText(await response.text());
      return text ? text.slice(0, MAX_PAGE_TEXT_LENGTH) : undefined;
    }
    return undefined;
  } catch {
    return undefined;
  }
}


async function searchEngine(engine: typeof SEARCH_ENGINES[number], query: string, limit: number): Promise<SearchResult[]> {
  const searchUrl = new URL(engine.endpoint);
  searchUrl.searchParams.set("q", query);

  const response = await fetch(searchUrl, {
    ...SERVER_FETCH_INIT,
    headers: {
      Accept: "text/html,application/xhtml+xml",
      "User-Agent": SEARCH_USER_AGENT,
    },
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });

  if (!response.ok) throw new Error(`${engine.name} returned ${response.status}`);
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
    throw new Error(`${engine.name} returned a non-HTML response`);
  }
  return engine.parse(await response.text(), limit);
}

function canonicalResultUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|ref$|source$|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  url.pathname = url.pathname.replace(/\/$/, "") || "/";
  return url.href;
}

export async function searchWeb(query: string, limit = MAX_RESULTS): Promise<SearchResult[]> {
  const engineResults = await Promise.all(
    SEARCH_ENGINES.map(async (engine) => {
      try {
        return await searchEngine(engine, query, limit);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Search failed";
        console.error(`[search] ${engine.name} failed:`, message);
        return [];
      }
    })
  );

  const combined: SearchResult[] = [];
  const seen = new Set<string>();
  const maxRows = Math.max(...engineResults.map((results) => results.length), 0);
  for (let row = 0; row < maxRows && combined.length < limit; row += 1) {
    for (const results of engineResults) {
      const result = results[row];
      if (!result?.url) continue;
      let canonical: string;
      try {
        canonical = canonicalResultUrl(result.url);
      } catch {
        continue;
      }
      if (seen.has(canonical)) continue;
      seen.add(canonical);
      combined.push(result);
      if (combined.length >= limit) break;
    }
  }

  return combined;
}

export async function scrapeSearchResults(results: SearchResult[]): Promise<SearchResult[]> {
  const capContent = (r: SearchResult): SearchResult => ({
    ...r,
    content: r.content && r.content.length > MAX_RESULT_CONTENT_LENGTH
      ? r.content.slice(0, MAX_RESULT_CONTENT_LENGTH)
      : r.content,
  });

  const content = await Promise.all(
    results.map((result) =>
      result.url ? fetchPageContent(result.url) : Promise.resolve(undefined)
    )
  );

  return results.map((result, index) => ({ ...result, content: content[index] })).map(capContent);
}

/**
 * Fetches one URL directly, with no search step.
 *
 * Exported so the chat route's `fetchUrl` tool reuses the exact same
 * protections the search scraper relies on — every redirect hop is re-validated
 * against `isPublicHttpUrl`, private/reserved IPs are refused, redirects are
 * followed manually and capped, and only HTML is accepted. Duplicating that
 * logic in a second caller is how SSRF guards get skipped.
 *
 * `title` is derived from the first `<title>`/`og:title` in the document so
 * fetched pages render with a label rather than a bare URL.
 */
export async function fetchUrlContent(rawUrl: string): Promise<SearchResult | undefined> {
  let normalized: string;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    normalized = parsed.href;
  } catch {
    return undefined;
  }

  const content = await fetchPageContent(normalized);
  if (!content) return undefined;

  return {
    title: extractPageTitle(content) || normalized,
    snippet: content.slice(0, 240),
    url: normalized,
    content: content.slice(0, MAX_RESULT_CONTENT_LENGTH),
  };
}

/** Best-effort page title from already-extracted visible text. */
function extractPageTitle(text: string): string {
  return stripHtml(text).slice(0, 120).trim();
}

export async function searchWithPageContent(
  query: string,
  limit = MAX_RESULTS,
): Promise<SearchResult[]> {
  const results = await searchWeb(query, limit);
  return scrapeSearchResults(results);
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q");
  if (!q) {
    return NextResponse.json({ results: [] });
  }
  try {
    const results = await searchWithPageContent(q);
    return NextResponse.json({ results });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Search request failed";
    return NextResponse.json({ results: [], error: message }, { status: 502 });
  }
}
