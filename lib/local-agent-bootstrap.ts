import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";

const LOCAL_COMPANION_PORT = 43127;

function isTruthy(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === "true";
}

const LOCAL_MODE =
  isTruthy(process.env.NEXT_PUBLIC_LOCAL) ||
  isTruthy(process.env.LOCAL) ||
  isTruthy(process.env.local);

function isPortOpen(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host: "127.0.0.1" });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => {
      socket.destroy();
      resolve(false);
    });
  });
}

export async function ensureLocalAgentCompanion(): Promise<void> {
  if (typeof window !== "undefined" || !LOCAL_MODE) return;

  const globalState = globalThis as typeof globalThis & {
    __novaLocalAgentBootstrapRan?: boolean;
  };

  if (globalState.__novaLocalAgentBootstrapRan) return;
  globalState.__novaLocalAgentBootstrapRan = true;

  if (await isPortOpen(LOCAL_COMPANION_PORT)) {
    return;
  }

  const candidates = [
    path.join(process.cwd(), "agent-companion", "index.mjs"),
    path.join(process.cwd(), "public", "nova-agent-companion.mjs"),
  ];

  const scriptPath = candidates.find((candidate) => existsSync(candidate));
  if (!scriptPath) return;

  const child = spawn(process.execPath, [scriptPath], {
    cwd: process.cwd(),
    detached: true,
    stdio: "ignore",
    env: {
      ...process.env,
      SHELL: process.env.SHELL ?? "/bin/bash",
    },
  });

  child.unref();
}
