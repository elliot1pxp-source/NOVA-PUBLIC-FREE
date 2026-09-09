import { NextResponse } from "next/server";

export const maxDuration = 20;

const SEARCH_TIMEOUT_MS = 8_000;
const PAGE_FETCH_TIMEOUT_MS = 5_000;

export type SearchResult = {
  title: string;
  snippet: string;
  url?: string;
  /** Readable text retrieved from the result page for the model only. */
  content?: string;
};

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

// Every outbound request from the server is made with credentials: "omit" so
// the server never forwards the caller's cookies, session tokens, or any other
// ambient auth to a third-party (or attacker-controlled) URL. We also only send
// the minimal headers needed to fetch page content.
const SERVER_FETCH_INIT: RequestInit = {
  redirect: "follow",
  credentials: "omit",
};

// Guard against Server-Side Request Forgery: the web-search page fetcher is
// handed URLs that originated from search results (and can be influenced by
// model/hostile input). Reject anything that isn't a public, routable http/https
// target — no loopback, no link-local (cloud metadata), no private ranges,
// no non-http(s) schemes. Without this a malicious result could pivot the
// server into internal services (admin API, KV, cloud credentials).
function isPublicHttpUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;

  const hostname = parsed.hostname.toLowerCase();

  // Block explicit and obfuscated localhost / loopback. Hostnames only.
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return false;
  if (hostname === "0.0.0.0" || hostname === "[::]" || hostname === "[::1]") return false;

  // Reject any hostname containing characters that aren't valid for a
  // registered domain name. This blocks IP-literal obfuscations the simple
  // checks below might miss (decimal/hex/octal IPv4 like 2130706433,
  // 0x7f000001; bracketed IPv6; etc.). A normal public hostname is only
  // [a-z0-9-.] and may contain a trailing dot — anything else is rejected.
  if (!/^[a-z0-9.-]+$/.test(hostname)) return false;

  // Block IPv6 link-local / unique-local / loopback ranges. Bracketed IPv6
  // hostnames keep their brackets (e.g. "[fe80::1]"), so check the raw and
  // the de-bracketed form.
  const ipv6Raw = hostname.replace(/^\[|\]$/g, "");
  if (
    ipv6Raw.startsWith("fe80:") ||
    ipv6Raw.startsWith("fc") ||
    ipv6Raw.startsWith("fd") ||
    ipv6Raw === "::1" ||
    ipv6Raw.startsWith("::")
  ) {
    return false;
  }

  // Block IPv4 private / reserved ranges. Accept dotted-decimal only; all
  // other numeric forms (decimal/hex/octal) were already rejected above
  // because they contain non-[a-z0-9.-] characters.
  const ipv4 = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const octets = [Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3]), Number(ipv4[4])];
    // Reject invalid octets (e.g. 999, leading-zero-hex) outright.
    if (octets.some((o) => o > 255)) return false;
    const [a, b] = octets;
    // 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 127.0.0.0/8, 169.254.0.0/16
    if (a === 10) return false;
    if (a === 127) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 169 && b === 254) return false; // cloud metadata (169.254.169.254)
  }
  return true;
}

const DEFAULT_FETCH_HEADERS = {
  "User-Agent": USER_AGENT,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

const MAX_RESULTS = 4;
const MAX_PAGE_TEXT_LENGTH = 100_000;
// Hard cap on the per-result page text we return to the model. Web-search
// results are injected as a tool result; free-tier models (e.g. nemotron-3)
// have very small context windows and return an EMPTY completion when the
// prompt is oversized. Capping content keeps the tool result within budget
// so the model actually answers instead of yielding "no text token".
const MAX_RESULT_CONTENT_LENGTH = 4_000;

// --- HTML stripping (unchanged) ---
function stripHtml(input: string): string {
  return input
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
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
    if (!isPublicHttpUrl(url)) return undefined;

    const response = await fetch(url, {
      ...SERVER_FETCH_INIT,
      signal: AbortSignal.timeout(PAGE_FETCH_TIMEOUT_MS),
      headers: {
        ...DEFAULT_FETCH_HEADERS,
        Accept: "text/html,application/xhtml+xml",
      },
    });

    if (!response.ok) return undefined;
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
      return undefined;
    }

    const text = pageHtmlToText(await response.text());
    return text ? text.slice(0, MAX_PAGE_TEXT_LENGTH) : undefined;
  } catch {
    return undefined;
  }
}

// --- NEW: Serper Scrape API for fetching full page content ---
async function scrapeSerperPage(url: string, apiKey: string): Promise<string | undefined> {
  try {
    const response = await fetch("https://scrape.serper.dev", {
      ...SERVER_FETCH_INIT,
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url,
        includeMarkdown: false, // we just want the plain text
      }),
      signal: AbortSignal.timeout(PAGE_FETCH_TIMEOUT_MS),
    });

    if (!response.ok) {
      console.error(`Serper Scrape API returned ${response.status} for ${url}`);
      return undefined;
    }

    const data = await response.json();
    // API returns { text, markdown, metadata, jsonld }
    const text = data.text || data.markdown;
    return text ? text.slice(0, MAX_PAGE_TEXT_LENGTH) : undefined;
  } catch {
    return undefined;
  }
}

// --- NEW: Batch scrape top 3 results using Serper Scrape API ---
async function scrapeTopResultsWithSerper(results: SearchResult[], apiKey: string): Promise<SearchResult[]> {
  const topResults = results.slice(0, 3); // top 3 only
  const scraped = await Promise.all(
    topResults.map(async (result) => {
      if (!result.url) return { ...result, content: undefined };
      const content = await scrapeSerperPage(result.url, apiKey);
      return { ...result, content };
    })
  );
  // Return merged: scraped top 3 + untouched rest
  return [...scraped, ...results.slice(3)];
}

// --- Serper Search ---
async function searchSerper(query: string, customApiKey?: string): Promise<SearchResult[]> {
  const apiKey = customApiKey || process.env.SERPER_API_KEY;
  if (!apiKey) {
    console.error("SERPER_API_KEY is not set in environment variables");
    return [];
  }

  try {
    const response = await fetch("https://google.serper.dev/search", {
      ...SERVER_FETCH_INIT,
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        q: query,
        num: MAX_RESULTS,
      }),
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    });

    if (!response.ok) {
      console.error(`Serper API returned ${response.status}: ${await response.text()}`);
      return [];
    }

    const data = await response.json();
    const organicResults = data.organic || data.organic_results || [];
    return organicResults.slice(0, MAX_RESULTS).map((result: any) => ({
      title: result.title || "Untitled",
      snippet: result.snippet || result.description || "",
      url: result.link || result.url || undefined,
    }));
  } catch (error) {
    console.error("Serper API fetch failed:", error);
    return [];
  }
}

async function searchDuckDuckGoHtml(query: string): Promise<SearchResult[]> {
  const encodedQuery = new URLSearchParams({ q: query }).toString();
  const endpoints = [
    `https://html.duckduckgo.com/html/?${encodedQuery}`,
    `https://lite.duckduckgo.com/lite/?${encodedQuery}`,
  ];

  for (const [index, endpoint] of endpoints.entries()) {
    try {
      const response = await fetch(endpoint, {
        ...SERVER_FETCH_INIT,
        signal: AbortSignal.timeout(index === 0 ? SEARCH_TIMEOUT_MS : 4_000),
        headers: {
          ...DEFAULT_FETCH_HEADERS,
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        },
      });

      if (!response.ok) {
        console.error(`DuckDuckGo search returned ${response.status} for ${endpoint}`);
        continue;
      }

      const results = parseDuckDuckGoHtml(await response.text());
      if (results.length > 0) return results;
    } catch (error) {
      console.error(`DuckDuckGo search failed for ${endpoint}:`, error);
    }
  }

  return [];
}

function parseDuckDuckGoHtml(html: string): SearchResult[] {
  const links = Array.from(html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi))
    .map((match) => {
      const attributes = match[1];
      const className = attributes.match(/\bclass\s*=\s*['"]([^'"]*)['"]/i)?.[1] ?? "";
      const href = attributes.match(/\bhref\s*=\s*['"]([^'"]*)['"]/i)?.[1];
      return { className, href, text: match[2] };
    })
    .filter(
      (link) =>
        link.href &&
        /(?:^|\s)(?:result__a|result-link)(?:\s|$)/i.test(link.className)
    );

  const snippets = Array.from(
    html.matchAll(/<(?:a|td)\b[^>]*class\s*=\s*['"](?:result__snippet|result-snippet)['"][^>]*>([\s\S]*?)<\/(?:a|td)>/gi)
  ).map((match) => stripHtml(match[1]));

  return links.slice(0, MAX_RESULTS).map((link, index) => ({
    title: stripHtml(link.text) || "Untitled",
    snippet: snippets[index] ?? "",
    url: extractRealUrl(decodeHtml(link.href!)),
  }));
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'");
}

/**
 * DuckDuckGo HTML endpoint wraps result URLs in redirect links. Extract the
 * real destination from either the `uddg` (DdgGo redirect) or `rut` params,
 * or return the URL unchanged if it's already a direct link.
 */
function extractRealUrl(url: string): string {
  try {
    // Handle protocol-relative URLs (//duckduckgo.com/...) — try parsing as absolute
    const parsed = new URL(url, "https://duckduckgo.com");
    if (parsed.hostname.includes("duckduckgo.com") || parsed.hostname.includes("duck.com")) {
      // DuckDuckGo redirect link: extract the real URL from the uddg param
      const redirectParam = parsed.searchParams.get("uddg") || parsed.searchParams.get("rut");
      if (redirectParam) {
        // The uddg param is itself double-URL-encoded
        let decoded = decodeHtml(redirectParam);
        // Decode progressively until stable (DuckDuckGo uses nested encoding)
        for (let i = 0; i < 3; i++) {
          const next = decodeURIComponent(decoded);
          if (next === decoded) break;
          decoded = next;
        }
        return decoded;
      }
      // If it's a DDG redirect but no uddg param, return empty so we skip crawling
      return "";
    }
    // Direct URL — return as-is
    return url;
  } catch {
    // If URL parsing fails, return the original
    return url;
  }
}

// --- Replace search function ---
// DuckDuckGo is the primary (zero-cost, no API key) search source; Serper is
// kept as a fallback for when DDG is rate-limited or returns nothing.
export async function searchDuckDuckGo(query: string, serperApiKey?: string): Promise<SearchResult[]> {
  const ddgResults = await searchDuckDuckGoHtml(query);
  if (ddgResults.length > 0) {
    return ddgResults;
  }
  return searchSerper(query, serperApiKey);
}

/**
 * Finds the best search results and retrieves their readable page text.
 * Uses Serper Scrape API for top 3 results, falls back to raw HTML fetch for the rest.
 */
export async function searchWithPageContent(query: string, serperApiKey?: string): Promise<SearchResult[]> {
  const apiKey = serperApiKey || process.env.SERPER_API_KEY;
  const results = await searchDuckDuckGo(query, serperApiKey);

  const capContent = (r: SearchResult): SearchResult => ({
    ...r,
    content: r.content && r.content.length > MAX_RESULT_CONTENT_LENGTH
      ? r.content.slice(0, MAX_RESULT_CONTENT_LENGTH)
      : r.content,
  });

  if (apiKey && results.some(r => r.url)) {
    // Use Serper Scrape for top 3 results with URLs
    const withSerperScraped = await scrapeTopResultsWithSerper(results, apiKey);
    // For remaining results with URLs (beyond top 3), fall back to raw fetch
    const remaining = withSerperScraped.slice(3);
    const remainingWithContent = await Promise.all(
      remaining.map((result) =>
        result.url ? fetchPageContent(result.url) : Promise.resolve(undefined)
      )
    );
    return [
      ...withSerperScraped.slice(0, 3).map(capContent),
      ...remaining.map((result, index) => ({
        ...result,
        content: remainingWithContent[index] ?? result.content,
      })).map(capContent),
    ];
  }

  // No Serper API key or no URLs - fall back to raw HTML fetch for all
  const content = await Promise.all(
    results.map((result) =>
      result.url ? fetchPageContent(result.url) : Promise.resolve(undefined)
    )
  );

  return results.map((result, index) => ({ ...result, content: content[index] })).map(capContent);
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q");
  if (!q) {
    return NextResponse.json({ results: [] });
  }
  const results = await searchDuckDuckGo(q);
  return NextResponse.json({ results });
}
