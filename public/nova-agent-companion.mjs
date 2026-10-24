#!/usr/bin/env node
/**
 * NOVA Local Agent Companion - standalone build.
 *
 * Single self-contained file. Requires only Node.js 22+ and Docker; it has no
 * dependencies and does not need the NOVA source code.
 *
 *   node nova-agent-companion.mjs
 *   node nova-agent-companion.mjs --folder /path/to/project
 */
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import { mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

function resolveRuntimeHomeDirectory(env = process.env) {
  const explicitHome = typeof env.HOME === "string" && env.HOME.trim().length > 0 ? env.HOME.trim() : "";
  if (explicitHome && explicitHome !== "/root") return explicitHome;

  const sudoUser = typeof env.SUDO_USER === "string" ? env.SUDO_USER.trim() : "";
  if (sudoUser && sudoUser !== "root") {
    const homeForUser = process.platform === "darwin" ? path.join("/Users", sudoUser) : path.join("/home", sudoUser);
    if (homeForUser && homeForUser !== "/root") return homeForUser;
  }

  if (explicitHome) return explicitHome;
  return os.homedir();
}

const execFileAsync = promisify(execFile);

function mountedWorkspaceRoot(workspace) {
  const resolved = path.resolve(workspace || "/");
  if (resolved === "/") return "/";
  return path.dirname(resolved);
}

function workspaceMountInfo(workspace) {
  const resolvedWorkspace = path.resolve(workspace || "/");
  const mountedRoot = mountedWorkspaceRoot(resolvedWorkspace);
  return {
    workspace: resolvedWorkspace,
    mountedRoot,
    relativePathFromMount: path.relative(mountedRoot, resolvedWorkspace) || ".",
  };
}

function isPathInsideRoot(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function toMountedWorkspacePath(workspace, candidate) {
  const { mountedRoot } = workspaceMountInfo(workspace);
  const resolvedCandidate = path.resolve(candidate);
  if (!isPathInsideRoot(mountedRoot, resolvedCandidate)) {
    throw new Error("Path escapes the mounted workspace root.");
  }
  const relative = path.relative(mountedRoot, resolvedCandidate);
  return path.join("/workspace", relative === "" ? "." : relative).split(path.sep).join("/");
}
const HOST = "127.0.0.1";
const PORT = Number(process.env.NOVA_AGENT_PORT ?? 43127);
const IMAGE = process.env.NOVA_AGENT_DOCKER_IMAGE ?? "node:22-bookworm-slim";
const CONFIG_DIR = path.join(resolveRuntimeHomeDirectory(), ".nova-agent");
const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");
const MAX_BODY_BYTES = 1_100_000;
const HOST_SHELL = process.env.SHELL || process.env.ComSpec || "unknown";

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function getRuntimeProfile(dockerReady, dockerError, dockerPlatform) {
  const localShell = process.env.SHELL || HOST_SHELL || "/bin/bash";
  return {
    host: {
      os: `${os.type()} ${os.release()}`,
      platform: process.platform,
      architecture: os.arch(),
      defaultShell: path.basename(localShell),
    },
    execution: {
      kind: "Local shell",
      image: "local-host-shell",
      shell: path.basename(localShell),
      workingDirectory: config?.workspace ?? process.cwd(),
      architecture: process.arch,
      node: process.version.replace(/^v/, ""),
      dockerReady,
      ...(dockerError ? { dockerError } : {}),
    },
  };
}

function normalizeRelativeWorkspacePath(root, rawPath = ".") {
  if (typeof rawPath !== "string" || rawPath.trim() === "") return ".";
  const resolved = path.resolve(root, rawPath);
  if (!isInside(root, resolved)) throw new Error("Path escapes the selected workspace.");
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

function listLocalWorkspace(root, input = {}) {
  const basePath = normalizeRelativeWorkspacePath(root, input.path ?? ".");
  const baseAbsolute = path.resolve(root, basePath === "." ? "." : basePath);
  const recursive = Boolean(input.recursive);
  const maxDepth = Math.max(1, Math.min(Number(input.maxDepth) || 2, 6));
  if (!fs.existsSync(baseAbsolute)) throw new Error(`Path not found: ${basePath}`);
  if (!fs.statSync(baseAbsolute).isDirectory()) throw new Error(`Path is not a directory: ${basePath}`);
  const entries = listEntriesFromDirectory(root, baseAbsolute, 0, recursive ? maxDepth : 1, true, basePath === "." ? "" : basePath);
  const cleaned = Array.from(new Map(entries.map((entry) => [entry.path, entry])).values()).sort((left, right) => left.name.localeCompare(right.name));
  return { path: basePath, entries: cleaned };
}

function searchLocalWorkspaceFiles(root, input = {}) {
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

function readLocalWorkspaceFile(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) throw new Error(`File not found: ${normalized}`);
  const content = fs.readFileSync(absolutePath, "utf8");
  const offset = Math.max(0, Number(input.offset) || 0);
  const limit = Math.max(1, Math.min(20_000, Number(input.limit) || 20_000));
  const slice = content.slice(offset, offset + limit);
  return { path: normalized, content: slice, totalChars: content.length, startOffset: offset, returnedChars: slice.length, lines: content.length ? content.split(/\r?\n/).length : 0, truncated: offset + limit < content.length };
}

function readLocalWorkspaceFileRange(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) throw new Error(`File not found: ${normalized}`);
  const text = fs.readFileSync(absolutePath, "utf8");
  const lines = text.split(/\r?\n/);
  const startLine = Math.max(1, Number(input.startLine) || 1);
  const endLine = Number.isFinite(Number(input.endLine)) ? Number(input.endLine) : lines.length;
  const safeEnd = Math.min(Math.max(startLine, endLine), lines.length);
  const slice = lines.slice(startLine - 1, safeEnd).join("\n");
  return { path: normalized, content: slice, totalLines: lines.length, startLine, endLine: safeEnd, lines: lines.length, truncated: safeEnd < lines.length };
}

function getLocalWorkspaceFileInfo(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  if (!fs.existsSync(absolutePath)) throw new Error(`File not found: ${normalized}`);
  const stat = fs.statSync(absolutePath);
  const size = stat.size;
  const text = stat.isFile() ? fs.readFileSync(absolutePath, "utf8") : "";
  const lines = text ? text.split(/\r?\n/).length : 0;
  const words = text ? text.trim().split(/\s+/).filter(Boolean).length : 0;
  return { ok: true, path: normalized, exists: true, type: stat.isDirectory() ? "dir" : "file", size, lines, words };
}

function fileExistsInLocalWorkspace(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  const exists = fs.existsSync(absolutePath);
  return { ok: true, path: normalized, exists, stdout: JSON.stringify({ path: normalized, exists }) };
}

function getLocalWorkspaceInfo(root) {
  const stats = fs.statSync(root);
  return { ok: true, path: ".", root, exists: stats.isDirectory(), type: stats.isDirectory() ? "directory" : "file", supported: ["listWorkspace", "searchFiles", "runCommand", "readFile", "writeFile", "readFileRange", "getFileInfo", "fileExists", "getWorkspaceInfo", "createDirectory", "summarizeDirectory"] };
}

function createLocalWorkspaceDirectory(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  fs.mkdirSync(absolutePath, { recursive: true });
  return { ok: true, path: normalized, created: true, stdout: JSON.stringify({ path: normalized, created: true }) };
}

function summarizeLocalWorkspaceDirectory(root, input = {}) {
  const rawPath = typeof input.path === "string" ? input.path : ".";
  const normalized = normalizeRelativeWorkspacePath(root, rawPath);
  const absolutePath = path.resolve(root, normalized === "." ? "." : normalized);
  if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isDirectory()) throw new Error(`Directory not found: ${normalized}`);
  const children = fs.readdirSync(absolutePath, { withFileTypes: true });
  const summary = children.map((entry) => ({ name: entry.name, type: entry.isDirectory() ? "dir" : entry.isFile() ? "file" : "other" }));
  return { ok: true, path: normalized, entries: summary, stdout: JSON.stringify({ path: normalized, entries: summary }) };
}

function executeLocalWorkspaceTool(root, tool, input = {}) {
  switch (tool) {
    case "listWorkspace": {
      const result = listLocalWorkspace(root, input);
      return { ...result, stdout: JSON.stringify(result) };
    }
    case "searchFiles": {
      const result = searchLocalWorkspaceFiles(root, input);
      return { ...result, stdout: JSON.stringify(result) };
    }
    case "readFile": {
      const result = readLocalWorkspaceFile(root, input);
      return { ...result, stdout: JSON.stringify(result) };
    }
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
    case "readFileRange": {
      const result = readLocalWorkspaceFileRange(root, input);
      return { ...result, stdout: JSON.stringify(result) };
    }
    case "getFileInfo": {
      const result = getLocalWorkspaceFileInfo(root, input);
      return { ...result, stdout: JSON.stringify(result) };
    }
    case "fileExists":
      return fileExistsInLocalWorkspace(root, input);
    case "getWorkspaceInfo": {
      const result = getLocalWorkspaceInfo(root);
      return { ...result, stdout: JSON.stringify(result) };
    }
    case "createDirectory":
      return createLocalWorkspaceDirectory(root, input);
    case "summarizeDirectory":
      return summarizeLocalWorkspaceDirectory(root, input);
    default:
      throw new Error(`Unsupported local Agent tool: ${tool}`);
  }
}

async function canonicalDirectory(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 4096) {
    throw new Error("Choose a valid folder path.");
  }
  const resolved = await realpath(path.resolve(value));
  if (!(await stat(resolved)).isDirectory()) throw new Error("The selected path is not a folder.");
  return resolved;
}

await mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
let config;
try {
  config = JSON.parse(await readFile(CONFIG_PATH, "utf8"));
} catch {
  config = {};
}
config.token ??= randomBytes(32).toString("base64url");
config.workspace = await canonicalDirectory(
  process.argv.includes("--folder")
    ? process.argv[process.argv.indexOf("--folder") + 1]
    : config.workspace ?? path.join(resolveRuntimeHomeDirectory(), "NOVA-Workspace")
).catch(async (error) => {
  if (config.workspace || process.argv.includes("--folder")) throw error;
  const defaultPath = path.join(resolveRuntimeHomeDirectory(), "NOVA-Workspace");

async function saveConfig() {
  const tempPath = `${CONFIG_PATH}.${process.pid}.tmp`;
  await writeFile(tempPath, JSON.stringify(config, null, 2), { mode: 0o600 });
  await rename(tempPath, CONFIG_PATH);
}

await saveConfig();

function send(response, status, data, origin) {
  response.writeHead(status, {
    "Access-Control-Allow-Origin": origin ?? "null",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Private-Network": "true",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    Vary: "Origin",
  });
  response.end(JSON.stringify(data));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
        reject(new Error("Request body is too large."));
        request.destroy();
      }
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        reject(new Error("Request body must be valid JSON."));
      }
    });
    request.on("error", reject);
  });
}

function authorized(request) {
  const supplied = request.headers.authorization?.replace(/^Bearer\s+/i, "") ?? "";
  const expectedHash = createHash("sha256").update(config.token).digest();
  const suppliedHash = createHash("sha256").update(supplied).digest();
  return timingSafeEqual(expectedHash, suppliedHash) && supplied.length > 0;
}

function dockerArgs(workspace, cwd, command) {
  const mountedRoot = mountedWorkspaceRoot(workspace);
  const args = [
    "run", "--rm", "--init", "--network", "bridge", "--cpus=2", "--memory=1g",
    "--pids-limit=256", "--cap-drop=ALL", "--security-opt=no-new-privileges",
    "--pull=missing",
    "--mount", `type=bind,src=${mountedRoot},dst=/workspace`,
    "--workdir", cwd,
  ];
  if (process.platform === "linux" && typeof process.getuid === "function") {
    args.push("--user", `${process.getuid()}:${process.getgid()}`);
  }
  return [...args, IMAGE, ...command];
}

async function runInWorkspace(command, cwd = ".", timeout = 30_000) {
  const workspace = await realpath(config.workspace);
  const mountedRoot = mountedWorkspaceRoot(workspace);
  const relativeCwd = path.resolve(workspace, cwd);
  if (!isPathInsideRoot(mountedRoot, relativeCwd)) throw new Error("Command directory escapes the mounted workspace root.");
  const canonicalCwd = await realpath(relativeCwd);
  if (!isPathInsideRoot(mountedRoot, canonicalCwd) || !(await stat(canonicalCwd)).isDirectory()) {
    throw new Error("Command directory must be a folder inside the mounted workspace root.");
  }

  const shell = process.env.SHELL || "/bin/bash";
  const shellCommand = Array.isArray(command) ? command.map(shellQuote).join(" ") : command;
  return new Promise((resolve, reject) => {
    const child = spawn(shell, ["-lc", shellCommand], {
      cwd: canonicalCwd,
      env: { ...process.env, SHELL: shell },
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    const handleData = (stream) => (chunk) => {
      const text = chunk.toString();
      if (stream === "stdout") stdout += text;
      else stderr += text;
    };

    child.stdout?.on("data", handleData("stdout"));
    child.stderr?.on("data", handleData("stderr"));

    const timer = setTimeout(() => {
      child.kill("SIGTERM");
    }, timeout);

    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });

    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      const result = {
        stdout,
        stderr,
        code,
        signal,
      };
      if (code === 0) resolve(result);
      else reject(Object.assign(new Error(`Command exited with code ${code ?? signal ?? "unknown"}.`), result));
    });
  });
}

const readScript = `const fs=require('node:fs'),p=require('node:path');const r='/workspace';const t=p.resolve(r,process.argv[1]||'.');const rel=p.relative(r,t);if(rel==='..'||rel.startsWith('..'+p.sep)||p.isAbsolute(rel))throw Error('Path escapes selected workspace');const f=fs.realpathSync(t),fr=p.relative(r,f);if(fr==='..'||fr.startsWith('..'+p.sep)||p.isAbsolute(fr))throw Error('Path escapes selected workspace');const text=fs.readFileSync(f,'utf8');const s=Number(process.argv[2]||0),n=Math.min(20000,Number(process.argv[3]||20000));const total=text.length;process.stdout.write(JSON.stringify({content:text.slice(s,s+n),totalChars:total,startOffset:s,returnedChars:Math.min(n,Math.max(0,total-s)),lines:text.length?text.split('\\n').length:0,truncated:s+n<total}));`;
const writeScript = `const fs=require('node:fs'),p=require('node:path');const r='/workspace';const t=p.resolve(r,process.argv[1]);const rel=p.relative(r,t);if(rel==='..'||rel.startsWith('..'+p.sep)||p.isAbsolute(rel))throw Error('Path escapes selected workspace');fs.mkdirSync(p.dirname(t),{recursive:true});const d=fs.realpathSync(p.dirname(t)),dr=p.relative(r,d);if(dr==='..'||dr.startsWith('..'+p.sep)||p.isAbsolute(dr))throw Error('Path escapes selected workspace');if(fs.existsSync(t)){const f=fs.realpathSync(t),fr=p.relative(r,f);if(fr==='..'||fr.startsWith('..'+p.sep)||p.isAbsolute(fr))throw Error('Path escapes selected workspace');}const buf=Buffer.from(process.argv[2],'base64');fs.writeFileSync(t,buf);` +
  `const back=fs.readFileSync(t);const text=back.toString('utf8');` +
  `process.stdout.write(JSON.stringify({ok:true,bytesWritten:buf.length,bytesOnDisk:back.length,lines:text.length?text.split('\\n').length:0,verified:back.equals(buf)}));`;

async function executeTool(body) {
  const { tool, input = {} } = body;
  if (tool === "runCommand") {
    if (typeof input.command !== "string" || input.command.length > 20_000) throw new Error("Invalid command.");
    const timeout = Math.max(1000, Math.min(Number(input.timeoutMs) || 30_000, 120_000));
    try {
      const result = await runInWorkspace(input.command, input.cwd ?? ".", timeout);
      return { command: input.command, cwd: input.cwd ?? ".", stdout: result.stdout, stderr: result.stderr, ok: true };
    } catch (error) {
      return {
        command: input.command,
        cwd: input.cwd ?? ".",
        stdout: String(error.stdout ?? ""),
        stderr: String(error.stderr ?? error.message ?? "Command failed"),
        ok: false,
        error: error.message ?? "Command failed",
      };
    }
  }
  if (tool === "readFile") {
    if (typeof input.path !== "string") throw new Error("A relative file path is required.");
    const result = await runInWorkspace([
      "node", "-e", readScript, input.path,
      String(Math.max(0, Number(input.offset) || 0)),
      String(Math.max(1, Math.min(20_000, Number(input.limit) || 20_000))),
    ]);
    return { path: input.path, ...JSON.parse(result.stdout) };
  }
  if (tool === "writeFile") {
    if (typeof input.path !== "string" || typeof input.content !== "string" || input.content.length > 500_000) {
      throw new Error("A relative path and file content under 500 KB are required.");
    }
    const result = await runInWorkspace([
      "node", "-e", writeScript, input.path, Buffer.from(input.content, "utf8").toString("base64"),
    ]);
    return { path: input.path, ...JSON.parse(result.stdout) };
  }
  if ([
    "listWorkspace",
    "searchFiles",
    "readFileRange",
    "getFileInfo",
    "fileExists",
    "getWorkspaceInfo",
    "createDirectory",
    "summarizeDirectory",
  ].includes(tool)) {
    return executeLocalWorkspaceTool(config.workspace, tool, input);
  }
  throw new Error("Unsupported local Agent tool.");
}

async function streamCommand(response, origin, input) {
  if (typeof input.command !== "string" || input.command.length > 20_000) {
    send(response, 400, { error: "Invalid command." }, origin);
    return;
  }

  let workspace;
  let canonicalCwd;
  try {
    workspace = await realpath(config.workspace);
    const requestedCwd = path.resolve(workspace, input.cwd ?? ".");
    if (!isInside(workspace, requestedCwd)) throw new Error("Command directory escapes the selected workspace.");
    canonicalCwd = await realpath(requestedCwd);
    if (!isInside(workspace, canonicalCwd) || !(await stat(canonicalCwd)).isDirectory()) {
      throw new Error("Command directory must be a folder inside the selected workspace.");
    }
  } catch (error) {
    send(response, 400, { error: error instanceof Error ? error.message : "Invalid command directory." }, origin);
    return;
  }

  response.writeHead(200, {
    "Access-Control-Allow-Origin": origin ?? "null",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Private-Network": "true",
    "Cache-Control": "no-store, no-transform",
    "Connection": "keep-alive",
    "Content-Type": "text/event-stream; charset=utf-8",
    "X-Accel-Buffering": "no",
    Vary: "Origin",
  });
  response.flushHeaders();

  const emit = (event) => response.write(`data: ${JSON.stringify(event)}\n\n`);
  const timeout = Math.max(1000, Math.min(Number(input.timeoutMs) || 30_000, 120_000));
  let totalBytes = 0;
  let settled = false;
  let timedOut = false;
  let tooMuchOutput = false;
  let stdout = "";
  let stderr = "";
  let child;

  const finish = (event) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (!response.destroyed) {
      emit({ type: "exit", ...event, stdout, stderr });
      response.end();
    }
  };

  const timer = setTimeout(() => {
    timedOut = true;
    child?.kill("SIGTERM");
    setTimeout(() => child?.kill("SIGKILL"), 1000).unref();
  }, timeout);
  response.on("close", () => {
    if (!settled) {
      settled = true;
      clearTimeout(timer);
      child?.kill("SIGTERM");
    }
  });

  child = spawn("docker", dockerArgs(workspace, `/workspace${path.relative(workspace, canonicalCwd)}`, ["sh", "-lc", input.command]), {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const append = (stream, chunk) => {
    const text = chunk.toString("utf8");
    totalBytes += Buffer.byteLength(text);
    if (stream === "stdout") stdout += text;
    else stderr += text;
    if (totalBytes > 1_048_576) {
      tooMuchOutput = true;
      child.kill("SIGTERM");
      return;
    }
    if (!response.destroyed) emit({ type: "output", stream, text });
  };
  child.stdout.on("data", (chunk) => append("stdout", chunk));
  child.stderr.on("data", (chunk) => append("stderr", chunk));
  child.on("error", (error) => {
    if (!response.destroyed) emit({ type: "error", error: error.message });
    finish({ ok: false, code: null, signal: null, error: error.message });
  });
  child.on("close", (code, signal) => {
    const error = tooMuchOutput
      ? "Command output exceeded the 1 MB limit."
      : timedOut
        ? `Command timed out after ${timeout} ms.`
        : code === 0
          ? undefined
          : `Command exited with ${signal ? `signal ${signal}` : `code ${code}`}.`;
    finish({ ok: code === 0 && !timedOut && !tooMuchOutput, code, signal, ...(error ? { error } : {}) });
  });
}

const server = createServer(async (request, response) => {
  const origin = request.headers.origin;
  const expectedHosts = new Set([`${HOST}:${PORT}`, `localhost:${PORT}`, `[::1]:${PORT}`]);
  if (!expectedHosts.has(request.headers.host ?? "")) return send(response, 403, { error: "Invalid local host." }, origin);
  if (request.method === "OPTIONS") return send(response, 204, {}, origin);
  if (!authorized(request)) return send(response, 401, { error: "Pair this browser with the local companion token." }, origin);

  try {
    const url = new URL(request.url ?? "/", `http://${HOST}:${PORT}`);
    if (request.method === "GET" && url.pathname === "/status") {
      let dockerReady = false;
      let dockerError;
      let dockerPlatform;
      try {
        const result = await execFileAsync("docker", ["info", "--format", "{{.OSType}}/{{.Architecture}}"], { timeout: 2000, windowsHide: true });
        dockerReady = true;
        dockerPlatform = result.stdout.trim();
      } catch (error) {
        dockerError = error instanceof Error ? error.message : "Docker check failed.";
      }
      return send(response, 200, {
        connected: true,
        workspace: config.workspace,
        dockerReady,
        dockerError,
        image: IMAGE,
        system: getRuntimeProfile(dockerReady, dockerError, dockerPlatform),
      }, origin);
    }
    if (request.method === "PUT" && url.pathname === "/workspace") {
      const body = await readJson(request);
      config.workspace = await canonicalDirectory(body.path);
      await saveConfig();
      return send(response, 200, { workspace: config.workspace }, origin);
    }
    if (request.method === "POST" && url.pathname === "/execute") {
      const body = await readJson(request);
      return send(response, 200, await executeTool(body), origin);
    }
    if (request.method === "POST" && url.pathname === "/execute-stream") {
      const body = await readJson(request);
      if (body.tool !== "runCommand") return send(response, 400, { error: "Streaming is available only for commands." }, origin);
      return await streamCommand(response, origin, body.input ?? {});
    }
    return send(response, 404, { error: "Unknown local companion endpoint." }, origin);
  } catch (error) {
    return send(response, 400, { error: error instanceof Error ? error.message : "Local companion request failed." }, origin);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`NOVA local companion listening at http://${HOST}:${PORT}`);
  console.log(`Pairing token: ${config.token}`);
  console.log(`Workspace: ${config.workspace}`);
  console.log("Commands run directly in the local host shell with the workspace as the working directory. Keep the pairing token private.");
  console.log("Keep this window open. Start it again any time with: node nova-agent-companion.mjs");
});