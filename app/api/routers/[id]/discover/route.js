// app/api/routers/[id]/discover/route.js
import { NextResponse } from "next/server";
import { getRouter, updateRouter, sanitize } from "@/lib/router-store";
import { discoverLogicalRouters } from "@/lib/junos-client";

export async function POST(_request, { params }) {
  const router = getRouter(params.id);
  if (!router) return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });

  if (router.kind === "mikrotik") {
    return NextResponse.json(
      { error: "Logical Router ডিসকভারি শুধু Junos রাউটারের জন্য — MikroTik এ এটা প্রযোজ্য নয়।" },
      { status: 400 }
    );
  }

  try {
    const lrNames = await discoverLogicalRouters(router);
    const updated = updateRouter(router.id, { logicalRouters: lrNames });
    return NextResponse.json({ router: sanitize(updated), logicalRouters: lrNames });
  } catch (err) {
    return NextResponse.json(
      { error: `Logical Router খুঁজে পাওয়া যায়নি: ${err.message}` },
      { status: 502 }
    );
  }
}
