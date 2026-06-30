// app/api/alerts/route.js
//
// সব MikroTik রাউটার মিলিয়ে Alert History — নতুন থেকে পুরনো দিকে, offset/limit
// দিয়ে পেজিনেটেড। ডিফল্টে limit=20 (যেমন বলা হয়েছিল), "Load more" চাপলে
// ফ্রন্টএন্ড offset বাড়িয়ে আবার কল করবে।
import { NextResponse } from "next/server";
import { listAlerts } from "@/lib/alert-log";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const offset = Number(searchParams.get("offset")) || 0;
  const limitParam = Number(searchParams.get("limit"));
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 100) : 20;

  const result = listAlerts({ offset, limit });
  return NextResponse.json(result);
}
