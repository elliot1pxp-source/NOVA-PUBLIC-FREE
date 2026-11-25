import {
    BUILT_IN_AGENT_WORKSPACE_KEY,
    getBuiltInAgentWorkspaceKey,
    isTemporaryChat,
    loadInstalledPythonPackages,
    saveInstalledPythonPackages,
} from "@/lib/storage";

export type BrowserAgentWorkspace = {
  files: Record<string, string>;
  dirs: string[];
  metadata?: Record<string, {
    mimeType?: string;
    source?: string;
    size?: number;
    preview?: string;
  }>;
};

const temporaryAgentWorkspaces = new Map<string, BrowserAgentWorkspace>();

export const BUILT_IN_AGENT_TOOL_NAMES = [
  "listWorkspace",
  "searchFiles",
  "runCommand",
  "readFile",
  "writeFile",
  "readFileRange",
  "getFileInfo",
  "fileExists",
  "getWorkspaceInfo",
  "createDirectory",
  "summarizeDirectory",
] as const;

export function isSupportedBuiltInAgentToolName(name: unknown): name is (typeof BUILT_IN_AGENT_TOOL_NAMES)[number] {
  return typeof name === "string" && BUILT_IN_AGENT_TOOL_NAMES.includes(name as (typeof BUILT_IN_AGENT_TOOL_NAMES)[number]);
}

/*
 * Resolve a workspace path to its canonical form. A current-directory prefix
 * ("dice_sim.py" vs "./dice_sim.py") used to survive normalization, so a
 * lookup for a file the model named with "./" missed the stored entry and
 * failed with "File not found". Segments are collapsed instead of rewritten
 * so a directory that legitimately starts with a dot (".venv/bin/python")
 * still resolves.
 */
export function normalizeBrowserAgentPath(path: string | undefined): string {
  const raw = (path ?? "").replace(/\\/g, "/").trim();
  if (!raw || raw === "/" || raw === ".") return ".";

  const resolved: string[] = [];
  for (const segment of raw.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      // Clamp to the workspace root rather than escaping it.
      if (resolved.length > 0) resolved.pop();
      continue;
    }
    resolved.push(segment);
  }
  return resolved.length ? resolved.join("/") : ".";
}

function defaultBrowserAgentWorkspace(): BrowserAgentWorkspace {
  return { files: {}, dirs: [], metadata: {} };
}

function normalizeBrowserAgentWorkspace(workspace: Partial<BrowserAgentWorkspace> | undefined): BrowserAgentWorkspace {
  const files = workspace?.files && typeof workspace.files === "object" ? (workspace.files as Record<string, string>) : {};
  const dirs = Array.isArray(workspace?.dirs) ? workspace.dirs.filter((dir): dir is string => typeof dir === "string") : [];
  const metadata = workspace?.metadata && typeof workspace.metadata === "object"
    ? Object.fromEntries(Object.entries(workspace.metadata).filter(([, entry]) => !!entry && typeof entry === "object"))
    : {};
  return { files, dirs, metadata };
}

export function loadBuiltInAgentWorkspace(chatId: string): BrowserAgentWorkspace {
  if (typeof window === "undefined") return defaultBrowserAgentWorkspace();
  if (isTemporaryChat(chatId)) {
    return normalizeBrowserAgentWorkspace(temporaryAgentWorkspaces.get(chatId));
  }
  const key = getBuiltInAgentWorkspaceKey(chatId);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return defaultBrowserAgentWorkspace();
    }
    const parsed = JSON.parse(raw) as Partial<BrowserAgentWorkspace>;
    return normalizeBrowserAgentWorkspace(parsed);
  } catch {
    return defaultBrowserAgentWorkspace();
  }
}

export function saveBuiltInAgentWorkspace(chatId: string, workspace: BrowserAgentWorkspace) {
  if (typeof window === "undefined") return;
  if (isTemporaryChat(chatId)) {
    temporaryAgentWorkspaces.set(chatId, normalizeBrowserAgentWorkspace(workspace));
    return;
  }
  try {
    const normalizedWorkspace = normalizeBrowserAgentWorkspace(workspace);
    window.localStorage.setItem(getBuiltInAgentWorkspaceKey(chatId), JSON.stringify(normalizedWorkspace));
    window.localStorage.removeItem(BUILT_IN_AGENT_WORKSPACE_KEY);
  } catch {
  }
}

export function clearTemporaryBuiltInAgentWorkspace(chatId: string) {
  temporaryAgentWorkspaces.delete(chatId);
}

export function ensureBrowserAgentDirectory(workspace: BrowserAgentWorkspace, directoryPath: string) {
  const normalized = normalizeBrowserAgentPath(directoryPath);
  if (normalized === ".") return;
  const set = new Set(workspace.dirs);
  const segments = normalized.split("/");
  for (let index = 1; index <= segments.length; index += 1) {
    const parent = segments.slice(0, index).join("/");
    if (parent) set.add(parent);
  }
  workspace.dirs = Array.from(set).sort();
}

export async function listBuiltInAgentWorkspace(chatId: string, input: { path?: string; recursive?: boolean; maxDepth?: number } = {}) {
  const workspace = loadBuiltInAgentWorkspace(chatId);
  const basePath = normalizeBrowserAgentPath(input.path ?? ".");
  const entries = new Map<string, { name: string; path: string; type: "dir" | "file" }>();
  const normalizedBase = basePath === "." ? "" : basePath;

  for (const dir of workspace.dirs) {
    const normalized = normalizeBrowserAgentPath(dir);
    if (normalized === ".") continue;
    if (!normalizedBase) {
      const first = normalized.split("/")[0];
      if (!entries.has(first)) entries.set(first, { name: first, path: first, type: "dir" });
      continue;
    }
    if (normalized === normalizedBase || normalized.startsWith(`${normalizedBase}/`)) {
      const relative = normalized.slice(normalizedBase.length + 1);
      if (!relative) continue;
      const first = relative.split("/")[0];
      const childPath = normalizedBase === "" ? first : `${normalizedBase}/${first}`;
      if (!entries.has(childPath)) entries.set(childPath, { name: first, path: childPath, type: "dir" });
    }
  }

  for (const filePath of Object.keys(workspace.files)) {
    const normalized = normalizeBrowserAgentPath(filePath);
    if (normalized === ".") continue;
    if (!normalizedBase) {
      const first = normalized.split("/")[0];
      if (!entries.has(first)) entries.set(first, { name: first, path: first, type: "file" });
      continue;
    }
    if (normalized === normalizedBase || normalized.startsWith(`${normalizedBase}/`)) {
      const relative = normalized.slice(normalizedBase.length + 1);
      if (!relative) continue;
      const first = relative.split("/")[0];
      const childPath = normalizedBase === "" ? first : `${normalizedBase}/${first}`;
      if (!entries.has(childPath)) entries.set(childPath, { name: first, path: childPath, type: "file" });
    }
  }

  const sorted = Array.from(entries.values()).sort((a, b) => a.name.localeCompare(b.name));
  return { path: basePath, entries: sorted };
}

export function searchBuiltInAgentFiles(chatId: string, input: { query: string; path?: string; filePattern?: string; maxResults?: number }) {
  const workspace = loadBuiltInAgentWorkspace(chatId);
  const query = input.query.trim().toLowerCase();
  const basePath = normalizeBrowserAgentPath(input.path ?? ".");
  const limit = Math.max(1, Math.min(Number(input.maxResults) || 50, 200));
  const results: Array<{ path: string; line: number; snippet: string }> = [];

  for (const filePath of Object.keys(workspace.files)) {
    const normalized = normalizeBrowserAgentPath(filePath);
    if (basePath !== "." && normalized !== basePath && !normalized.startsWith(`${basePath}/`)) continue;
    if (input.filePattern) {
      const pattern = input.filePattern.trim();
      const regex = new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
      if (!regex.test(normalized.split("/").pop() ?? "")) continue;
    }

    const content = readWorkspaceFileContent(workspace, normalized);
    const lines = content.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (!query || line.toLowerCase().includes(query)) {
        results.push({ path: normalized, line: index + 1, snippet: line.trim() });
        if (results.length >= limit) return { path: basePath, query, results };
      }
    }
  }

  return { path: basePath, query, results };
}

function readWorkspaceFileContent(workspace: BrowserAgentWorkspace, normalizedPath: string): string {
  const stored = workspace.files[normalizedPath];
  if (typeof stored === "string" && stored.length > 0) return stored;

  const metadata = workspace.metadata?.[normalizedPath];
  if (!metadata?.source) return stored ?? "";

  if (metadata.source.startsWith("data:")) {
    const match = /^data:([^;,]+)?(?:;charset=[^;,]+)?(;base64)?,(.*)$/i.exec(metadata.source);
    if (!match) return metadata.source;
    const [, , isBase64, payload] = match;
    try {
      return isBase64 ? atob(payload.replace(/\s+/g, "")) : decodeURIComponent(payload);
    } catch {
      return metadata.source;
    }
  }

  return metadata.source;
}

export function readBuiltInAgentFile(chatId: string, path: string, offset = 0, limit = 20000) {
  const workspace = loadBuiltInAgentWorkspace(chatId);
  const normalized = normalizeBrowserAgentPath(path);
  if (!(normalized in workspace.files)) throw new Error(`File not found: ${normalized}. Use the writeFile tool to create it first, then run it.`);
  const content = readWorkspaceFileContent(workspace, normalized);
  const start = Math.max(0, Number(offset) || 0);
  const length = Math.max(1, Number(limit) || 20000);
  const slice = content.slice(start, start + length);
  return {
    content: slice,
    totalChars: content.length,
    startOffset: start,
    returnedChars: slice.length,
    lines: content.length ? content.split(/\r?\n/).length : 0,
    truncated: start + length < content.length,
  };
}

export function writeBuiltInAgentFile(chatId: string, path: string, content: string) {
  const workspace = loadBuiltInAgentWorkspace(chatId);
  const normalized = normalizeBrowserAgentPath(path);
  const breadcrumb = normalized.split("/").slice(0, -1).join("/");
  if (breadcrumb) ensureBrowserAgentDirectory(workspace, breadcrumb);
  const encoder = new TextEncoder();
  const text = typeof content === "string" ? content : String(content);
  workspace.files[normalized] = text;
  workspace.metadata = workspace.metadata ?? {};
  delete workspace.metadata[normalized];
  saveBuiltInAgentWorkspace(chatId, workspace);
  return {
    ok: true,
    path: normalized,
    bytesWritten: encoder.encode(text).length,
    bytesOnDisk: encoder.encode(text).length,
    lines: text.length ? text.split(/\r?\n/).length : 0,
    verified: true,
  };
}

function normalizeUploadedBuiltInAgentName(fileName: string) {
  const base = (fileName || "attachment").replace(/\\/g, "/").split("/").pop() || "attachment";
  const sanitized = base
    .replace(/[<>:"|?*]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return sanitized || "attachment";
}

function decodeAttachmentContentForWorkspace(content: string, mimeType?: string, fileName?: string) {
  if (!content || !content.startsWith("data:")) return content;

  const match = /^data:([^;,]+)?(?:;charset=[^;,]+)?(;base64)?,(.*)$/i.exec(content);
  if (!match) return content;

  const [, declaredMime, isBase64, payload] = match;
  const normalizedMime = (mimeType || declaredMime || "").toLowerCase();
  const textLikeMime = normalizedMime.startsWith("text/") ||
    normalizedMime === "application/json" ||
    normalizedMime === "application/xml" ||
    normalizedMime === "application/javascript" ||
    ["json", "xml", "txt", "csv", "md", "html", "js", "jsx", "ts", "tsx", "css", "yaml", "yml", "toml", "ini", "conf", "log", "sql", "env", "sh", "bash", "ps1"].some((extension) =>
      (fileName || "").toLowerCase().endsWith(`.${extension}`)
    );

  if (!textLikeMime) return content;

  try {
    const decoded = isBase64
      ? atob(payload.replace(/\s+/g, ""))
      : decodeURIComponent(payload);
    return decoded;
  } catch {
    return content;
  }
}

export function importAttachmentIntoBuiltInAgentWorkspace(chatId: string, fileName: string, content: string, mimeType?: string) {
  const workspace = loadBuiltInAgentWorkspace(chatId);
  const cleanName = normalizeUploadedBuiltInAgentName(fileName);
  const directoryPath = "uploads";
  ensureBrowserAgentDirectory(workspace, directoryPath);

  const suffix = cleanName.includes(".") ? cleanName.lastIndexOf(".") : -1;
  const stem = suffix >= 0 ? cleanName.slice(0, suffix) : cleanName;
  const extension = suffix >= 0 ? cleanName.slice(suffix) : "";

  let targetPath = `${directoryPath}/${cleanName}`;
  let candidateNumber = 1;
  while (Object.prototype.hasOwnProperty.call(workspace.files, targetPath)) {
    targetPath = `${directoryPath}/${stem}-${candidateNumber}${extension}`;
    candidateNumber += 1;
  }

  const payload = decodeAttachmentContentForWorkspace(content, mimeType, cleanName);
  workspace.files[targetPath] = "";
  workspace.metadata = workspace.metadata ?? {};
  workspace.metadata[targetPath] = {
    mimeType: mimeType || "text/plain",
    source: content,
    size: new TextEncoder().encode(payload).length,
    preview: payload.slice(0, 200),
  };
  saveBuiltInAgentWorkspace(chatId, workspace);

  return {
    ok: true,
    path: targetPath,
    bytesWritten: new TextEncoder().encode(payload).length,
    bytesOnDisk: new TextEncoder().encode(payload).length,
    lines: payload.length ? payload.split(/\r?\n/).length : 0,
    verified: true,
  };
}

export function readBuiltInAgentFileRange(chatId: string, path: string, startLine = 1, endLine = Number.MAX_SAFE_INTEGER) {
  const content = readBuiltInAgentFile(chatId, path).content;
  const lines = content.split(/\r?\n/);
  const start = Math.max(1, Number(startLine) || 1);
  const end = Number.isFinite(Number(endLine)) ? Number(endLine) : lines.length;
  const count = end >= start ? end - start + 1 : 1;
  const selected = lines.slice(start - 1, start - 1 + count);
  return {
    ok: true,
    path: normalizeBrowserAgentPath(path),
    startLine: start,
    endLine: Math.min(start + count - 1, lines.length),
    totalLines: lines.length,
    stdout: selected.join("\n"),
  };
}

export function getBuiltInAgentFileInfo(chatId: string, path: string) {
  const workspace = loadBuiltInAgentWorkspace(chatId);
  const normalized = normalizeBrowserAgentPath(path);
  const exists = Object.prototype.hasOwnProperty.call(workspace.files, normalized);
  if (!exists) {
    return { ok: false, exists: false, path: normalized, error: `File not found: ${normalized}` };
  }
  const content = readWorkspaceFileContent(workspace, normalized);
  const encoder = new TextEncoder();
  const bytes = encoder.encode(content).length;
  const lines = content.length ? content.split(/\r?\n/).length : 0;
  return {
    ok: true,
    exists: true,
    path: normalized,
    isFile: true,
    size: bytes,
    bytes,
    lines,
    words: content.trim() ? content.split(/\s+/).filter(Boolean).length : 0,
    type: "text",
    contentType: workspace.metadata?.[normalized]?.mimeType ?? "text/plain",
  };
}

export function getBuiltInAgentWorkspaceInfo(chatId: string) {
  const workspace = loadBuiltInAgentWorkspace(chatId);
  return {
    ok: true,
    root: ".",
    fileCount: Object.keys(workspace.files).length,
    dirCount: workspace.dirs.length,
    paths: Object.keys(workspace.files).sort(),
    directories: workspace.dirs.sort(),
    capabilities: [
      "listWorkspace",
      "searchFiles",
      "readFile",
      "writeFile",
      "readFileRange",
      "getFileInfo",
      "fileExists",
      "createDirectory",
      "summarizeDirectory",
      "runCommand",
    ],
  };
}

export function summarizeBuiltInAgentDirectory(chatId: string, path = ".") {
  const workspace = loadBuiltInAgentWorkspace(chatId);
  const base = normalizeBrowserAgentPath(path);
  const matches = Object.keys(workspace.files).filter((filePath) => {
    const normalized = normalizeBrowserAgentPath(filePath);
    return base === "." ? true : normalized === base || normalized.startsWith(`${base}/`);
  });
  const files = matches.map((filePath) => normalizeBrowserAgentPath(filePath));
  return {
    ok: true,
    path: base,
    fileCount: files.length,
    directoryCount: workspace.dirs.filter((dir) => base === "." ? true : dir === base || dir.startsWith(`${base}/`)).length,
    files: files.slice(0, 50),
    preview: files.slice(0, 10),
  };
}

function textToLines(text: string) {
  return text.replace(/\r\n/g, "\n").split("\n");
}

function buildWorkspaceTree(chatId: string, base = ".") {
  const workspace = loadBuiltInAgentWorkspace(chatId);
  const baseRoot = normalizeBrowserAgentPath(base);
  const output: string[] = [];
  const allFiles = Object.keys(workspace.files)
    .map((filePath) => normalizeBrowserAgentPath(filePath))
    .filter((filePath) => baseRoot === "." || filePath === baseRoot || filePath.startsWith(`${baseRoot}/`));

  const directories = new Set<string>();
  for (const filePath of allFiles) {
    const dir = filePath.split("/").slice(0, -1).join("/");
    if (dir) directories.add(dir);
  }

  const uniqueDirs = Array.from(directories).sort();
  const rootLine = baseRoot === "." ? "." : baseRoot;
  output.push(rootLine);
  for (const dir of uniqueDirs) {
    output.push(`├── ${dir}`);
  }
  for (const filePath of allFiles.sort()) {
    output.push(`├── ${filePath}`);
  }
  return output.join("\n");
}

function sortLines(text: string, numeric = false) {
  const lines = textToLines(text).filter((line) => line.length > 0 || text.endsWith("\n"));
  return lines.sort((a, b) => (numeric ? Number(a) - Number(b) : a.localeCompare(b))).join("\n");
}

function dedupeLines(text: string) {
  const lines = textToLines(text);
  const unique: string[] = [];
  for (const line of lines) {
    if (unique.length === 0 || unique[unique.length - 1] !== line) unique.push(line);
  }
  return unique.join("\n");
}

function updateBuiltInAgentFile(chatId: string, path: string, updater: (current: string) => string) {
  const workspace = loadBuiltInAgentWorkspace(chatId);
  const normalized = normalizeBrowserAgentPath(path);
  if (!(normalized in workspace.files)) throw new Error(`File not found: ${normalized}`);
  const original = workspace.files[normalized];
  const next = updater(original);
  const breadcrumb = normalized.split("/").slice(0, -1).join("/");
  if (breadcrumb) ensureBrowserAgentDirectory(workspace, breadcrumb);
  workspace.files[normalized] = next;
  saveBuiltInAgentWorkspace(chatId, workspace);
  const encoder = new TextEncoder();
  return {
    ok: true,
    path: normalized,
    beforeBytes: encoder.encode(original).length,
    afterBytes: encoder.encode(next).length,
    bytesWritten: encoder.encode(next).length,
    bytesOnDisk: encoder.encode(next).length,
    lines: next.length ? next.split(/\r?\n/).length : 0,
    verified: true,
  };
}

async function proxyBuiltInFetch(url: string, options: { bypass?: boolean; headers?: Record<string, string>; signal?: AbortSignal } = {}) {
  const params = new URLSearchParams({ url });
  if (options.bypass) params.set("bypass", "true");
  if (options.headers && Object.keys(options.headers).length > 0) {
    params.set("headers", JSON.stringify(options.headers));
  }

  const response = await fetch(`/api/fetch-url?${params.toString()}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: options.signal,
  });

  const payload = (await response.json()) as {
    ok?: boolean;
    url?: string;
    status?: number;
    statusText?: string;
    contentType?: string;
    text?: string;
    error?: string;
    headers?: Record<string, string>;
  };

  if (!response.ok || payload.ok === false) {
    throw new Error(payload.error ?? `Fetch failed for ${url}: ${response.status} ${response.statusText}`);
  }

  return payload;
}

function decodeHtmlEntities(value: string) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
}

function extractTextFromHtml(html: string) {
  const withoutScripts = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
  const plain = withoutScripts.replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(plain).replace(/\s+/g, " ").trim();
}

function parseHtmlMetadata(html: string) {
  const metadata: Record<string, string> = {};

  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tagText = match[0] ?? "";
    const nameMatch = tagText.match(/(?:name|property)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const contentMatch = tagText.match(/content\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    if (nameMatch && contentMatch) {
      const rawName = nameMatch[1] ?? nameMatch[2] ?? nameMatch[3] ?? "";
      const rawValue = contentMatch[1] ?? contentMatch[2] ?? contentMatch[3] ?? "";
      if (rawName && rawValue) metadata[rawName.toLowerCase()] = rawValue;
    }
  }

  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tagText = match[0] ?? "";
    const relMatch = tagText.match(/rel\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    const hrefMatch = tagText.match(/href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    if (relMatch && hrefMatch) {
      const rel = (relMatch[1] ?? relMatch[2] ?? relMatch[3] ?? "").toLowerCase();
      const href = hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? "";
      if (rel && href) metadata[rel] = href;
    }
  }

  const canonical = metadata.canonical ?? metadata["og:url"] ?? metadata.url;
  const description = metadata.description ?? metadata["og:description"] ?? metadata["twitter:description"] ?? "";
  const author = metadata.author ?? metadata["article:author"] ?? metadata["twitter:creator"] ?? "";
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].trim()) : "";

  return { title, description: decodeHtmlEntities(description), author: decodeHtmlEntities(author), canonical: canonical ? decodeHtmlEntities(canonical) : undefined, meta: metadata };
}

function parseUrlParts(rawUrl: string) {
  try {
    const url = new URL(rawUrl);
    return {
      ok: true,
      href: url.href,
      origin: url.origin,
      protocol: url.protocol,
      hostname: url.hostname,
      host: url.host,
      port: url.port,
      username: url.username,
      password: url.password,
      pathname: url.pathname,
      path: url.pathname,
      search: url.search,
      query: url.search.replace(/^\?/, ""),
      fragment: url.hash.replace(/^#/, ""),
      hash: url.hash,
    };
  } catch {
    return { ok: false, error: `Invalid URL: ${rawUrl}` };
  }
}

function extractHtmlUrls(html: string, names: string[] = ["href", "src"]) {
  const urls = new Set<string>();
  for (const name of names) {
    for (const match of html.matchAll(new RegExp(`${name}=['\"]([^'\"]+)['\"]`, "gi"))) {
      const value = String(match[1] ?? "").trim();
      if (!value || value.startsWith("javascript:") || value.startsWith("mailto:")) continue;
      urls.add(value);
    }
  }
  return [...urls];
}

async function fetchUrlPayload(url: string, options: { bypass?: boolean; headers?: Record<string, string>; signal?: AbortSignal } = {}) {
  const payload = await proxyBuiltInFetch(url, options);
  return {
    ok: true,
    url: payload.url ?? url,
    status: payload.status ?? 200,
    contentType: payload.contentType ?? "text/plain",
    headers: payload.headers ?? {},
    text: typeof payload.text === "string" ? payload.text : "",
  };
}

const PYODIDE_CDN_BASE = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";

function parsePythonPackageNames(value: string[] | string | undefined): string[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
  return Array.from(new Set(
    list
      .map((entry) => String(entry).trim())
      .filter(Boolean)
      .map((entry) => entry.toLowerCase())
  ));
}

export function resetBrowserPythonRuntime() {
  if (typeof globalThis !== "undefined") {
    delete (globalThis as any).__novaBuiltInPyodide;
  }
  if (typeof window !== "undefined") {
    delete (window as any).__novaBuiltInPyodide;
  }
}

async function restoreInstalledPythonPackages(runtime: any) {
  const packages = loadInstalledPythonPackages();
  if (!packages.length) return;
  if (typeof runtime.loadPackage === "function") {
    try {
      await runtime.loadPackage(["micropip"]);
    } catch {
      // Re-install is best-effort and can safely continue.
    }
  }
  const pythonCode = `
import micropip
await micropip.install(${JSON.stringify(packages)})
print("pip ready")
`;
  await runPythonWithRuntime(runtime, pythonCode, 60_000);
}

async function ensureBrowserPythonRuntime() {
  const parentScopes = [globalThis, typeof window !== "undefined" ? window : null].filter(Boolean) as Array<{ __novaBuiltInPyodide?: any; loadPyodide?: (options: { indexURL?: string }) => Promise<any> }>;
  const scope = parentScopes.find((candidate) => !!candidate.__novaBuiltInPyodide || typeof candidate.loadPyodide === "function") ?? parentScopes[0] ?? {} as { __novaBuiltInPyodide?: any; loadPyodide?: (options: { indexURL?: string }) => Promise<any> };

  if (scope.__novaBuiltInPyodide) return scope.__novaBuiltInPyodide;

  for (const candidate of parentScopes) {
    if (typeof candidate.loadPyodide === "function") {
      const runtime = await candidate.loadPyodide({ indexURL: PYODIDE_CDN_BASE });
      candidate.__novaBuiltInPyodide = runtime;
      return runtime;
    }
  }

  if (typeof document !== "undefined" && typeof document.querySelector === "function" && typeof document.createElement === "function") {
    let script = document.querySelector("script[data-nova-pyodide='true']") as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement("script");
      script.src = `${PYODIDE_CDN_BASE}pyodide.js`;
      script.async = true;
      script.dataset.novaPyodide = "true";
      document.head.appendChild(script);
    }

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Python runtime failed to load in the browser.")), 25000);
      const waitForRuntime = () => {
        const factory = (globalThis as any).loadPyodide ?? (window as any)?.loadPyodide;
        if (typeof factory === "function") {
          clearTimeout(timeout);
          resolve();
          return;
        }
        setTimeout(waitForRuntime, 100);
      };
      waitForRuntime();
    });

    const pyodideFactory = (globalThis as any).loadPyodide ?? (window as any)?.loadPyodide;
    if (typeof pyodideFactory !== "function") {
      throw new Error("Python runtime factory is missing after the browser script loads.");
    }

    const runtime = await pyodideFactory({ indexURL: PYODIDE_CDN_BASE });
    (globalThis as any).__novaBuiltInPyodide = runtime;
    if (typeof window !== "undefined") {
      (window as any).__novaBuiltInPyodide = runtime;
    }
    await restoreInstalledPythonPackages(runtime);
    return runtime;
  }

  throw new Error("Python runtime is unavailable in this browser environment.");
}

function ensureBrowserPythonDirectory(runtime: any, directoryPath: string) {
  if (!directoryPath || directoryPath === "." || !runtime?.FS || typeof runtime.FS.mkdir !== "function") return;
  const segments = directoryPath.replace(/\\/g, "/").split("/").filter(Boolean);
  let current = "";
  for (const segment of segments) {
    current = `${current}/${segment}`;
    try {
      runtime.FS.mkdir(current, { recursive: true });
    } catch {
      // Directory already exists.
    }
  }
}

async function runPythonWithRuntime(runtime: any, code: string, timeoutMs = 60_000, signal?: AbortSignal) {
  const stdout: string[] = [];
  const stderr: string[] = [];

  if (signal?.aborted) {
    return { ok: false, stdout: "", stderr: "The operation was aborted.", error: "The operation was aborted." };
  }

  const previousStdout = typeof runtime.setStdout === "function" ? runtime.setStdout.bind(runtime) : null;
  const previousStderr = typeof runtime.setStderr === "function" ? runtime.setStderr.bind(runtime) : null;

  if (typeof runtime.setStdout === "function") {
    runtime.setStdout({ batched: (chunk: string) => stdout.push(chunk) });
  }
  if (typeof runtime.setStderr === "function") {
    runtime.setStderr({ batched: (chunk: string) => stderr.push(chunk) });
  }

  let timeout: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const interruptExecution = () => {
    try {
      if (typeof runtime.setInterruptBuffer === "function") {
        const buffer = new Uint8Array(1);
        runtime.setInterruptBuffer(buffer);
        buffer[0] = 1;
        setTimeout(() => {
          try { buffer[0] = 0; } catch {}
        }, 100);
      }
    } catch {}
  };

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        interruptExecution();
        reject(new Error("Python code timed out after 60 seconds and was terminated."));
      }, timeoutMs);
    });
    const abortPromise = signal
      ? new Promise<never>((_, reject) => {
          onAbort = () => {
            interruptExecution();
            reject(new DOMException("The operation was aborted.", "AbortError"));
          };
          signal.addEventListener("abort", onAbort, { once: true });
          if (signal.aborted) onAbort();
        })
      : new Promise<never>(() => {});

    const result = await Promise.race([runtime.runPythonAsync(code), timeoutPromise, abortPromise]);
    const textual = typeof result === "string" ? result : "";
    const output = stdout.join("") || textual.trim();
    return {
      ok: true,
      stdout: output.trimEnd(),
      stderr: stderr.join("").trimEnd(),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    /* When the error is a Python SyntaxError (most often caused by quotes in
       a python -c "..." inline command), append a clear self-correction hint
       so the model stops retrying the same broken approach. */
    const isSyntaxError = /SyntaxError/i.test(message);
    const hint = isSyntaxError
      ? "\n[HINT] SyntaxError detected. Do NOT retry with python -c. Use writeFile to save the code as a .py file, then run python script.py."
      : "";
    return {
      ok: false,
      stdout: stdout.join(""),
      stderr: `${stderr.join("")}${message}${hint}`,
      error: `${message}${hint}`,
    };
  } finally {
    if (timeout) clearTimeout(timeout);
    if (onAbort && signal) signal.removeEventListener("abort", onAbort);
    if (previousStdout) runtime.setStdout = previousStdout;
    if (previousStderr) runtime.setStderr = previousStderr;
  }
}

export async function runPythonInBrowser(code: string, timeoutMs = 60_000, signal?: AbortSignal) {
  const runtime = await ensureBrowserPythonRuntime();
  return runPythonWithRuntime(runtime, code, timeoutMs, signal);
}


async function executeBrowserPythonCode(code: string, signal?: AbortSignal) {
  return runPythonInBrowser(code, 60_000, signal);
}

async function executeBrowserPythonScript(chatId: string, scriptPath: string, args: string[] = [], signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
  const normalized = normalizeBrowserAgentPath(scriptPath);
  const file = readBuiltInAgentFile(chatId, normalized);
  const runtime = await ensureBrowserPythonRuntime();
  // normalizeBrowserAgentPath already strips "./" and "../", so the remaining
  // cleanup (repeated slashes, trailing slash) is handled before we get here.
  let scriptInWorkspace = true;
  const pyodidePath = `/workspace/${normalized}`;
  const directory = pyodidePath.split("/").slice(0, -1).join("/") || "/workspace";

  /*
   * Pyodide's filesystem is Emscripten's, and its FS calls (mkdir/writeFile)
   * reject with plain objects rather than Error instances. The "Run code"
   * button never touches the FS, which is exactly why it worked while this
   * path failed with a generic, non-diagnosable error.
   *
   * The FS write exists so the script can open sibling files by relative
   * path. When it fails we must not keep pointing runpy at a file that is
   * not there -- that produced a bare "FileNotFoundError: /workspace/x.py"
   * traceback. Run the source directly instead so the script still executes.
   */
  try {
    ensureBrowserPythonDirectory(runtime, directory);
    if (runtime.FS && typeof runtime.FS.writeFile === "function") {
      /* Write the script itself */
      runtime.FS.writeFile(pyodidePath, file.content);

      /* Also sync all other workspace files into Pyodide's FS so that
         scripts can open sibling data files with relative paths (e.g.
         open("data.csv")). Without this, any file access inside the
         script failed with FileNotFoundError even when the file existed
         in the NOVA workspace. */
      const workspace = loadBuiltInAgentWorkspace(chatId);
      for (const [filePath, _] of Object.entries(workspace.files)) {
        const normalizedSibling = normalizeBrowserAgentPath(filePath);
        if (normalizedSibling === normalized) continue; // already written above
        const siblingContent = readWorkspaceFileContent(workspace, normalizedSibling);
        const siblingPyodidePath = `/workspace/${normalizedSibling}`;
        const siblingDir = siblingPyodidePath.split("/").slice(0, -1).join("/") || "/workspace";
        try {
          ensureBrowserPythonDirectory(runtime, siblingDir);
          runtime.FS.writeFile(siblingPyodidePath, siblingContent);
        } catch {
          /* Best-effort: skip files that can't be written (e.g. binary blobs) */
        }
      }
    } else {
      scriptInWorkspace = false;
    }
  } catch {
    scriptInWorkspace = false;
  }

  if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
  if (scriptInWorkspace) {
    const argv = JSON.stringify([pyodidePath, ...args]);
    const pythonCode = `
import runpy
import sys
sys.argv = ${argv}
runpy.run_path(${JSON.stringify(pyodidePath)}, run_name="__main__")
`;
    return executeBrowserPythonCode(pythonCode, signal);
  }

  /*
   * Executed inline: unindent rather than wrap in a function, so the script
   * keeps module-level semantics (top-level await, module globals, name guard).
   */
  const argv = JSON.stringify([pyodidePath, ...args]);
  const pythonCode = `
import sys
sys.argv = ${argv}
${file.content}
`;
  return executeBrowserPythonCode(pythonCode, signal);
}

async function executeBrowserPythonPip(args: string[], signal?: AbortSignal) {
  const packages = parsePythonPackageNames(args.filter((value) => value !== "-m" && value !== "pip" && value !== "pip3"));
  if (packages.length === 0) throw new Error("Usage: pip install <package> or python -m pip install <package>");
  const runtime = await ensureBrowserPythonRuntime();
  const loadPackage = typeof runtime.loadPackage === "function" ? runtime.loadPackage : null;
  if (loadPackage) {
    try {
      await loadPackage(["micropip"]);
    } catch {
      // Ignored: some browsers already expose micropip via the starter runtime.
    }
  }

  const pythonCode = `
import micropip
await micropip.install(${JSON.stringify(packages)})
print("pip ready")
`;
  const result = await runPythonInBrowser(pythonCode, 60_000, signal);
  if (result.ok) {
    const next = Array.from(new Set([...loadInstalledPythonPackages(), ...packages]));
    saveInstalledPythonPackages(next);
  }
  return result;
}

export async function executeBuiltInAgentTool(chatId: string, toolName: string, input: Record<string, unknown> | string = {}, signal?: AbortSignal) {
  const name = typeof toolName === "string" ? toolName.trim() : "";
  if (!name) return { ok: false, error: "A built-in agent tool name is required." };

  let parsedInput: Record<string, unknown> = {};
  if (typeof input === "string") {
    try {
      parsedInput = JSON.parse(input) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        error: 'Malformed tool input: expected a JSON object like {"path":"file.py","content":"print(\'hi\')"}.',
      };
    }
  } else if (input && typeof input === "object") {
    parsedInput = input as Record<string, unknown>;
  }

  switch (name) {
    case "listWorkspace": {
      const path = typeof parsedInput.path === "string" ? parsedInput.path : ".";
      const recursive = Boolean(parsedInput.recursive);
      const maxDepth = Math.max(1, Math.min(Number(parsedInput.maxDepth) || 2, 6));
      const listing = await listBuiltInAgentWorkspace(chatId, { path, recursive, maxDepth });
      return { ...listing, stdout: JSON.stringify(listing) };
    }
    case "searchFiles": {
      const query = typeof parsedInput.query === "string" ? parsedInput.query : "";
      if (!query.trim()) return { ok: false, error: "A search query is required." };
      const result = searchBuiltInAgentFiles(chatId, {
        query,
        path: typeof parsedInput.path === "string" ? parsedInput.path : ".",
        filePattern: typeof parsedInput.filePattern === "string" ? parsedInput.filePattern : undefined,
        maxResults: Number(parsedInput.maxResults) || 50,
      });
      return { ...result, stdout: JSON.stringify(result) };
    }
    case "runCommand": {
      const command = typeof parsedInput.command === "string" ? parsedInput.command : "";
      const cwd = typeof parsedInput.cwd === "string" ? parsedInput.cwd : undefined;
      if (!command.trim()) {
        return { ok: false, error: "A browser-side command is required." };
      }
      try {
        return await executeBuiltInAgentCommand(chatId, command, cwd, signal);
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }
    case "readFile": {
      const path = typeof parsedInput.path === "string" ? parsedInput.path : ".";
      const offset = Number(parsedInput.offset) || 0;
      const limit = Number(parsedInput.limit) || 20000;
      try {
        return readBuiltInAgentFile(chatId, path, offset, limit);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
    case "writeFile": {
      const path = typeof parsedInput.path === "string" ? parsedInput.path : "";
      const contentValue = parsedInput.content;
      const content = typeof contentValue === "string" ? contentValue : contentValue === undefined ? undefined : String(contentValue);

      if (!path || content === undefined) {
        return {
          ok: false,
          error: 'Malformed writeFile input: both "path" and "content" are required in the same object. Example: {"path":"script.py","content":"print(\'hi\')"}.',
        };
      }
      return writeBuiltInAgentFile(chatId, path, content);
    }
    case "readFileRange": {
      const path = typeof parsedInput.path === "string" ? parsedInput.path : ".";
      const startLine = Number(parsedInput.startLine) || 1;
      const endLine = Number.isFinite(Number(parsedInput.endLine)) ? Number(parsedInput.endLine) : Number.MAX_SAFE_INTEGER;
      try {
        return readBuiltInAgentFileRange(chatId, path, startLine, endLine);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
    case "getFileInfo": {
      const path = typeof parsedInput.path === "string" ? parsedInput.path : ".";
      const info = getBuiltInAgentFileInfo(chatId, path);
      return info.ok ? { ...info, stdout: JSON.stringify(info) } : { ok: false, error: info.error };
    }
    case "fileExists": {
      const path = typeof parsedInput.path === "string" ? parsedInput.path : ".";
      const workspace = loadBuiltInAgentWorkspace(chatId);
      const normalized = normalizeBrowserAgentPath(path);
      const exists = Object.prototype.hasOwnProperty.call(workspace.files, normalized) || workspace.dirs.includes(normalized) || workspace.dirs.some((dir) => dir.startsWith(`${normalized}/`));
      return { ok: true, path: normalized, exists, stdout: JSON.stringify({ path: normalized, exists }) };
    }
    case "getWorkspaceInfo": {
      const info = getBuiltInAgentWorkspaceInfo(chatId);
      return { ...info, stdout: JSON.stringify(info) };
    }
    case "createDirectory": {
      const path = typeof parsedInput.path === "string" ? parsedInput.path : ".";
      const workspace = loadBuiltInAgentWorkspace(chatId);
      const normalized = normalizeBrowserAgentPath(path);
      if (normalized !== ".") ensureBrowserAgentDirectory(workspace, normalized);
      saveBuiltInAgentWorkspace(chatId, workspace);
      return { ok: true, path: normalized, stdout: JSON.stringify({ path: normalized, created: normalized !== "." }) };
    }
    case "summarizeDirectory": {
      const path = typeof parsedInput.path === "string" ? parsedInput.path : ".";
      const summary = summarizeBuiltInAgentDirectory(chatId, path);
      return { ...summary, stdout: JSON.stringify(summary) };
    }
    default:
      return { ok: false, error: `Unsupported built-in tool: ${name}` };
  }
}
export async function executeBuiltInAgentCommand(chatId: string, command: string, cwd?: string, signal?: AbortSignal) {
  const trimmed = command.trim();
  if (signal?.aborted) throw new DOMException("The operation was aborted.", "AbortError");
  if (!trimmed) {
    return { ok: false, error: "A browser-side command is required." };
  }

  const tokens = trimmed.match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? [];
  const action = (tokens[0] ?? "").toLowerCase();
  const args = tokens.slice(1).map((token) => token.replace(/^['"]|['"]$/g, ""));

  switch (action) {
    case "ls":
    case "list": {
      const target = args[0] ?? cwd ?? ".";
      const listing = await listBuiltInAgentWorkspace(chatId, { path: target, recursive: trimmed.includes("--recursive"), maxDepth: 2 });
      return { ...listing, stdout: JSON.stringify(listing) };
    }
    case "pwd":
      return { ok: true, cwd: cwd ?? ".", stdout: cwd ?? "." };
    case "cat": {
      const target = args[0] ?? ".";
      const file = readBuiltInAgentFile(chatId, target);
      return { ok: true, stdout: file.content, path: normalizeBrowserAgentPath(target) };
    }
    case "readfilerange":
    case "read-file-range":
    case "readFileRange": {
      const target = args[0] ?? ".";
      const start = Number(args[1] ?? 1);
      const endProvided = Number(args[2] ?? Number.MAX_SAFE_INTEGER);
      const end = args[2] && Number(args[1]) === Number(args[2])
        ? start + Number(args[2]) - 1
        : endProvided >= start
          ? endProvided
          : start;
      return readBuiltInAgentFileRange(chatId, target, start, end);
    }
    case "stat": {
      const target = args[0] ?? ".";
      const info = getBuiltInAgentFileInfo(chatId, target);
      return info.ok ? { ...info, stdout: JSON.stringify(info) } : { ok: false, error: info.error };
    }
    case "file": {
      const target = args[0] ?? ".";
      const workspace = loadBuiltInAgentWorkspace(chatId);
      const normalized = normalizeBrowserAgentPath(target);
      const exists = Object.prototype.hasOwnProperty.call(workspace.files, normalized);
      if (!exists) return { ok: false, error: `File not found: ${normalized}` };
      const contents = workspace.files[normalized];
      const maybeJson = (() => { try { JSON.parse(contents); return "json"; } catch { return "text"; } })();
      return { ok: true, path: normalized, type: maybeJson === "json" ? "json" : "text", stdout: maybeJson === "json" ? "JSON" : "text/plain" };
    }
    case "head": {
      const target = args[0] ?? ".";
      const count = Number(args[1] ?? 10);
      const file = readBuiltInAgentFile(chatId, target);
      const lines = textToLines(file.content).slice(0, Math.max(1, count));
      return { ok: true, stdout: lines.join("\n"), path: normalizeBrowserAgentPath(target) };
    }
    case "tail": {
      const target = args[0] ?? ".";
      const count = Number(args[1] ?? 10);
      const file = readBuiltInAgentFile(chatId, target);
      const lines = textToLines(file.content);
      return { ok: true, stdout: lines.slice(-Math.max(1, count)).join("\n"), path: normalizeBrowserAgentPath(target) };
    }
    case "wc": {
      const target = args[0] ?? ".";
      const file = readBuiltInAgentFile(chatId, target);
      const text = file.content;
      const lines = textToLines(text).length;
      const words = text.trim() ? text.split(/\s+/).filter(Boolean).length : 0;
      const bytes = new TextEncoder().encode(text).length;
      return { ok: true, path: normalizeBrowserAgentPath(target), lines, words, bytes, stdout: `${lines} ${words} ${bytes}` };
    }
    case "diff": {
      const source = normalizeBrowserAgentPath(args[0] || ".");
      const target = normalizeBrowserAgentPath(args[1] || ".");
      const a = readBuiltInAgentFile(chatId, source).content;
      const b = readBuiltInAgentFile(chatId, target).content;
      const linesA = textToLines(a);
      const linesB = textToLines(b);
      const diff = [] as string[];
      const max = Math.max(linesA.length, linesB.length);
      for (let index = 0; index < max; index += 1) {
        if (linesA[index] !== linesB[index]) {
          diff.push(`- ${linesA[index] ?? ""}`);
          diff.push(`+ ${linesB[index] ?? ""}`);
        }
      }
      return { ok: true, stdout: diff.join("\n") || "files are identical", same: diff.length === 0 };
    }
    case "tree": {
      const target = args[0] ?? ".";
      const output = buildWorkspaceTree(chatId, target);
      return { ok: true, stdout: output, path: normalizeBrowserAgentPath(target) };
    }
    case "realpath": {
      const target = args[0] ?? ".";
      return { ok: true, path: normalizeBrowserAgentPath(target), stdout: normalizeBrowserAgentPath(target) };
    }
    case "which": {
      const name = normalizeBrowserAgentPath(args.filter(Boolean).join(" "));
      if (!name || name === ".") throw new Error("Usage: which <file-name>");
      const matches: string[] = [];
      for (const filePath of Object.keys(loadBuiltInAgentWorkspace(chatId).files)) {
        const normalized = normalizeBrowserAgentPath(filePath);
        const segments = normalized.split("/");
        // Accept a plain file name ("dice_sim.py"), an extensionless name
        // ("dice_sim"), or an exact workspace path so "which" stays useful
        // whether the model remembers the file's extension or not.
        const base = segments[segments.length - 1] ?? "";
        const stem = base.includes(".") ? base.slice(0, base.lastIndexOf(".")) : base;
        if (normalized === name || base === name || stem === name) matches.push(normalized);
      }
      matches.sort();
      if (matches.length === 0) return { ok: false, error: `not found: ${name}` };
      return { ok: true, name, matches, stdout: matches.join("\n") };
    }
    case "du": {
      const target = args[0] ?? ".";
      const workspace = loadBuiltInAgentWorkspace(chatId);
      const files = Object.keys(workspace.files).filter((filePath) => normalizeBrowserAgentPath(filePath) === target || normalizeBrowserAgentPath(filePath).startsWith(`${normalizeBrowserAgentPath(target)}/`));
      const total = files.reduce((sum, filePath) => sum + new TextEncoder().encode(workspace.files[filePath]).length, 0);
      return { ok: true, path: normalizeBrowserAgentPath(target), size: total, stdout: `${total}` };
    }
    case "sort": {
      const target = args[0] ?? ".";
      const file = readBuiltInAgentFile(chatId, target);
      const sorted = sortLines(file.content);
      return { ok: true, stdout: sorted, path: normalizeBrowserAgentPath(target) };
    }
    case "uniq": {
      const target = args[0] ?? ".";
      const file = readBuiltInAgentFile(chatId, target);
      return { ok: true, stdout: dedupeLines(file.content), path: normalizeBrowserAgentPath(target) };
    }
    case "cut": {
      const target = args[0] ?? ".";
      const delimiter = args[1] && args[1] !== "-d" ? args[1] : ",";
      const field = Number(args[2] ?? 1);
      const file = readBuiltInAgentFile(chatId, target);
      const lines = textToLines(file.content).map((line) => line.split(delimiter)[Math.max(0, field - 1)] ?? "");
      return { ok: true, stdout: lines.join("\n"), path: normalizeBrowserAgentPath(target) };
    }
    case "tr": {
      const target = args[0] ?? ".";
      const file = readBuiltInAgentFile(chatId, target);
      const text = file.content;
      const source = args[1] ?? "";
      const dest = args[2] ?? "";
      const transformed = source && dest ? text.replace(new RegExp(source, "g"), dest) : text;
      return { ok: true, stdout: transformed, path: normalizeBrowserAgentPath(target) };
    }
    case "sed": {
      const target = args[0] ?? ".";
      const pattern = args[1] ?? "";
      const replacement = args[2] ?? "";
      const file = readBuiltInAgentFile(chatId, target);
      const rewritten = pattern ? file.content.replace(pattern, replacement) : file.content;
      return { ok: true, stdout: rewritten, path: normalizeBrowserAgentPath(target) };
    }
    case "awk": {
      const target = args[0] ?? ".";
      const file = readBuiltInAgentFile(chatId, target);
      const lines = textToLines(file.content);
      const values = lines.map((line) => line.split(/\s+/).filter(Boolean)).flat();
      return { ok: true, stdout: values.join("\n"), path: normalizeBrowserAgentPath(target) };
    }
    case "xargs": {
      const target = args[0] ?? ".";
      const file = readBuiltInAgentFile(chatId, target);
      const items = file.content.split(/\s+/).filter(Boolean);
      return { ok: true, stdout: JSON.stringify(items), path: normalizeBrowserAgentPath(target) };
    }
    case "grep": {
      const query = args[0] ?? "";
      const target = args[1] ?? ".";
      const result = searchBuiltInAgentFiles(chatId, { query, path: target, maxResults: 50 });
      return { ok: true, stdout: JSON.stringify(result), results: result.results };
    }
    case "python":
    case "python3":
    case "py": {
      const pythonArgs = args.length > 0 ? args : [];
      if (pythonArgs.length === 0) throw new Error("Usage: python <script.py> | python -c \"code\" | python -m pip install <package>");
      if (pythonArgs[0] === "-c" || pythonArgs[0] === "--command") {
        const code = pythonArgs.slice(1).join(" ");
        if (!code.trim()) throw new Error("A Python command is required.");
        return executeBrowserPythonCode(code, signal);
      }
      if (pythonArgs[0] === "-m" || pythonArgs[0] === "--module") {
        if (pythonArgs[1] === "pip" || pythonArgs[1] === "pip3") return executeBrowserPythonPip(pythonArgs.slice(2), signal);
        const moduleName = pythonArgs[1];
        if (!moduleName) throw new Error("A Python module name is required.");
        const pythonCode = `
import runpy
import sys
sys.argv = ${JSON.stringify([moduleName, ...pythonArgs.slice(2)])}
runpy.run_module(${JSON.stringify(moduleName)}, run_name="__main__")
`;
        return executeBrowserPythonCode(pythonCode, signal);
      }
      // Handle python --version, --help, -V etc.
      if (pythonArgs[0] === "--version" || pythonArgs[0] === "-V") {
        return executeBrowserPythonCode("import sys; print(f'Python {sys.version}')", signal);
      }
      if (pythonArgs[0] === "--help" || pythonArgs[0] === "-h") {
        return { ok: true, stdout: "Python (Pyodide browser runtime). Usage: python <script.py> | python -c \"code\" | python -m pip install <package>" };
      }
      // If the first arg starts with "-", it's a flag, not a file path — run as inline code
      if (pythonArgs[0].startsWith("-")) {
        return { ok: false, error: `Unsupported Python flag: ${pythonArgs[0]}. Use python <script.py>, python -c "code", or python -m <module>.` };
      }
      return executeBrowserPythonScript(chatId, pythonArgs[0], pythonArgs.slice(1), signal);
    }
    case "pip":
    case "pip3": {
      return executeBrowserPythonPip(args, signal);
    }
    case "find": {
      const workspace = loadBuiltInAgentWorkspace(chatId);
      const target = normalizeBrowserAgentPath(args[0] ?? cwd ?? ".");
      const namePattern = args.find((arg, index) => index > 0 && arg === "-name" && args[index + 1]) ? args[args.indexOf("-name") + 1] : undefined;
      const matches: string[] = [];
      for (const filePath of Object.keys(workspace.files)) {
        const normalized = normalizeBrowserAgentPath(filePath);
        if (target !== "." && normalized !== target && !normalized.startsWith(`${target}/`)) continue;
        if (!namePattern) {
          matches.push(normalized);
          continue;
        }
        const matcher = new RegExp(`^${namePattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
        if (matcher.test(normalized.split("/").pop() ?? "")) matches.push(normalized);
      }
      return { ok: true, path: target, matches: matches.sort(), stdout: JSON.stringify({ path: target, matches: matches.sort() }) };
    }
    case "mkdir": {
      const workspace = loadBuiltInAgentWorkspace(chatId);
      const directory = normalizeBrowserAgentPath(args[0] || ".");
      if (directory !== ".") ensureBrowserAgentDirectory(workspace, directory);
      saveBuiltInAgentWorkspace(chatId, workspace);
      return { ok: true, stdout: JSON.stringify({ path: directory, created: directory !== "." }) };
    }
    case "touch": {
      const workspace = loadBuiltInAgentWorkspace(chatId);
      const target = normalizeBrowserAgentPath(args[0] || ".");
      if (target === ".") throw new Error("A target file path is required for touch.");
      const breadcrumb = target.split("/").slice(0, -1).join("/");
      const wasMissing = !(target in workspace.files);
      if (breadcrumb) ensureBrowserAgentDirectory(workspace, breadcrumb);
      if (wasMissing) workspace.files[target] = "";
      saveBuiltInAgentWorkspace(chatId, workspace);
      return { ok: true, stdout: JSON.stringify({ path: target, created: wasMissing }) };
    }
    case "cp": {
      const workspace = loadBuiltInAgentWorkspace(chatId);
      const source = normalizeBrowserAgentPath(args[0] || ".");
      const destination = normalizeBrowserAgentPath(args[1] || ".");
      if (!source || source === "." || !destination || destination === ".") throw new Error("Usage: cp <source> <destination>");
      if (!(source in workspace.files)) throw new Error(`File not found: ${source}`);
      const sourceContent = readWorkspaceFileContent(workspace, source);
      const breadcrumb = destination.split("/").slice(0, -1).join("/");
      if (breadcrumb) ensureBrowserAgentDirectory(workspace, breadcrumb);
      workspace.files[destination] = sourceContent.length > 0 ? sourceContent : "";
      if (workspace.metadata?.[source]) {
        workspace.metadata[destination] = {
          ...workspace.metadata[source],
          source: workspace.metadata[source].source ?? sourceContent,
        };
      }
      saveBuiltInAgentWorkspace(chatId, workspace);
      return { ok: true, stdout: JSON.stringify({ from: source, to: destination, bytesCopied: sourceContent.length }) };
    }
    case "mv":
    case "rename": {
      const workspace = loadBuiltInAgentWorkspace(chatId);
      const source = normalizeBrowserAgentPath(args[0] || ".");
      const destination = normalizeBrowserAgentPath(args[1] || ".");
      if (!source || source === "." || !destination || destination === ".") throw new Error("Usage: mv <source> <destination>");
      if (!(source in workspace.files)) throw new Error(`File not found: ${source}`);
      const sourceContent = readWorkspaceFileContent(workspace, source);
      const breadcrumb = destination.split("/").slice(0, -1).join("/");
      if (breadcrumb) ensureBrowserAgentDirectory(workspace, breadcrumb);
      workspace.files[destination] = sourceContent.length > 0 ? sourceContent : "";
      if (workspace.metadata?.[source]) {
        workspace.metadata[destination] = {
          ...workspace.metadata[source],
          source: workspace.metadata[source].source ?? sourceContent,
        };
      }
      delete workspace.files[source];
      if (workspace.metadata) delete workspace.metadata[source];
      saveBuiltInAgentWorkspace(chatId, workspace);
      return { ok: true, stdout: JSON.stringify({ from: source, to: destination, moved: true }) };
    }
    case "rm": {
      const workspace = loadBuiltInAgentWorkspace(chatId);
      const target = normalizeBrowserAgentPath(args[0] || ".");
      if (target && target !== ".") {
        delete workspace.files[target];
        workspace.dirs = workspace.dirs.filter((dir) => dir !== target && !dir.startsWith(`${target}/`));
      }
      saveBuiltInAgentWorkspace(chatId, workspace);
      return { ok: true, stdout: JSON.stringify({ path: target, removed: true }) };
    }
    case "fileexists":
    case "file-exists":
    case "exists": {
      const target = normalizeBrowserAgentPath(args[0] || ".");
      const workspace = loadBuiltInAgentWorkspace(chatId);
      const exists = Object.prototype.hasOwnProperty.call(workspace.files, target) || workspace.dirs.includes(target) || workspace.dirs.some((dir) => dir.startsWith(`${target}/`));
      return { ok: true, path: target, exists, stdout: JSON.stringify({ path: target, exists }) };
    }
    case "create-directory":
    case "mkdirs":
    case "createdir": {
      return executeBuiltInAgentCommand(chatId, `mkdir ${args.join(" ")}`, cwd, signal);
    }
    case "summary":
    case "summarizedirectory":
    case "summarizeDirectory": {
      const target = args[0] ?? ".";
      const summary = summarizeBuiltInAgentDirectory(chatId, target);
      return { ...summary, stdout: JSON.stringify(summary) };
    }
    case "workspaceinfo":
    case "getWorkspaceInfo": {
      const workspaceInfo = getBuiltInAgentWorkspaceInfo(chatId);
      return { ...workspaceInfo, stdout: JSON.stringify(workspaceInfo) };
    }
    case "fetch":
    case "fetch-url":
    case "fetchurl": {
      const positional: string[] = [];
      const headers: Record<string, string> = {};
      let useBypass = false;

      for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        if (!arg) continue;
        if (arg === "--bypass" || arg === "--bypass-guard" || arg === "--allow-private") {
          useBypass = true;
          continue;
        }
        if (arg === "--header") {
          const next = args[index + 1];
          if (next) {
            const separatorIndex = next.indexOf(":");
            if (separatorIndex >= 0) {
              const name = next.slice(0, separatorIndex).trim();
              const value = next.slice(separatorIndex + 1).trim();
              if (name) headers[name] = value;
            }
            index += 1;
          }
          continue;
        }
        if (arg.startsWith("--header=")) {
          const raw = arg.slice("--header=".length);
          const separatorIndex = raw.indexOf(":");
          if (separatorIndex >= 0) {
            const name = raw.slice(0, separatorIndex).trim();
            const value = raw.slice(separatorIndex + 1).trim();
            if (name) headers[name] = value;
          }
          continue;
        }
        positional.push(arg);
      }

      const url = positional[0];
      if (!url) throw new Error("Usage: fetch [--bypass] [--header \"Header: value\"] <url> [target-file]");
      try {
        new URL(url);
      } catch {
        throw new Error(`Invalid URL: ${url}`);
      }
      const candidate = new URL(url);
      if (!candidate.protocol.startsWith("http")) throw new Error("Only http and https URLs are allowed in built-in mode.");

      const targetPath = positional[1] ? normalizeBrowserAgentPath(positional[1]) : undefined;
      const payload = await proxyBuiltInFetch(candidate.toString(), { bypass: useBypass, headers, signal });
      const text = typeof payload.text === "string" ? payload.text : "";
      if (targetPath && targetPath !== ".") {
        writeBuiltInAgentFile(chatId, targetPath, text);
      }
      return {
        ok: true,
        url: payload.url ?? candidate.toString(),
        status: payload.status ?? 200,
        contentType: payload.contentType ?? "text/plain",
        bytes: text.length,
        path: targetPath ?? null,
        stdout: text,
      };
    }
    case "checkurl": {
      const url = args[0];
      if (!url) throw new Error("Usage: checkUrl <url>");
      const payload = await fetchUrlPayload(url, { signal });
      const reachable = payload.status >= 200 && payload.status < 400;
      return { ok: true, url: payload.url, status: payload.status, reachable, stdout: JSON.stringify({ url: payload.url, status: payload.status, reachable }) };
    }
    case "geturlheaders":
    case "get-url-headers": {
      const url = args[0];
      if (!url) throw new Error("Usage: getUrlHeaders <url>");
      const payload = await fetchUrlPayload(url, { signal });
      return { ok: true, url: payload.url, headers: payload.headers, stdout: JSON.stringify(payload.headers) };
    }
    case "geturlstatus":
    case "get-url-status": {
      const url = args[0];
      if (!url) throw new Error("Usage: getUrlStatus <url>");
      const payload = await fetchUrlPayload(url, { signal });
      return { ok: true, url: payload.url, status: payload.status, stdout: JSON.stringify({ url: payload.url, status: payload.status }) };
    }
    case "getredirecturl":
    case "get-redirect-url": {
      const url = args[0];
      if (!url) throw new Error("Usage: getRedirectUrl <url>");
      const payload = await fetchUrlPayload(url, { signal });
      return { ok: true, url: payload.url, redirectUrl: payload.url, stdout: payload.url };
    }
    case "getpagetitle":
    case "get-page-title": {
      const url = args[0];
      if (!url) throw new Error("Usage: getPageTitle <url>");
      const payload = await fetchUrlPayload(url, { signal });
      const title = (payload.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i) ?? [])[1] ?? "";
      const normalizedTitle = decodeHtmlEntities(title.trim());
      return { ok: true, url: payload.url, title: normalizedTitle, stdout: normalizedTitle };
    }
    case "getpagetext":
    case "get-page-text": {
      const url = args[0];
      if (!url) throw new Error("Usage: getPageText <url>");
      const payload = await fetchUrlPayload(url, { signal });
      const text = extractTextFromHtml(payload.text);
      return { ok: true, url: payload.url, text, stdout: text };
    }
    case "getpagehtml":
    case "get-page-html": {
      const url = args[0];
      if (!url) throw new Error("Usage: getPageHtml <url>");
      const payload = await fetchUrlPayload(url, { signal });
      return { ok: true, url: payload.url, html: payload.text, stdout: payload.text };
    }
    case "getpagemetadata":
    case "get-page-metadata": {
      const url = args[0];
      if (!url) throw new Error("Usage: getPageMetadata <url>");
      const payload = await fetchUrlPayload(url, { signal });
      const metadata = parseHtmlMetadata(payload.text);
      return { ok: true, url: payload.url, ...metadata, stdout: JSON.stringify(metadata) };
    }
    case "extractlinks":
    case "extract-links": {
      const url = args[0];
      if (!url) throw new Error("Usage: extractLinks <url>");
      const payload = await fetchUrlPayload(url, { signal });
      const links = extractHtmlUrls(payload.text);
      return { ok: true, url: payload.url, links, stdout: JSON.stringify(links) };
    }
    case "extractimages":
    case "extract-images": {
      const url = args[0];
      if (!url) throw new Error("Usage: extractImages <url>");
      const payload = await fetchUrlPayload(url, { signal });
      const images = extractHtmlUrls(payload.text, ["src"]).filter((value) => /\.(png|jpg|jpeg|gif|webp|svg|avif|bmp)(\?.*)?$/i.test(value) || value.includes("image"));
      return { ok: true, url: payload.url, images, stdout: JSON.stringify(images) };
    }
    case "extractresources":
    case "extract-resources": {
      const url = args[0];
      if (!url) throw new Error("Usage: extractResources <url>");
      const payload = await fetchUrlPayload(url, { signal });
      const resources = extractHtmlUrls(payload.text, ["href", "src"]);
      return { ok: true, url: payload.url, resources, stdout: JSON.stringify(resources) };
    }
    case "fetchjson":
    case "fetch-json": {
      const url = args[0];
      if (!url) throw new Error("Usage: fetchJson <url>");
      const payload = await fetchUrlPayload(url, { signal });
      let data: unknown;
      try {
        data = JSON.parse(payload.text);
      } catch {
        throw new Error(`Response from ${url} is not valid JSON.`);
      }
      return { ok: true, url: payload.url, data, stdout: JSON.stringify(data) };
    }
    case "fetchxml":
    case "fetch-xml": {
      const url = args[0];
      if (!url) throw new Error("Usage: fetchXml <url>");
      const payload = await fetchUrlPayload(url, { signal });
      return { ok: true, url: payload.url, xml: payload.text, stdout: payload.text };
    }
    case "getrobotstxt":
    case "get-robots-txt": {
      const url = args[0];
      if (!url) throw new Error("Usage: getRobotsTxt <url>");
      const baseUrl = new URL(url);
      const payload = await fetchUrlPayload(`${baseUrl.origin}/robots.txt`, { signal });
      return { ok: true, url: payload.url, text: payload.text, stdout: payload.text };
    }
    case "getsitemap":
    case "get-sitemap": {
      const url = args[0];
      if (!url) throw new Error("Usage: getSitemap <url>");
      const baseUrl = new URL(url);
      const payload = await fetchUrlPayload(`${baseUrl.origin}/sitemap.xml`, { signal });
      return { ok: true, url: payload.url, text: payload.text, stdout: payload.text };
    }
    case "parseurl":
    case "parse-url": {
      const url = args[0];
      if (!url) throw new Error("Usage: parseUrl <url>");
      const parsed = parseUrlParts(url);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      const { ok: _ok, ...rest } = parsed;
      return { ok: true, ...rest, stdout: JSON.stringify(rest) };
    }
    case "validateurl":
    case "validate-url": {
      const url = args[0];
      if (!url) throw new Error("Usage: validateUrl <url>");
      const parsed = parseUrlParts(url);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      const protocol = parsed.protocol ?? "";
      const valid = ["http:", "https:"].includes(protocol);
      return { ok: true, valid, protocol, hostname: parsed.hostname, href: parsed.href, stdout: JSON.stringify({ valid, protocol, url }) };
    }
    case "normalizeurl":
    case "normalize-url": {
      const url = args[0];
      if (!url) throw new Error("Usage: normalizeUrl <url>");
      const parsed = parseUrlParts(url);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      return { ok: true, normalizedUrl: parsed.href, stdout: parsed.href };
    }
    case "resolveurl":
    case "resolve-url": {
      const base = args[0];
      const relative = args[1];
      if (!base || !relative) throw new Error("Usage: resolveUrl <base-url> <relative-url>");
      const resolved = new URL(relative, base).toString();
      return { ok: true, url: resolved, stdout: resolved };
    }
    case "buildurl":
    case "build-url": {
      const maybeJson = args[0] ?? "";
      if (maybeJson.startsWith("{")) {
        const input = JSON.parse(maybeJson) as Record<string, string>;
        const base = input.baseUrl ?? input.base ?? input.href ?? "https://example.com";
        const path = input.path ?? "/";
        const query = input.query ? `?${input.query}` : "";
        const hash = input.fragment ? `#${input.fragment}` : input.hash ? `#${input.hash}` : "";
        const built = new URL(path, base).toString();
        return { ok: true, url: `${built}${query}${hash}`.replace(/\?$/, ""), stdout: `${built}${query}${hash}`.replace(/\?$/, "") };
      }
      const url = args[0];
      if (!url) throw new Error("Usage: buildUrl <url>");
      return { ok: true, url, stdout: url };
    }
    case "encodeurl":
    case "encode-url": {
      const value = args.join(" ");
      if (!value) throw new Error("Usage: encodeUrl <value>");
      const encoded = encodeURIComponent(value);
      return { ok: true, encoded, stdout: encoded };
    }
    case "decodeurl":
    case "decode-url": {
      const value = args.join(" ");
      if (!value) throw new Error("Usage: decodeUrl <value>");
      const decoded = decodeURIComponent(value);
      return { ok: true, decoded, stdout: decoded };
    }
    case "parsequery":
    case "parse-query": {
      const url = args[0];
      if (!url) throw new Error("Usage: parseQuery <url>");
      const parsed = parseUrlParts(url);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      const href = parsed.href ?? url;
      const params = Object.fromEntries(new URL(href).searchParams.entries());
      return { ok: true, params, stdout: JSON.stringify(params) };
    }
    case "getqueryparam":
    case "get-query-param": {
      const url = args[0];
      const key = args[1];
      if (!url || !key) throw new Error("Usage: getQueryParam <url> <key>");
      const parsed = parseUrlParts(url);
      if (!parsed.ok) return { ok: false, error: parsed.error };
      const href = parsed.href ?? url;
      const value = new URL(href).searchParams.get(key);
      return { ok: true, key, value, stdout: value ?? "" };
    }
    case "setqueryparam":
    case "set-query-param": {
      const url = args[0];
      const key = args[1];
      const value = args.slice(2).join(" ");
      if (!url || !key) throw new Error("Usage: setQueryParam <url> <key> <value>");
      const nextUrl = new URL(url);
      nextUrl.searchParams.set(key, value);
      return { ok: true, url: nextUrl.toString(), stdout: nextUrl.toString() };
    }
    case "removequeryparam":
    case "remove-query-param": {
      const url = args[0];
      const key = args[1];
      if (!url || !key) throw new Error("Usage: removeQueryParam <url> <key>");
      const nextUrl = new URL(url);
      nextUrl.searchParams.delete(key);
      return { ok: true, url: nextUrl.toString(), stdout: nextUrl.toString() };
    }
    case "striptrackingparams":
    case "strip-tracking-params": {
      const url = args[0];
      if (!url) throw new Error("Usage: stripTrackingParams <url>");
      const nextUrl = new URL(url);
      const trackingKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id", "gclid", "fbclid", "mc_cid", "mc_eid", "msclkid", "hsa_acc", "hsa_cam", "hsa_grp", "hsa_ad", "hsa_src", "hsa_tgt", "hsa_kw", "hsa_mt", "hsa_net", "hsa_ver"];
      for (const key of trackingKeys) nextUrl.searchParams.delete(key);
      return { ok: true, url: nextUrl.toString(), stdout: nextUrl.toString() };
    }
    case "issameorigin":
    case "is-same-origin": {
      const first = args[0];
      const second = args[1];
      if (!first || !second) throw new Error("Usage: isSameOrigin <url1> <url2>");
      const from = new URL(first);
      const to = new URL(second);
      return { ok: true, sameOrigin: from.origin === to.origin, stdout: JSON.stringify({ sameOrigin: from.origin === to.origin }) };
    }
    case "getdomain":
    case "get-domain": {
      const url = args[0];
      if (!url) throw new Error("Usage: getDomain <url>");
      const domain = new URL(url).hostname;
      return { ok: true, domain, stdout: domain };
    }
    case "joinurl":
    case "join-url": {
      const base = args[0];
      const path = args[1];
      if (!base || !path) throw new Error("Usage: joinUrl <base-url> <relative-or-absolute-path>");
      const joined = new URL(path, base).toString();
      return { ok: true, url: joined, stdout: joined };
    }
    case "append":
    case "prepend":
    case "insert":
    case "delete":
    case "remove":
    case "edit":
    case "replace":
    case "replace-line":
    case "replaceline": {
      const targetPath = args[0] ?? ".";
      if (targetPath === ".") throw new Error("A target file path is required for edit operations.");
      const normalized = normalizeBrowserAgentPath(targetPath);
      const file = loadBuiltInAgentWorkspace(chatId).files[normalized];
      if (typeof file !== "string") throw new Error(`File not found: ${normalized}`);

      if (action === "append") {
        const text = args.slice(1).join(" ");
        return updateBuiltInAgentFile(chatId, normalized, (current) => `${current}${text}`);
      }
      if (action === "prepend") {
        const text = args.slice(1).join(" ");
        return updateBuiltInAgentFile(chatId, normalized, (current) => `${text}${current}`);
      }
      if (action === "insert") {
        const offset = Number(args[1]);
        const text = args.slice(2).join(" ");
        if (!Number.isFinite(offset) || text.length === 0) throw new Error("Usage: insert <path> <offset> <text>");
        return updateBuiltInAgentFile(chatId, normalized, (current) => `${current.slice(0, offset)}${text}${current.slice(offset)}`);
      }
      if (action === "delete" || action === "remove") {
        const match = args.slice(1).join(" ");
        if (!match) throw new Error("Usage: delete <path> <text-to-remove>");
        return updateBuiltInAgentFile(chatId, normalized, (current) => current.includes(match) ? current.replace(match, "") : current);
      }
      const oldText = args[1] ?? "";
      const newText = args.slice(2).join(" ");
      if (!oldText) throw new Error("Usage: edit <path> <old-text> <new-text>");

      if (action === "replace-line" || action === "replaceline") {
        const lineIndex = Number(args[1]);
        const lineValue = args.slice(2).join(" ");
        if (!Number.isInteger(lineIndex) || !Number.isFinite(lineIndex)) {
          throw new Error("Usage: replace-line <path> <line-number> <new-line>");
        }
        return updateBuiltInAgentFile(chatId, normalized, (current) => {
          const lines = current.split(/\r?\n/);
          if (lineIndex < 1 || lineIndex > lines.length) throw new Error(`Line ${lineIndex} does not exist in ${normalized}.`);
          lines[lineIndex - 1] = lineValue;
          return lines.join("\n");
        });
      }

      return updateBuiltInAgentFile(chatId, normalized, (current) => {
        if (!current.includes(oldText)) {
          throw new Error(`Target text not found in ${normalized}: ${oldText}`);
        }
        return current.replace(oldText, newText);
      });
    }
    case "echo": {
      // Handle "echo content > file.py" and "echo content >> file.py"
      const fullArgs = args.join(" ");
      const appendMatch = fullArgs.match(/^(.*?)\s*>>\s*(.+)$/);
      const writeMatch = fullArgs.match(/^(.*?)\s*>\s*(.+)$/);
      if (appendMatch) {
        const content = appendMatch[1].replace(/^['"]|['"]$/g, "");
        const target = normalizeBrowserAgentPath(appendMatch[2].trim());
        const workspace = loadBuiltInAgentWorkspace(chatId);
        const existing = workspace.files[target] ?? "";
        return writeBuiltInAgentFile(chatId, target, existing + content + "\n");
      }
      if (writeMatch) {
        const content = writeMatch[1].replace(/^['"]|['"]$/g, "");
        const target = normalizeBrowserAgentPath(writeMatch[2].trim());
        return writeBuiltInAgentFile(chatId, target, content + "\n");
      }
      // Plain echo — just return the text
      return { ok: true, stdout: fullArgs.replace(/^['"]|['"]$/g, "") };
    }
    case "chmod":
    case "chown":
      return { ok: true, stdout: "(no-op in browser mode)" };
    case "bash":
    case "sh":
    case "zsh":
      return { ok: false, error: `Shell execution ("${action}") is not available in browser built-in mode. Use python to run scripts, or the writeFile tool to create files.` };
    case "curl":
    case "wget":
      return { ok: false, error: `"${action}" is not available in browser mode. Use the fetch command instead: fetch https://example.com` };
    case "node":
    case "npm":
    case "npx":
    case "docker":
    case "git":
      return { ok: false, error: `"${action}" is not available in browser built-in mode. Only Python and workspace tools are supported.` };
    default:
      throw new Error(`Unsupported command: "${action}". Available commands: python, pip, ls, cat, head, tail, grep, find, tree, wc, cp, mv, rm, mkdir, touch, diff, sed, sort, uniq, cut, tr, fetch, echo, which, du, pwd, stat, file. For file creation, use the writeFile tool instead of runCommand.`);
  }
}
