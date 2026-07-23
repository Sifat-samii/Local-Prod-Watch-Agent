import { NextResponse } from "next/server";
import { clearSession } from "@/lib/auth";

/** Clear the browser session cookie. */
export async function POST() {
  await clearSession();
  return NextResponse.json({ ok: true });
}
