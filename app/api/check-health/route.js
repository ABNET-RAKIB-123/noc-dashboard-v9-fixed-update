// app/api/check-health/route.js
//
// Junos ও MikroTik দুটো রাউটারের জন্য Device Health (CPU, Memory, Uptime) আনার endpoint।
// POST { routerId }  →  { cpuPercent, memoryPercent, memoryUsedMB, memoryTotalMB, uptime }
import { NextResponse } from "next/server";
import { getRouter } from "@/lib/router-store";
import { getDeviceHealth as getJunosHealth } from "@/lib/junos-client";
import { getDeviceHealth as getMikrotikHealth } from "@/lib/mikrotik-client";

export async function POST(request) {
  const body = await request.json();
  const { routerId } = body;

  if (!routerId) {
    return NextResponse.json({ error: "routerId আবশ্যক।" }, { status: 400 });
  }

  const router = getRouter(routerId);
  if (!router) {
    return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });
  }

  try {
    const health =
      router.kind === "mikrotik"
        ? await getMikrotikHealth(router)
        : await getJunosHealth(router);

    return NextResponse.json({ health });
  } catch (err) {
    return NextResponse.json({ error: err.message || "Health তথ্য আনতে সমস্যা হয়েছে।" }, { status: 502 });
  }
}
