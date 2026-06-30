// app/api/mikrotik/[id]/targets/route.js
//
// একটা MikroTik রাউটারের targets[] লিস্ট ম্যানেজ করার endpoint —
// GET দিয়ে লিস্ট, PUT দিয়ে পুরো লিস্ট রিপ্লেস (add/edit/remove সবই
// ফ্রন্টএন্ড থেকে নতুন লিস্ট পাঠিয়ে করা হয়, যেমন আগের localStorage-ভিত্তিক
// UI তে হতো — শুধু এখন সার্ভার-সাইডে persist হয়)।
import { NextResponse } from "next/server";
import { getRouter, updateRouter, sanitize } from "@/lib/router-store";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(_request, { params }) {
  const router = getRouter(params.id);
  if (!router) return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });
  return NextResponse.json({ targets: router.targets || [] });
}

export async function PUT(request, { params }) {
  const router = getRouter(params.id);
  if (!router) return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });
  if (router.kind !== "mikrotik") {
    return NextResponse.json({ error: "এই রাউটার MikroTik নয়।" }, { status: 400 });
  }

  const body = await request.json();
  if (!Array.isArray(body.targets)) {
    return NextResponse.json({ error: "targets একটা array হতে হবে।" }, { status: 400 });
  }

  const updated = updateRouter(params.id, { targets: body.targets });
  return NextResponse.json({ router: sanitize(updated), targets: updated.targets });
}
