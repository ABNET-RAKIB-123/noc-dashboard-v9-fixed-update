// app/api/debug/store/route.js — Temporary debug endpoint
import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const dataFile = path.join(process.cwd(), "data", "routers.json");
  try {
    const fileExists = fs.existsSync(dataFile);
    if (!fileExists) {
      return NextResponse.json({ cwd: process.cwd(), dataFile, fileExists: false, routers: [] });
    }
    const raw = fs.readFileSync(dataFile, "utf-8");
    const parsed = JSON.parse(raw.trim() || "[]");
    return NextResponse.json({
      cwd: process.cwd(),
      dataFile,
      fileExists: true,
      fileSize: raw.length,
      routerCount: parsed.length,
      routers: parsed.map((r) => ({
        id: r.id,
        name: r.name,
        kind: r.kind,
        hasBotToken: Boolean(r.telegramBotToken),
        hasChatId: Boolean(r.telegramChatId),
        chatId: r.telegramChatId || null,
      })),
    });
  } catch (err) {
    return NextResponse.json({ error: err.message, cwd: process.cwd(), dataFile });
  }
}
