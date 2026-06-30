// app/api/mikrotik/telegram/route.js
//
// একটা সংরক্ষিত MikroTik রাউটারের Telegram bot token/chat ID দিয়ে
// একটা টেস্ট মেসেজ পাঠানোর endpoint — "Test Telegram" বাটনের জন্য।
import { NextResponse } from "next/server";
import { getRouter } from "@/lib/router-store";
import { sendTelegram } from "@/lib/mikrotik-client";

export async function POST(request) {
  const body = await request.json();
  const { routerId, message } = body;

  if (!routerId || !message) {
    return NextResponse.json({ error: "routerId ও message আবশ্যক।" }, { status: 400 });
  }

  const router = getRouter(routerId);
  if (!router) return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });
  if (router.kind !== "mikrotik") {
    return NextResponse.json({ error: "এই রাউটার MikroTik নয়।" }, { status: 400 });
  }
  if (!router.telegramBotToken || !router.telegramChatId) {
    return NextResponse.json(
      { error: "এই রাউটারে Telegram bot token / chat ID সেট করা নেই।" },
      { status: 400 }
    );
  }

  try {
    const result = await sendTelegram({
      message,
      botToken: router.telegramBotToken,
      chatId: router.telegramChatId,
    });
    return NextResponse.json({ success: true, telegram: result });
  } catch (err) {
    return NextResponse.json({ error: err.message || "অজানা এরর হয়েছে।" }, { status: 502 });
  }
}
