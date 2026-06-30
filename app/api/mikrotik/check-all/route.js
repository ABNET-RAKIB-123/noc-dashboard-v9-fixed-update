// app/api/mikrotik/check-all/route.js
//
// সব MikroTik রাউটারের সব target একসাথে (parallel) check করার endpoint —
// "All MikroTik" গ্লোবাল ভিউ-এর Start All / continuous-refresh এর জন্য।
// একটা রাউটার ব্যর্থ হলেও অন্যগুলোর রেজাল্ট আসবে (Promise.allSettled-এর মতো
// আচরণ — runCheck নিজেই প্রতিটা target আলাদাভাবে try/catch করে, আর এখানে
// প্রতিটা router-কেও আলাদাভাবে try/catch করা হয়েছে)।
import { NextResponse } from "next/server";
import { listRouters } from "@/lib/router-store";
import { runCheck } from "@/lib/mikrotik-client";
import { logAlerts } from "@/lib/alert-log";

export async function POST() {
  const routers = listRouters().filter((r) => r.kind === "mikrotik" && (r.targets || []).length > 0);

  if (routers.length === 0) {
    return NextResponse.json({ routers: [], checkedAt: new Date().toISOString() });
  }

  const perRouter = await Promise.all(
    routers.map(async (router) => {
      try {
        const result = await runCheck(router, {
          targets: router.targets || [],
          botToken: router.telegramBotToken,
          chatId: router.telegramChatId,
        });
        logAlerts({
          routerId: router.id,
          routerLabel: result.routerLabel,
          routerHost: result.routerHost,
          results: result.results,
        });
        return { routerId: router.id, ...result };
      } catch (err) {
        return {
          routerId: router.id,
          routerLabel: router.name,
          routerHost: router.host,
          error: err.message || "অজানা এরর হয়েছে।",
          results: [],
          checkedAt: new Date().toISOString(),
        };
      }
    })
  );

  return NextResponse.json({ routers: perRouter, checkedAt: new Date().toISOString() });
}
