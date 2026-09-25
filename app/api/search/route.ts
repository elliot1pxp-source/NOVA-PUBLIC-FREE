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
  redirect: "follow",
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
const SEARXNG_MAX_RETRIES = 2;
export const DEFAULT_SEARXNG_URL = "https://priv.au/search";
export const DEFAULT_SEARXNG_FALLBACK_URLS = [
  "https://search.lumy.live/search",
  "https://paulgo.io/search",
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

function parseSearXNGHtml(html: string, limit = MAX_RESULTS): SearchResult[] {
  const results: SearchResult[] = [];
  const articlePattern = /<article\b[^>]*class=["'][^"']*\bresult\b[^"']*["'][\s\S]*?<\/article>/gi;

  for (const match of html.matchAll(articlePattern)) {
    const article = match[0];
    const linkMatch = article.match(/<h3[\s\S]*?<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;

    const url = linkMatch[1].replace(/&amp;/g, "&");
    const title = stripHtml(linkMatch[2]);
    const snippetMatch = article.match(/<p\b[^>]*class=["'][^"']*\bcontent\b[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
    const snippet = snippetMatch ? stripHtml(snippetMatch[1]) : "";
    results.push({ title: title || "Untitled", snippet, url });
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


export async function searchSearXNG(
  query: string,
  baseUrl = DEFAULT_SEARXNG_URL,
  apiKey?: string,
  limit = MAX_RESULTS,
  fallbackUrls?: string,
): Promise<SearchResult[]> {
  const configuredFallbacks = (fallbackUrls ?? process.env.SEARXNG_FALLBACK_URLS ?? "")
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
  const urls = [...new Set([baseUrl, ...configuredFallbacks, ...DEFAULT_SEARXNG_FALLBACK_URLS])];

  for (const url of urls) {
    try {
      const searchUrl = new URL(url);
      searchUrl.searchParams.set("q", query);
      searchUrl.searchParams.set("categories", "general");
      searchUrl.searchParams.set("language", "en");
      searchUrl.searchParams.set("time_range", "");
      searchUrl.searchParams.set("safesearch", "0");

      for (let attempt = 0; attempt <= SEARXNG_MAX_RETRIES; attempt++) {
        const response = await fetch(searchUrl, {
          ...SERVER_FETCH_INIT,
          headers: {
            Accept: "text/html,application/xhtml+xml",
            "User-Agent": SEARCH_USER_AGENT,
            ...(apiKey ? { "X-API-Key": apiKey } : {}),
          },
          signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
        });

        if (response.status === 429 && attempt < SEARXNG_MAX_RETRIES) {
          const retryAfter = Number(response.headers.get("retry-after"));
          const delayMs = Number.isFinite(retryAfter)
            ? Math.min(Math.max(retryAfter * 1000, 250), 4_000)
            : 750 * (attempt + 1);
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          continue;
        }

        if (!response.ok) {
          throw new Error(`SearXNG returned ${response.status}`);
        }

        return parseSearXNGHtml(await response.text(), limit);
      }

      throw new Error("SearXNG search was rate-limited");
    } catch (error) {
      const message = error instanceof Error ? error.message : "SearXNG request failed";
      console.error(`SearXNG provider failed (${url}):`, message);
    }
  }

  console.error("All SearXNG providers failed");
  return [];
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

export async function searchWithPageContent(
  query: string,
  searxngUrl?: string,
  searxngApiKey?: string,
  limit = MAX_RESULTS,
): Promise<SearchResult[]> {
  const results = await searchSearXNG(
    query,
    searxngUrl || DEFAULT_SEARXNG_URL,
    searxngApiKey,
    limit,
  );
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
