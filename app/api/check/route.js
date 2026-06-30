// app/api/check/route.js
import { NextResponse } from "next/server";
import { getRouter } from "@/lib/router-store";
import { getInterfaces, listInterfaceNames, getInterfaceStats, listInterfaceBandwidth, pingHost, runRawCommand, getBgpSummary, checkBgpAndNotify, getDeviceHealth } from "@/lib/junos-client";

export async function POST(request) {
  const body = await request.json();
  const { routerId, action, target, lrName, count, filter, rapid, ifName, ifNames, mode, rawCommand, allLogicalSystems } = body;

  if (!routerId || !action) {
    return NextResponse.json({ error: "routerId ও action আবশ্যক।" }, { status: 400 });
  }

  const router = getRouter(routerId);
  if (!router) {
    return NextResponse.json({ error: "রাউটার পাওয়া যায়নি।" }, { status: 404 });
  }

  try {
    // পুরনো combined ইন্টারফেস অ্যাকশন (SNMP ফলব্যাক হিসেবে রাখা হয়েছে)
    if (action === "interfaces") {
      const result = await getInterfaces(router, lrName, filter);
      return NextResponse.json({ result });
    }

    // নতুন ধাপ ১: শুধু ইন্টারফেস লিস্ট আনা
    if (action === "interface-list") {
      const result = await listInterfaceNames(router, lrName, filter);
      return NextResponse.json({ result });
    }

    // নতুন: সব ইন্টারফেসের Rx/Tx Mbps একসাথে আনা
    if (action === "interface-list-bw") {
      if (!ifNames || !Array.isArray(ifNames) || ifNames.length === 0) {
        return NextResponse.json({ error: "interface-list-bw-এর জন্য ifNames array আবশ্যক।" }, { status: 400 });
      }
      const result = await listInterfaceBandwidth(router, lrName, ifNames);
      return NextResponse.json({ result });
    }

    // নতুন ধাপ ২: নির্দিষ্ট ইন্টারফেসের terse + bandwidth (ম্যানুয়ালি টাইপ করা নাম-ও কাজ করে)
    if (action === "interface-stats") {
      if (!ifName) return NextResponse.json({ error: "interface-stats-এর জন্য ifName আবশ্যক।" }, { status: 400 });
      const result = await getInterfaceStats(router, lrName, ifName);
      return NextResponse.json({ result });
    }

    // mode-aware ping — mode: "operational" (>) বা "configuration" (#)।
    // rawCommand দেওয়া থাকলে সেটাই হুবহু পাঠানো হয় (এডিটেবল কমান্ড বক্স থেকে আসা স্ট্রিং)।
    if (action === "ping") {
      if (!target && !rawCommand) {
        return NextResponse.json({ error: "ping-এর জন্য target আবশ্যক।" }, { status: 400 });
      }
      const result = await pingHost(router, target, {
        count: count || 5,
        lrName,
        rapid: !!rapid,
        mode: mode === "configuration" ? "configuration" : "operational",
        rawCommand,
      });
      return NextResponse.json({ result });
    }

    // নতুন: সম্পূর্ণ raw CLI কমান্ড চালানো — mode অনুযায়ী operational (>) বা
    // configuration (#) প্রম্পট থেকে। এডিটেবল কমান্ড বক্স থেকে আসা কোনো কাস্টম
    // কমান্ড (ping/show/set ইত্যাদি) সরাসরি এখান দিয়ে চলে।
    if (action === "run-raw") {
      if (!rawCommand || !rawCommand.trim()) {
        return NextResponse.json({ error: "run-raw-এর জন্য rawCommand আবশ্যক।" }, { status: 400 });
      }
      const result = await runRawCommand(router, rawCommand, {
        mode: mode === "configuration" ? "configuration" : "operational",
      });
      return NextResponse.json({ result });
    }

    // নতুন: BGP সামারি — "show bgp summary", mode (>/#) ও lrName-aware।
    // allLogicalSystems=true হলে "show bgp summary logical-system all" চলে —
    // ডিভাইসের সব logical-system-এর BGP পিয়ার একসাথে দেখায়, lrName উপেক্ষা করে।
    // notify=true দিলে down পিয়ারদের Telegram-এ alert পাঠানো হয়।
    if (action === "bgp-summary") {
      const opts = {
        mode: mode === "configuration" ? "configuration" : "operational",
        allLogicalSystems: !!allLogicalSystems,
      };
      const result = body.notify
        ? await checkBgpAndNotify(router, lrName, opts)
        : await getBgpSummary(router, lrName, opts);
      return NextResponse.json({ result });
    }

    // নতুন: Device Health — CPU, Memory, Uptime
    if (action === "device-health") {
      const health = await getDeviceHealth(router);
      return NextResponse.json({ result: health });
    }

    return NextResponse.json({ error: `অজানা action: ${action}` }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: err.message || "অজানা এরর হয়েছে।" }, { status: 502 });
  }
}
