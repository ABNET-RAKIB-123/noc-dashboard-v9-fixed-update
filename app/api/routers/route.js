// app/api/routers/route.js
import { NextResponse } from "next/server";
import { listRouters, addRouter, sanitize } from "@/lib/router-store";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const routers = listRouters().map(sanitize);
  return NextResponse.json({ routers });
}

export async function POST(request) {
  const body = await request.json();
  const kind = body.kind === "mikrotik" ? "mikrotik" : "junos";

  if (!body.name || !body.host) {
    return NextResponse.json({ error: "name ও host — এই ফিল্ডগুলো আবশ্যক।" }, { status: 400 });
  }

  if (kind === "junos") {
    if (!body.username || !body.protocol) {
      return NextResponse.json(
        { error: "Junos রাউটারের জন্য username ও protocol আবশ্যক।" },
        { status: 400 }
      );
    }
    if (!["ssh", "telnet", "snmp"].includes(body.protocol)) {
      return NextResponse.json({ error: "protocol হতে হবে ssh, telnet, বা snmp।" }, { status: 400 });
    }
  } else {
    // mikrotik
    const protocol = body.protocol || "https";
    if (!["https", "http", "api", "api-ssl"].includes(protocol)) {
      return NextResponse.json(
        { error: "protocol হতে হবে https, http, api, বা api-ssl।" },
        { status: 400 }
      );
    }
    if (!body.username) {
      return NextResponse.json({ error: "MikroTik রাউটারের জন্য username আবশ্যক।" }, { status: 400 });
    }
  }

  const router = addRouter({ ...body, kind });
  return NextResponse.json({ router: sanitize(router) }, { status: 201 });
}
