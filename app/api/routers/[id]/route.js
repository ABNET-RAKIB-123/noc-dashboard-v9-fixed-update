// app/api/routers/[id]/route.js
import { NextResponse } from "next/server";
import { getRouter, deleteRouter, updateRouter, sanitize } from "@/lib/router-store";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(_request, { params }) {
  const router = getRouter(params.id);
  if (!router) return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });
  return NextResponse.json({ router: sanitize(router) });
}

export async function PATCH(request, { params }) {
  const body = await request.json();

  // telegramBotToken খালি string হলে delete করা হয় না —
  // শুধু undefined/null হলেই skip।
  // body-তে যা আসে তাই merge করা হয়।
  const updated = updateRouter(params.id, body);
  if (!updated) return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });

  return NextResponse.json({ router: sanitize(updated) });
}

export async function DELETE(_request, { params }) {
  deleteRouter(params.id);
  return NextResponse.json({ ok: true });
}
