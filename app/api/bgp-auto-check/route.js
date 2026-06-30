// app/api/bgp-auto-check/route.js
import { NextResponse } from "next/server";
import { listRouters, getDataFilePath } from "@/lib/router-store";
import { checkBgpAndNotify as junosCheck } from "@/lib/junos-client";
import { checkBgpAndNotify as mikrotikCheck } from "@/lib/mikrotik-client";

// এই route প্রতিবার সর্বশেষ routers.json ডেটা দিয়ে fresh রেসপন্স দেবে।
// এটা ছাড়া Next.js production build এ GET route handler স্ট্যাটিক
// রেসপন্স ক্যাশ করে রাখতে পারে — যেটা router add/delete এর পরেও পুরনো
// (stale) তথ্য দেখানোর কারণ হয়েছিল।
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const routers = listRouters();
  const dataFilePath = getDataFilePath();

  const debugInfo = routers.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    hasBotToken: Boolean(r.telegramBotToken),
    hasChatId: Boolean(r.telegramChatId),
  }));

  const eligible = routers.filter(
    (r) => r.telegramBotToken && r.telegramChatId
  );

  if (eligible.length === 0) {
    return NextResponse.json({
      checkedAt: new Date().toISOString(),
      results: [],
      totalRouters: routers.length,
      dataFilePath,          // ← এই path দেখলে বোঝা যাবে কোথায় পড়ছে
      debug: debugInfo,
      message: "Telegram configured কোনো রাউটার নেই।",
    });
  }

  const results = await Promise.allSettled(
    eligible.map(async (router) => {
      try {
        let bgp;
        if (router.kind === "mikrotik") {
          bgp = await mikrotikCheck(router);
        } else {
          bgp = await junosCheck(router, null, {
            mode: "operational",
            allLogicalSystems: true,
          });
        }

        const peersTotal =
          bgp.peersGrandTotal ?? bgp.peersTotal ?? bgp.peers?.length ?? 0;
        const downPeers =
          bgp.downPeersGrandTotal ??
          bgp.downPeers ??
          bgp.peers?.filter(
            (p) =>
              !String(p.state || "").toLowerCase().startsWith("establ") &&
              !p.established
          ).length ??
          0;

        return {
          routerId: router.id,
          routerName: router.name,
          routerHost: router.host,
          kind: router.kind,
          peersTotal,
          downPeers,
          notified: true,
          error: null,
        };
      } catch (err) {
        const errMsg = err.message || "অজানা এরর";
        try {
          if (router.kind !== "mikrotik" && router.telegramBotToken && router.telegramChatId) {
            const { sendJunosTelegram } = await import("@/lib/junos-client");
            await sendJunosTelegram({
              message: `⚠️ <b>BGP চেক ব্যর্থ — ${router.name || router.host}</b>\n${errMsg}\n\n⏰ ${new Date().toLocaleString("bn-BD", { timeZone: "Asia/Dhaka" })}`,
              botToken: router.telegramBotToken,
              chatId: router.telegramChatId,
            }).catch(() => null);
          }
        } catch (_) {}
        return {
          routerId: router.id,
          routerName: router.name,
          routerHost: router.host,
          kind: router.kind,
          peersTotal: null,
          downPeers: null,
          notified: false,
          error: errMsg,
        };
      }
    })
  );

  return NextResponse.json({
    checkedAt: new Date().toISOString(),
    results: results.map((r) =>
      r.status === "fulfilled" ? r.value : { error: r.reason?.message }
    ),
  });
}
