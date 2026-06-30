// app/api/mikrotik/bandwidth/route.js
//
// একটা সংরক্ষিত MikroTik রাউটার থেকে নির্দিষ্ট ইন্টারফেস/VLAN এর
// বর্তমান Rx/Tx bandwidth (Mbps) এক-বার (once) মাপার endpoint।
import { NextResponse } from "next/server";
import { getRouter } from "@/lib/router-store";
import { getBandwidth } from "@/lib/mikrotik-client";

export async function POST(request) {
  const body = await request.json();
  const { routerId, iface } = body;

  if (!routerId || !iface) {
    return NextResponse.json({ error: "routerId ও iface আবশ্যক।" }, { status: 400 });
  }

  const router = getRouter(routerId);
  if (!router) return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });
  if (router.kind !== "mikrotik") {
    return NextResponse.json({ error: "এই রাউটার MikroTik নয়।" }, { status: 400 });
  }

  try {
    const result = await getBandwidth(router, iface);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: err.message || "অজানা এরর হয়েছে।" }, { status: 502 });
  }
}
