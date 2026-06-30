// app/api/mikrotik/interfaces/route.js
//
// একটা MikroTik রাউটারের সব ইন্টারফেসের নাম + running/disabled স্ট্যাটাস
// লিস্ট করার endpoint — Interface/Bandwidth ট্যাবে ড্রপডাউন/অটোকমপ্লিট
// দেখানোর জন্য, যাতে P2P বা VLAN ইন্টারফেসের নাম আন্দাজে টাইপ করতে না হয়।
import { NextResponse } from "next/server";
import { getRouter } from "@/lib/router-store";
import { listInterfaces } from "@/lib/mikrotik-client";

export async function POST(request) {
  const body = await request.json();
  const { routerId } = body;

  if (!routerId) {
    return NextResponse.json({ error: "routerId আবশ্যক।" }, { status: 400 });
  }

  const router = getRouter(routerId);
  if (!router) return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });
  if (router.kind !== "mikrotik") {
    return NextResponse.json({ error: "এই রাউটার MikroTik নয়।" }, { status: 400 });
  }

  try {
    const interfaces = await listInterfaces(router);
    return NextResponse.json({ interfaces });
  } catch (err) {
    return NextResponse.json({ error: err.message || "অজানা এরর হয়েছে।" }, { status: 502 });
  }
}
