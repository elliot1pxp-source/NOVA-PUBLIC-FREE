import { NextResponse } from "next/server";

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







function isPublicHttpUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;

  const hostname = parsed.hostname.toLowerCase();

  
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return false;
  if (hostname === "0.0.0.0" || hostname === "[::]" || hostname === "[::1]") return false;

  
  
  
  
  
  if (!/^[a-z0-9.-]+$/.test(hostname)) return false;

  
  
  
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

  
  
  
  const ipv4 = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const octets = [Number(ipv4[1]), Number(ipv4[2]), Number(ipv4[3]), Number(ipv4[4])];
    
    if (octets.some((o) => o > 255)) return false;
    const [a, b] = octets;
    
    if (a === 10) return false;
    if (a === 127) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 169 && b === 254) return false; 
  }
  return true;
}

const MAX_RESULTS = 4;
const MAX_PAGE_TEXT_LENGTH = 100_000;





const MAX_RESULT_CONTENT_LENGTH = 4_000;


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
        includeMarkdown: false, 
      }),
      signal: AbortSignal.timeout(PAGE_FETCH_TIMEOUT_MS),
    });

    if (!response.ok) {
      console.error(`Serper Scrape API returned ${response.status} for ${url}`);
      return undefined;
    }

    const data = await response.json();
    
    const text = data.text || data.markdown;
    return text ? text.slice(0, MAX_PAGE_TEXT_LENGTH) : undefined;
  } catch {
    return undefined;
  }
}


async function scrapeTopResultsWithSerper(results: SearchResult[], apiKey: string): Promise<SearchResult[]> {
  const topResults = results.slice(0, 3); 
  const scraped = await Promise.all(
    topResults.map(async (result) => {
      if (!result.url) return { ...result, content: undefined };
      const content = await scrapeSerperPage(result.url, apiKey);
      return { ...result, content };
    })
  );
  
  return [...scraped, ...results.slice(3)];
}


async function searchSerper(query: string, customApiKey?: string): Promise<SearchResult[]> {
  const apiKey = customApiKey || process.env.SERPER_API_KEY;
  if (!apiKey) {
    throw new Error("SERPER_API_KEY is not configured");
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
      const detail = await response.text();
      console.error(`Serper API returned ${response.status}: ${detail}`);
      let message = `Serper API returned ${response.status}`;
      try {
        const parsed = JSON.parse(detail) as { message?: string };
        if (parsed.message) message = parsed.message;
      } catch {
        
      }
      throw new Error(message);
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
    throw error instanceof Error ? error : new Error("Serper API request failed");
  }
}


export async function searchWithPageContent(query: string, serperApiKey?: string): Promise<SearchResult[]> {
  const apiKey = serperApiKey || process.env.SERPER_API_KEY;
  const results = await searchSerper(query, serperApiKey);

  const capContent = (r: SearchResult): SearchResult => ({
    ...r,
    content: r.content && r.content.length > MAX_RESULT_CONTENT_LENGTH
      ? r.content.slice(0, MAX_RESULT_CONTENT_LENGTH)
      : r.content,
  });

  if (apiKey && results.some(r => r.url)) {
    
    const withSerperScraped = await scrapeTopResultsWithSerper(results, apiKey);
    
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
  try {
    const results = await searchSerper(q);
    return NextResponse.json({ results });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Search request failed";
    return NextResponse.json({ results: [], error: message }, { status: 502 });
  }
}
