// app/api/mikrotik/ping/route.js
//
// একটা সংরক্ষিত MikroTik রাউটার থেকে ad-hoc (one-off) ping চালানোর endpoint —
// ড্যাশবোর্ডে কোনো target সেভ না করেই দ্রুত টেস্ট করার জন্য।
import { NextResponse } from "next/server";
import { getRouter } from "@/lib/router-store";
import { pingHost } from "@/lib/mikrotik-client";

export async function POST(request) {
  const body = await request.json();
  const { routerId, host, srcAddress, count, interval } = body;

  if (!routerId || !host) {
    return NextResponse.json({ error: "routerId ও host আবশ্যক।" }, { status: 400 });
  }

  const router = getRouter(routerId);
  if (!router) return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });
  if (router.kind !== "mikrotik") {
    return NextResponse.json({ error: "এই রাউটার MikroTik নয়।" }, { status: 400 });
  }

  try {
    const result = await pingHost(router, { host, srcAddress, count, interval });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: err.message || "অজানা এরর হয়েছে।" }, { status: 502 });
  }
}
