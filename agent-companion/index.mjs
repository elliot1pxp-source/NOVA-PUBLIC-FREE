#!/usr/bin/env node
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const HOST = "127.0.0.1";
const PORT = Number(process.env.NOVA_AGENT_PORT ?? 43127);
const IMAGE = process.env.NOVA_AGENT_DOCKER_IMAGE ?? "node:22-bookworm-slim";
const CONFIG_DIR = path.join(os.homedir(), ".nova-agent");
const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");
const MAX_BODY_BYTES = 1_100_000;
const HOST_SHELL = process.env.SHELL || process.env.ComSpec || "unknown";

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function wrapDockerCommand(command) {
  const commandString = command.map((part) => shellQuote(String(part))).join(" ");
  return [
    "sh",
    "-lc",
    `if ! command -v python3 >/dev/null 2>&1; then apt-get update >/dev/null 2>&1 && apt-get install -y python3 python3-pip >/dev/null 2>&1 || { echo "Python 3 / pip installation failed." >&2; exit 1; }; fi; exec ${commandString}`,
  ];
}

function getRuntimeProfile(dockerReady, dockerError, dockerPlatform) {
  return {
    host: {
      os: `${os.type()} ${os.release()}`,
      platform: process.platform,
      architecture: os.arch(),
      defaultShell: path.basename(HOST_SHELL),
    },
    execution: {
      kind: "Docker container",
      image: IMAGE,
      shell: "/bin/sh (POSIX)",
      workingDirectory: "/workspace",
      architecture: dockerPlatform || "unavailable",
      node: "22",
      python: "python3 + pip3",
      dockerReady,
      ...(dockerError ? { dockerError } : {}),
    },
  };
}

function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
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
    : config.workspace ?? path.join(os.homedir(), "NOVA-Workspace")
).catch(async (error) => {
  if (config.workspace || process.argv.includes("--folder")) throw error;
  const defaultPath = path.join(os.homedir(), "NOVA-Workspace");
  await mkdir(defaultPath, { recursive: true });
  return realpath(defaultPath);
});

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
  const args = [
    "run", "--rm", "--init", "--network", "bridge", "--cpus=2", "--memory=1g",
    "--pids-limit=256", "--cap-drop=ALL", "--security-opt=no-new-privileges",
    "--pull=missing",
    "--mount", `type=bind,src=${workspace},dst=/workspace`,
    "--workdir", cwd,
  ];
  // Keep the container root so Python and pip can be bootstrapped when a command
  // needs them. The workspace is still isolated to the selected folder mount.
  return [...args, IMAGE, ...wrapDockerCommand(command)];
}

async function runInWorkspace(command, cwd = ".", timeout = 30_000) {
  const workspace = await realpath(config.workspace);
  const relativeCwd = path.resolve(workspace, cwd);
  if (!isInside(workspace, relativeCwd)) throw new Error("Command directory escapes the selected workspace.");
  const canonicalCwd = await realpath(relativeCwd);
  if (!isInside(workspace, canonicalCwd) || !(await stat(canonicalCwd)).isDirectory()) {
    throw new Error("Command directory must be a folder inside the selected workspace.");
  }
  return execFileAsync("docker", dockerArgs(workspace, `/workspace${path.relative(workspace, canonicalCwd)}`, command), {
    timeout,
    maxBuffer: 1_048_576,
    windowsHide: true,
  });
}

const readScript = `const fs=require('node:fs'),p=require('node:path');const r='/workspace';const t=p.resolve(r,process.argv[1]||'.');const rel=p.relative(r,t);if(rel==='..'||rel.startsWith('..'+p.sep)||p.isAbsolute(rel))throw Error('Path escapes selected workspace');const f=fs.realpathSync(t),fr=p.relative(r,f);if(fr==='..'||fr.startsWith('..'+p.sep)||p.isAbsolute(fr))throw Error('Path escapes selected workspace');const text=fs.readFileSync(f,'utf8');const s=Number(process.argv[2]||0),n=Math.min(20000,Number(process.argv[3]||20000));const total=text.length;process.stdout.write(JSON.stringify({content:text.slice(s,s+n),totalChars:total,startOffset:s,returnedChars:Math.min(n,Math.max(0,total-s)),lines:text.length?text.split('\\n').length:0,truncated:s+n<total}));`;
const writeScript = `const fs=require('node:fs'),p=require('node:path');const r='/workspace';const t=p.resolve(r,process.argv[1]);const rel=p.relative(r,t);if(rel==='..'||rel.startsWith('..'+p.sep)||p.isAbsolute(rel))throw Error('Path escapes selected workspace');fs.mkdirSync(p.dirname(t),{recursive:true});const d=fs.realpathSync(p.dirname(t)),dr=p.relative(r,d);if(dr==='..'||dr.startsWith('..'+p.sep)||p.isAbsolute(dr))throw Error('Path escapes selected workspace');if(fs.existsSync(t)){const f=fs.realpathSync(t),fr=p.relative(r,f);if(fr==='..'||fr.startsWith('..'+p.sep)||p.isAbsolute(fr))throw Error('Path escapes selected workspace');}const buf=Buffer.from(process.argv[2],'base64');fs.writeFileSync(t,buf);` +
  `/* Re-read the file we just wrote and report what is provably on disk, so` +
  ` the model can state facts instead of assuming the write succeeded whole. */` +
  `const back=fs.readFileSync(t);const text=back.toString('utf8');` +
  `process.stdout.write(JSON.stringify({ok:true,bytesWritten:buf.length,bytesOnDisk:back.length,` +
  `lines:text.length?text.split('\\n').length:0,verified:back.equals(buf)}));`;

const listScript = `const fs=require('node:fs'),p=require('node:path');const r='/workspace';const start=process.argv[1]||'.';const target=p.resolve(r,start);const rel=p.relative(r,target);if(rel==='..'||rel.startsWith('..'+p.sep)||p.isAbsolute(rel))throw Error('Path escapes selected workspace');const base=fs.realpathSync(target);const recursive=process.argv[2]==='true';const maxDepth=Number(process.argv[3]||2);const visit=(dir,depth=0)=>{const entries=fs.readdirSync(dir,{withFileTypes:true}).filter((entry)=>!entry.name.startsWith('.')).sort((a,b)=>a.name.localeCompare(b.name));return entries.map((entry)=>{const full=p.join(dir,entry.name);const relative=p.relative(r,full);const info={name:entry.name,path:relative.replaceAll('\\','/'),type:entry.isDirectory()?'dir':entry.isFile()?'file':'other'};if(entry.isDirectory() && recursive && depth < maxDepth){info.children=visit(full,depth+1);} return info;});};const cwd=fs.existsSync(base)&&fs.statSync(base).isDirectory()?base:r;process.stdout.write(JSON.stringify({path:start.replaceAll('\\','/'),entries:visit(cwd,0)}));`;
const searchScript = `const fs=require('node:fs'),p=require('node:path');const r='/workspace';const base=process.argv[1]||'.';const query=(process.argv[2]||'').trim().toLowerCase();const filePattern=(process.argv[3]||'').trim();const maxResults=Number(process.argv[4]||50);const root=p.resolve(r,base);const rel=p.relative(r,root);if(rel==='..'||rel.startsWith('..'+p.sep)||p.isAbsolute(rel))throw Error('Path escapes selected workspace');const matches=[];const seen=new Set();const walk=(dir)=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){if(entry.name.startsWith('.')) continue;const full=p.join(dir,entry.name);if(entry.isDirectory()){walk(full);continue;}if(entry.isFile()){const relPath=p.relative(r,full).replaceAll('\\','/');if(filePattern){const normalizedPattern=filePattern.replaceAll('*','').toLowerCase();if(!relPath.toLowerCase().includes(normalizedPattern)) continue;}try{const text=fs.readFileSync(full,'utf8');const lines=text.split(/\r?\n/);for(let i=0;i<lines.length;i++){const line=lines[i];if(!query || line.toLowerCase().includes(query)){const key=relPath + ':' + (i+1); if(!seen.has(key)){seen.add(key); matches.push({path:relPath,line:i+1,snippet:line.trim()});if(matches.length>=maxResults) return;}}}}catch{}}};walk(root);process.stdout.write(JSON.stringify({path:base.replaceAll('\\','/'),query,results:matches}));`;

async function executeTool(body) {
  const { tool, input = {} } = body;
  if (tool === "listWorkspace") {
    const inputPath = typeof input.path === "string" ? input.path : ".";
    const recursive = Boolean(input.recursive);
    const maxDepth = Math.max(1, Math.min(Number(input.maxDepth) || 2, 6));
    const result = await runInWorkspace([
      "node",
      "-e",
      listScript,
      inputPath,
      recursive ? "true" : "false",
      String(maxDepth),
    ]);
    return JSON.parse(result.stdout);
  }
  if (tool === "searchFiles") {
    if (typeof input.query !== "string" || !input.query.trim()) throw new Error("A search query is required.");
    const inputPath = typeof input.path === "string" ? input.path : ".";
    const filePattern = typeof input.filePattern === "string" ? input.filePattern : "";
    const maxResults = Math.max(1, Math.min(Number(input.maxResults) || 50, 200));
    const result = await runInWorkspace([
      "node",
      "-e",
      searchScript,
      inputPath,
      input.query.trim(),
      filePattern,
      String(maxResults),
    ]);
    return JSON.parse(result.stdout);
  }
  if (tool === "runCommand") {
    if (typeof input.command !== "string" || input.command.length > 20_000) throw new Error("Invalid command.");
    const timeout = Math.max(1000, Math.min(Number(input.timeoutMs) || 30_000, 120_000));
    try {
      const result = await runInWorkspace(["sh", "-lc", input.command], input.cwd ?? ".", timeout);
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
  console.log("Commands run in Docker with only the workspace mounted. Keep the pairing token private.");
});