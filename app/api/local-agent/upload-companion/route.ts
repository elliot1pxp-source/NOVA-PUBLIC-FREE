import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "No companion file was uploaded." },
        { status: 400, headers: { "Cache-Control": "no-store, max-age=0" } },
      );
    }

    const bytes = await file.arrayBuffer();
    return NextResponse.json(
      {
        ok: true,
        name: file.name,
        size: bytes.byteLength,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Unable to process the uploaded companion file.",
      },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  }
}
