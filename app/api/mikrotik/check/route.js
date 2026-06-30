// app/api/mikrotik/check/route.js
//
// একটা সংরক্ষিত MikroTik রাউটারের (routerId দিয়ে) সব targets একসাথে check করে।
// targets না দিলে router এর নিজের সংরক্ষিত targets ব্যবহার হয় — এটাই
// ড্যাশবোর্ডের "Test this router" / continuous-check বাটনের মূল endpoint।
// যেকোনো target অ্যালার্ট কন্ডিশনে পড়লে তা সাথে সাথে Alert History লগে যুক্ত হয়।
import { NextResponse } from "next/server";
import { getRouter } from "@/lib/router-store";
import { runCheck } from "@/lib/mikrotik-client";
import { logAlerts } from "@/lib/alert-log";

export async function POST(request) {
  const body = await request.json();
  const { routerId, targets } = body;

  if (!routerId) {
    return NextResponse.json({ error: "routerId আবশ্যক।" }, { status: 400 });
  }

  const router = getRouter(routerId);
  if (!router) {
    return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });
  }
  if (router.kind !== "mikrotik") {
    return NextResponse.json({ error: "এই রাউটার MikroTik নয়।" }, { status: 400 });
  }

  try {
    const result = await runCheck(router, {
      targets: targets || router.targets || [],
      botToken: router.telegramBotToken,
      chatId: router.telegramChatId,
    });
    logAlerts({
      routerId: router.id,
      routerLabel: result.routerLabel,
      routerHost: result.routerHost,
      results: result.results,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: err.message || "অজানা এরর হয়েছে।" }, { status: 502 });
  }
}

