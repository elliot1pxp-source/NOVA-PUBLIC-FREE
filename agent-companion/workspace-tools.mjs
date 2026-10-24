import fs from "node:fs";
import path from "node:path";

function isInsideWorkspace(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function normalizeRelativeWorkspacePath(root, rawPath = ".") {
  if (typeof rawPath !== "string" || rawPath.trim() === "") return ".";
  const resolved = path.resolve(root, rawPath);
  if (!isInsideWorkspace(root, resolved)) {
    throw new Error("Path escapes the selected workspace.");
  }
  return path.relative(root, resolved).split(path.sep).join("/") || ".";
}

function listEntriesFromDirectory(root, directory, depth, maxDepth, includeFiles = true, currentPrefix = "") {
  const entries = [];
  const items = fs.readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name));

  for (const item of items) {
    const itemRelative = currentPrefix ? `${currentPrefix}/${item.name}` : item.name;
    const fullPath = path.join(directory, item.name);
    if (item.isDirectory()) {
      entries.push({ name: item.name, path: itemRelative, type: "dir" });
      if (depth < maxDepth) {
        entries.push(...listEntriesFromDirectory(root, fullPath, depth + 1, maxDepth, includeFiles, itemRelative));
      }
    } else if (item.isFile() && includeFiles) {
      entries.push({ name: item.name, path: itemRelative, type: "file" });
    }
  }

  return entries;
}

export function listLocalWorkspace(root, input = {}) {
  const basePath = normalizeRelativeWorkspacePath(root, input.path ?? ".");
  const baseAbsolute = path.resolve(root, basePath === "." ? "." : basePath);
  const recursive = Boolean(input.recursive);
  const maxDepth = Math.max(1, Math.min(Number(input.maxDepth) || 2, 6));

  if (!fs.existsSync(baseAbsolute)) {
    throw new Error(`Path not found: ${basePath}`);
  }
  if (!fs.statSync(baseAbsolute).isDirectory()) {
    throw new Error(`Path is not a directory: ${basePath}`);
  }

  const entries = listEntriesFromDirectory(root, baseAbsolute, 0, recursive ? maxDepth : 1, true, basePath === "." ? "" : basePath);
  const cleaned = Array.from(new Map(entries.map((entry) => [entry.path, entry])).values()).sort((left, right) => left.name.localeCompare(right.name));

  return { path: basePath, entries: cleaned };
}

export function searchLocalWorkspaceFiles(root, input = {}) {
  const query = String(input.query ?? "").trim();
  if (!query) throw new Error("A search query is required.");

  const basePath = normalizeRelativeWorkspacePath(root, input.path ?? ".");
  const filePattern = typeof input.filePattern === "string" ? input.filePattern.trim() : "";
  const maxResults = Math.max(1, Math.min(Number(input.maxResults) || 50, 200));
  const results = [];

  function walk(currentDir, relativeDir) {
    if (results.length >= maxResults) return;
    for (const entry of fs.readdirSync(currentDir, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      const fullPath = path.join(currentDir, entry.name);
      const relativePath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(fullPath, relativePath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (filePattern) {
        const pattern = new RegExp(`^${filePattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
        if (!pattern.test(entry.name)) continue;
      }
      const content = fs.readFileSync(fullPath, "utf8");
      const lines = content.split(/\r?\n/);
      for (let index = 0; index < lines.length; index += 1) {
        if (lines[index].toLowerCase().includes(query.toLowerCase())) {
          results.push({ path: relativePath, line: index + 1, snippet: lines[index].trim() });
          if (results.length >= maxResults) return;
        }
      }
    }
  }

  const startDir = basePath === "." ? root : path.resolve(root, basePath);
  if (!fs.existsSync(startDir)) throw new Error(`Path not found: ${basePath}`);
  if (!fs.statSync(startDir).isDirectory()) throw new Error(`Path is not a directory: ${basePath}`);
  walk(startDir, basePath === "." ? "" : basePath);

  return { path: basePath, query, results };
}

export function readLocalWorkspaceFile(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) {
    throw new Error(`File not found: ${normalized}`);
  }

  const content = fs.readFileSync(absolutePath, "utf8");
  const offset = Math.max(0, Number(input.offset) || 0);
  const limit = Math.max(1, Math.min(20_000, Number(input.limit) || 20_000));
  const slice = content.slice(offset, offset + limit);
  return {
    path: normalized,
    content: slice,
    totalChars: content.length,
    startOffset: offset,
    returnedChars: slice.length,
    lines: content.length ? content.split(/\r?\n/).length : 0,
    truncated: offset + limit < content.length,
  };
}

export function readLocalWorkspaceFileRange(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) {
    throw new Error(`File not found: ${normalized}`);
  }

  const text = fs.readFileSync(absolutePath, "utf8");
  const lines = text.split(/\r?\n/);
  const startLine = Math.max(1, Number(input.startLine) || 1);
  const endLine = Number.isFinite(Number(input.endLine)) ? Number(input.endLine) : lines.length;
  const safeEnd = Math.min(Math.max(startLine, endLine), lines.length);
  const slice = lines.slice(startLine - 1, safeEnd).join("\n");

  return {
    path: normalized,
    content: slice,
    totalLines: lines.length,
    startLine,
    endLine: safeEnd,
    lines: lines.length,
    truncated: safeEnd < lines.length,
  };
}

export function getLocalWorkspaceFileInfo(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`File not found: ${normalized}`);
  }

  const stat = fs.statSync(absolutePath);
  const size = stat.size;
  const text = stat.isFile() ? fs.readFileSync(absolutePath, "utf8") : "";
  const lines = text ? text.split(/\r?\n/).length : 0;
  const words = text ? text.trim().split(/\s+/).filter(Boolean).length : 0;

  return {
    ok: true,
    path: normalized,
    exists: true,
    type: stat.isDirectory() ? "dir" : "file",
    size,
    lines,
    words,
  };
}

export function fileExistsInLocalWorkspace(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  const exists = fs.existsSync(absolutePath);
  return { ok: true, path: normalized, exists, stdout: JSON.stringify({ path: normalized, exists }) };
}

export function getLocalWorkspaceInfo(root) {
  const stats = fs.statSync(root);
  return {
    ok: true,
    path: ".",
    root,
    exists: stats.isDirectory(),
    type: stats.isDirectory() ? "directory" : "file",
    supported: ["listWorkspace", "searchFiles", "runCommand", "readFile", "writeFile", "readFileRange", "getFileInfo", "fileExists", "getWorkspaceInfo", "createDirectory", "summarizeDirectory"],
  };
}

export function createLocalWorkspaceDirectory(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  fs.mkdirSync(absolutePath, { recursive: true });
  return { ok: true, path: normalized, created: true, stdout: JSON.stringify({ path: normalized, created: true }) };
}

export function summarizeLocalWorkspaceDirectory(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isDirectory()) {
    throw new Error(`Directory not found: ${normalized}`);
  }

  const children = fs.readdirSync(absolutePath, { withFileTypes: true });
  const summary = children.map((entry) => ({
    name: entry.name,
    type: entry.isDirectory() ? "dir" : entry.isFile() ? "file" : "other",
  }));

  return { ok: true, path: normalized, entries: summary, stdout: JSON.stringify({ path: normalized, entries: summary }) };
}

export function executeLocalWorkspaceTool(root, tool, input = {}) {
  switch (tool) {
    case "listWorkspace":
      return { ...listLocalWorkspace(root, input), stdout: JSON.stringify(listLocalWorkspace(root, input)) };
    case "searchFiles":
      return { ...searchLocalWorkspaceFiles(root, input), stdout: JSON.stringify(searchLocalWorkspaceFiles(root, input)) };
    case "readFile":
      return { ...readLocalWorkspaceFile(root, input), stdout: JSON.stringify(readLocalWorkspaceFile(root, input)) };
    case "writeFile": {
      if (typeof input.path !== "string" || typeof input.content !== "string") {
        throw new Error('Malformed writeFile input: both "path" and "content" are required.');
      }
      const normalized = normalizeRelativeWorkspacePath(root, input.path);
      const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
      fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
      fs.writeFileSync(absolutePath, input.content, "utf8");
      return { ok: true, path: normalized, stdout: JSON.stringify({ ok: true, path: normalized, bytesWritten: Buffer.byteLength(input.content, "utf8") }) };
    }
    case "readFileRange":
      return { ...readLocalWorkspaceFileRange(root, input), stdout: JSON.stringify(readLocalWorkspaceFileRange(root, input)) };
    case "getFileInfo":
      return { ...getLocalWorkspaceFileInfo(root, input), stdout: JSON.stringify(getLocalWorkspaceFileInfo(root, input)) };
    case "fileExists":
      return fileExistsInLocalWorkspace(root, input);
    case "getWorkspaceInfo":
      return { ...getLocalWorkspaceInfo(root), stdout: JSON.stringify(getLocalWorkspaceInfo(root)) };
    case "createDirectory":
      return createLocalWorkspaceDirectory(root, input);
    case "summarizeDirectory":
      return summarizeLocalWorkspaceDirectory(root, input);
    default:
      throw new Error(`Unsupported local Agent tool: ${tool}`);
  }
}
