import { isLocalMode } from "@/lib/local-mode";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = { "Cache-Control": "no-store, max-age=0" };

function localOnlyResponse() {
  return NextResponse.json(
    { error: "Restarting the app is available only in local hosting mode." },
    { status: 403, headers: NO_STORE_HEADERS },
  );
}

export async function GET() {
  if (!isLocalMode()) return localOnlyResponse();

  return NextResponse.json(
    { ready: process.env.NOVA_APP_RESTARTING !== "1" },
    {
      status: process.env.NOVA_APP_RESTARTING === "1" ? 503 : 200,
      headers: NO_STORE_HEADERS,
    },
  );
}

export async function POST(request: Request) {
  if (!isLocalMode()) return localOnlyResponse();

  const requestOrigin = request.headers.get("origin");
  if (
    request.headers.get("x-nova-local-restart") !== "1" ||
    (requestOrigin && requestOrigin !== new URL(request.url).origin)
  ) {
    return NextResponse.json(
      { error: "This local restart request is not allowed." },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const supervisorPid = Number(process.env.NOVA_DEV_BOOTSTRAP_PID);
  let supervisorAvailable = Number.isSafeInteger(supervisorPid) && supervisorPid > 1;
  if (supervisorAvailable) {
    try {
      // Next may serve route handlers from a child process, so the supervisor
      // is not necessarily this process's direct parent.
      process.kill(supervisorPid, 0);
    } catch {
      supervisorAvailable = false;
    }
  }

  if (!supervisorAvailable) {
    return NextResponse.json(
      { error: "Start NOVA with npm run dev or npm start to enable app restart." },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }

  process.env.NOVA_APP_RESTARTING = "1";
  setTimeout(() => {
    try {
      process.kill(supervisorPid, process.platform === "win32" ? "SIGBREAK" : "SIGUSR2");
    } catch {
      // The supervisor may already be shutting down.
    }
  }, 400).unref();

  return NextResponse.json(
    { restarting: true },
    { status: 202, headers: NO_STORE_HEADERS },
  );
}
