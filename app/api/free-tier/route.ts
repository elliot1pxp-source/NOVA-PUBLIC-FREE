import { NextResponse } from "next/server";
import { getFreeTierStatus } from "@/lib/free-tier";
import { getFreeTierIdentity } from "@/lib/free-tier-identity";

export async function GET(req: Request) {
  try {
    const identity = getFreeTierIdentity(req);
    const status = await getFreeTierStatus(identity);
    const response = NextResponse.json(status);
    if (identity.setCookie) response.headers.append("Set-Cookie", identity.setCookie);
    return response;
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to retrieve free tier status" },
      { status: 500 }
    );
  }
}
