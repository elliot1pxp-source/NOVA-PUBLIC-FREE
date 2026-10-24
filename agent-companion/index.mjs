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
import { mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { isPathInsideRoot, mountedWorkspaceRoot, resolveRuntimeHomeDirectory } from "./path-access.mjs";
import { executeLocalWorkspaceTool } from "./workspace-tools.mjs";

const execFileAsync = promisify(execFile);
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

  const shell = process.env.SHELL || "/bin/bash";
  child = spawn(shell, ["-lc", input.command], {
    cwd: canonicalCwd,
    env: { ...process.env, SHELL: shell },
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