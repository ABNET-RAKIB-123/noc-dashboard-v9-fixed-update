// app/api/mikrotik/bgp/route.js
//
// একটা MikroTik রাউটারের BGP পিয়ার/সেশন সারাংশ আনার endpoint। RouterOS v7
// এ "/routing/bgp/session" আর v6/পুরনো v7 এ "/routing/bgp/peer" — দুটোই
// lib/mikrotik-client.js এর getBgpSummary() এর ভিতরেই হ্যান্ডল হয়, তাই এখানে
// router এর ভার্সন নিয়ে ভাবতে হয় না।
// notify=true দিলে BGP down পিয়ারদের জন্য Telegram-এ alert পাঠানো হয়।
import { NextResponse } from "next/server";
import { getRouter } from "@/lib/router-store";
import { checkBgpAndNotify, getBgpSummary } from "@/lib/mikrotik-client";

export async function POST(request) {
  const body = await request.json();
  const { routerId, notify } = body;

  if (!routerId) {
    return NextResponse.json({ error: "routerId আবশ্যক।" }, { status: 400 });
  }

  const router = getRouter(routerId);
  if (!router) return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });
  if (router.kind !== "mikrotik") {
    return NextResponse.json({ error: "এই রাউটার MikroTik নয়।" }, { status: 400 });
  }

  try {
    // notify=true হলে down পিয়ারদের Telegram-এ পাঠানো হয়
    const result = notify ? await checkBgpAndNotify(router) : await getBgpSummary(router);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: err.message || "অজানা এরর হয়েছে।" }, { status: 502 });
  }
}

