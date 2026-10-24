import { isLocalMode } from "@/lib/local-mode";
import { NextResponse } from "next/server";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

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

export const dynamic = "force-dynamic";
export const revalidate = 0;

const CONFIG_DIR = path.join(resolveRuntimeHomeDirectory(), ".nova-agent");
const CONFIG_PATH = path.join(CONFIG_DIR, "config.json");

async function readSavedConfig() {
  try {
    const raw = await fs.readFile(CONFIG_PATH, "utf-8");
    return JSON.parse(raw) as { token?: string; workspace?: string };
  } catch {
    return {} as { token?: string; workspace?: string };
  }
}

async function waitForToken(timeoutMs = 8000): Promise<{ token?: string; workspace?: string }> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const saved = await readSavedConfig();
    if (saved.token && saved.token.trim()) {
      return saved;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  const saved = await readSavedConfig();
  return saved;
}

export async function POST() {
  if (!isLocalMode()) {
    return NextResponse.json(
      { error: "Local mode is disabled. Start NOVA with LOCAL=true to use the companion restart flow." },
      { status: 403, headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  }

  try {
    const repoRoot = process.cwd();
    const companionScript = path.join(repoRoot, "agent-companion", "index.mjs");
    const saved = await readSavedConfig();
    const workspace = saved.workspace && saved.workspace.trim().length > 0
      ? saved.workspace
      : path.join(resolveRuntimeHomeDirectory(), "NOVA-Workspace");

    await fs.mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
    await fs.mkdir(workspace, { recursive: true, mode: 0o755 });

    await new Promise<void>((resolve, reject) => {
      const killer = spawn("bash", ["-lc", `pkill -f "agent-companion/index.mjs" >/dev/null 2>&1 || true`], {
        stdio: "ignore",
      });

      killer.on("error", reject);
      killer.on("exit", () => resolve());
    });

    const child = spawn("bash", ["-lc", `node "${companionScript}" --folder "${workspace}"`], {
      cwd: repoRoot,
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        SHELL: "/bin/bash",
      },
    });

    child.unref();

    const finalState = await waitForToken();
    return NextResponse.json(
      {
        token: finalState.token ?? "",
        workspace: finalState.workspace ?? workspace,
        started: Boolean(child.pid),
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Could not restart the local companion.",
      },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  }
}
