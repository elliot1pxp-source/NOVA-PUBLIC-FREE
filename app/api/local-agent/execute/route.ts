import { isLocalMode } from "@/lib/local-mode";
import { NextResponse } from "next/server";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const DEFAULT_COMMAND_TIMEOUT_MS = 3_600_000;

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

async function resolveWorkspaceRoot() {
  const configPath = path.join(resolveRuntimeHomeDirectory(), ".nova-agent", "config.json");
  try {
    const raw = await fs.readFile(configPath, "utf-8");
    const parsed = JSON.parse(raw) as { workspace?: string };
    if (typeof parsed.workspace === "string" && parsed.workspace.trim().length > 0) {
      const resolved = path.resolve(parsed.workspace);
      if ((await fs.stat(/*turbopackIgnore: true*/ resolved)).isDirectory()) return resolved;
    }
  } catch {}

  return path.resolve(/*turbopackIgnore: true*/ process.cwd());
}

function isInsideRoot(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

export async function POST(request: Request) {
  if (!isLocalMode()) {
    return NextResponse.json({ error: "Local mode is disabled." }, { status: 403 });
  }

  let body: { command?: string; cwd?: string; timeoutMs?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const command = typeof body.command === "string" ? body.command.trim() : "";
  if (!command) {
    return NextResponse.json({ error: "A shell command is required." }, { status: 400 });
  }

  const timeoutMs = Number.isFinite(body.timeoutMs)
    ? Math.max(1000, Math.min(Number(body.timeoutMs), DEFAULT_COMMAND_TIMEOUT_MS))
    : DEFAULT_COMMAND_TIMEOUT_MS;
  const workspaceRoot = await resolveWorkspaceRoot();
  const cwdInput = typeof body.cwd === "string" && body.cwd.trim().length > 0 ? body.cwd.trim() : ".";
  const workingDirectory = path.resolve(workspaceRoot, cwdInput === "." ? "." : cwdInput);

  if (!isInsideRoot(workspaceRoot, workingDirectory) || !(await fs.stat(/*turbopackIgnore: true*/ workingDirectory).then(() => true).catch(() => false))) {
    return NextResponse.json({ error: "The command path must stay inside the active workspace." }, { status: 400 });
  }

  const result = await new Promise<{ command: string; cwd: string; stdout: string; stderr: string; ok: boolean; error?: string }>((resolve) => {
    const child = spawn("bash", ["-lc", command], {
      cwd: workingDirectory,
      env: { ...process.env, SHELL: process.env.SHELL || "/bin/bash" },
      windowsHide: true,
      detached: process.platform !== "win32",
    });

    let stdout = "";
    let stderr = "";
    const terminate = (signal: NodeJS.Signals) => {
      if (process.platform !== "win32" && child.pid) {
        try { process.kill(-child.pid, signal); } catch { child.kill(signal); }
      } else {
        child.kill(signal);
      }
    };

    const onAbort = () => {
      terminate("SIGTERM");
      const forceTimer = setTimeout(() => terminate("SIGKILL"), 1000);
      forceTimer.unref();
    };
    if (request.signal.aborted) onAbort();
    else request.signal.addEventListener("abort", onAbort, { once: true });

    child.stdout?.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr?.on("data", (chunk) => { stderr += chunk.toString(); });

    const timer = setTimeout(() => {
      terminate("SIGTERM");
      const forceTimer = setTimeout(() => terminate("SIGKILL"), 1000);
      forceTimer.unref();
    }, timeoutMs);

    child.on("error", (error) => {
      clearTimeout(timer);
      request.signal.removeEventListener("abort", onAbort);
      resolve({
        command,
        cwd: cwdInput,
        stdout,
        stderr: `${stderr}${error.message}`,
        ok: false,
        error: error.message,
      });
    });

    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      request.signal.removeEventListener("abort", onAbort);
      resolve({
        command,
        cwd: cwdInput,
        stdout,
        stderr,
        ok: code === 0,
        ...(code !== 0 ? { error: `Command exited with code ${code ?? signal ?? "unknown"}.` } : {}),
      });
    });
  });

  return NextResponse.json(result);
}
