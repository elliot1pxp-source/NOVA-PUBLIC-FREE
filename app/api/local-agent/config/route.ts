import { isLocalMode } from "@/lib/local-mode";
import { NextResponse } from "next/server";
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

export async function GET() {
  if (!isLocalMode()) {
    return NextResponse.json({ enabled: false, token: "", workspace: "" }, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  }

  const configPath = path.join(resolveRuntimeHomeDirectory(), ".nova-agent", "config.json");

  try {
    const raw = await fs.readFile(configPath, "utf-8");
    const parsed = JSON.parse(raw) as { token?: string; workspace?: string };

    return NextResponse.json(
      {
        enabled: true,
        token: typeof parsed.token === "string" ? parsed.token : "",
        workspace: typeof parsed.workspace === "string" ? parsed.workspace : "",
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch {
    return NextResponse.json(
      { enabled: true, token: "", workspace: "" },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
