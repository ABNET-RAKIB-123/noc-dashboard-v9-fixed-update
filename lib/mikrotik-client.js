// lib/mikrotik-client.js
//
// MikroTik RouterOS REST API / native binary API ব্রিজ — মূলত
// abnet-noc-package এর abnet-backend/server.js থেকে পোর্ট করা হয়েছে,
// যাতে Express আলাদা সার্ভার না চালিয়ে একই Next.js ব্যাকএন্ডের ভিতরেই
// MikroTik রাউটার কথা বলতে পারে (Junos রাউটারের মতোই, একই backend)।

import https from "https";
import fetch from "node-fetch";
import { RouterOSAPI } from "node-routeros";

// RouterOS এর self-signed certificate accept করার জন্য (LAN এ সাধারণত valid cert থাকে না)
// SECLEVEL=0 দেওয়া হয়েছে কারণ RouterOS এর default certificate এর key strength
// নতুন OpenSSL/Node.js এর security level এর সাথে না মেলায় "SSL alert number 40
// (handshake failure)" error দেয় — এটা সেটা ঠিক করে।
const agent = new https.Agent({
  rejectUnauthorized: false,
  minVersion: "TLSv1",
  ciphers: "DEFAULT@SECLEVEL=0",
});

function routerAuthHeader(user, pass) {
  const token = Buffer.from(`${user}:${pass}`).toString("base64");
  return `Basic ${token}`;
}

const MAX_PING_COUNT = 200;
const MIN_PING_INTERVAL = 0.1; // সেকেন্ড — এর কম দেওয়া যাবে না

// ---------------------------------------------------------------------------
// REST API (www / www-ssl, /rest/... endpoint)
//
// routerCfg.protocol = 'http' দিলে www-ssl/certificate এড়িয়ে plain HTTP
// (RouterOS এর `www` service, default port 80) দিয়ে REST API কল করা হবে।
// এটা শুধুমাত্র তখনই ব্যবহার করুন যখন router টা একটা নিরাপদ/private LAN এ
// আছে — কারণ HTTP এ credentials plain text এ যায়।
// ---------------------------------------------------------------------------
async function routerosCall(routerCfg, path, method = "GET", body = null, timeoutMs = 15000) {
  const host = routerCfg.host;
  const user = routerCfg.username || routerCfg.user;
  const pass = routerCfg.password || routerCfg.pass;
  const useHttp = routerCfg.protocol === "http";
  const port = routerCfg.port || (useHttp ? 80 : 443);

  const scheme = useHttp ? "http" : "https";
  const url = `${scheme}://${host}:${port}/rest${path}`;

  // AbortController দিয়ে timeout সেট করা হলো — নাহলে router slow/unresponsive
  // হলে request চিরকাল ঝুলে থাকতে পারে
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await fetch(url, {
      method,
      agent: useHttp ? undefined : agent,
      signal: controller.signal,
      headers: {
        Authorization: routerAuthHeader(user, pass),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error(`Router এ request timeout হয়েছে (${timeoutMs / 1000}s) — ping count কমিয়ে দেখুন বা router/network চেক করুন`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const text = await res.text();
    let detail = text;
    try {
      const parsed = JSON.parse(text);
      detail = parsed.detail || parsed.message || parsed.error || text;
    } catch (_) {
      /* plain text হলে যেমন আছে তেমনই রাখা হলো */
    }
    throw new Error(`RouterOS API error ${res.status}: ${detail}`);
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Native binary API (api / api-ssl, port 8728 / 8729)
// ---------------------------------------------------------------------------
async function routerosApiCall(routerCfg, command, params = [], timeoutMs = 15000) {
  const host = routerCfg.host;
  const user = routerCfg.username || routerCfg.user;
  const pass = routerCfg.password || routerCfg.pass;
  const useTls = routerCfg.protocol === "api-ssl";
  const port = routerCfg.port || (useTls ? 8729 : 8728);

  const conn = new RouterOSAPI({
    host,
    user,
    password: pass,
    port: Number(port),
    timeout: Math.ceil(timeoutMs / 1000),
    tls: useTls
      ? {
          rejectUnauthorized: false,
          ciphers: "DEFAULT@SECLEVEL=0:ADH",
          dhparam: "auto",
          minVersion: "TLSv1",
        }
      : undefined,
  });

  try {
    await conn.connect();
    const result = await conn.write(command, params);
    return result;
  } catch (err) {
    let detail = err && err.message ? err.message : "";
    if (!detail && err && err.code) detail = `${err.code}`;
    if (!detail) {
      try {
        const str = String(err);
        detail = str && str !== "[object Object]" ? str : JSON.stringify(err);
      } catch (_) {
        detail = "অজানা/unspecified error (router থেকে কোনো readable error message আসেনি)";
      }
    }

    if (/ETIMEDOUT/i.test(detail)) {
      throw new Error(`Router এ connect করতে timeout হয়েছে — host/port (${host}:${port}) ঠিক আছে কিনা এবং 'api'/'api-ssl' service enable আছে কিনা চেক করুন`);
    }
    if (/ECONNREFUSED/i.test(detail)) {
      throw new Error(`Router connection refuse করেছে (${host}:${port}) — এই port এ service আসলেই চালু আছে কিনা, এবং firewall এ port খোলা আছে কিনা চেক করুন`);
    }
    if (/invalid user name or password/i.test(detail)) {
      throw new Error("Router এর username/password ভুল (api protocol দিয়ে login fail করেছে)");
    }
    if (/ssl|tls|handshake|wrong version number|decrypt/i.test(detail)) {
      throw new Error(`TLS/SSL handshake সমস্যা: ${detail} — api-ssl এর বদলে শুধু 'api' (plain, port 8728) দিয়ে test করে দেখুন এটা TLS-specific সমস্যা কিনা বোঝার জন্য`);
    }
    throw new Error(`RouterOS API (binary) error: ${detail}`);
  } finally {
    try {
      conn.close();
    } catch (_) {
      /* connection already closed হলে ignore করা হলো */
    }
  }
}

// RouterOS এর time format "00:00:00.030823" বা "30ms823us" দুটোই handle করে
function parseRouterTimeToMs(t) {
  const str = String(t);
  if (str.includes(":")) {
    const dotIdx = str.indexOf(".");
    if (dotIdx === -1) return 0;
    const frac = str.slice(dotIdx + 1, dotIdx + 4); // প্রথম ৩ ডিজিট = ms
    return parseInt(frac, 10) || 0;
  }
  if (str.includes("ms")) return parseFloat(str);
  if (str.includes("us")) return parseFloat(str) / 1000;
  return 0;
}

function isBinaryApiProtocol(routerCfg) {
  return routerCfg.protocol === "api" || routerCfg.protocol === "api-ssl";
}

// ---------------------------------------------------------------------------
// PING
// ---------------------------------------------------------------------------
export async function pingHost(routerCfg, { host, srcAddress, count = 10, interval } = {}) {
  if (!host) throw new Error("host আবশ্যক");

  count = Number(count) || 10;
  if (count > MAX_PING_COUNT) {
    throw new Error(`count খুব বেশি (${count})। RouterOS সাধারণত এর বেশি count এ "bad request" দেয়। অনুগ্রহ করে ${MAX_PING_COUNT} বা তার কম দিন।`);
  }

  let intervalSec = interval !== undefined && interval !== null && interval !== "" ? Number(interval) : 1;
  if (!Number.isFinite(intervalSec) || intervalSec <= 0) intervalSec = 1;
  if (intervalSec < MIN_PING_INTERVAL) {
    throw new Error(`interval খুব কম (${interval})। সর্বনিম্ন ${MIN_PING_INTERVAL} সেকেন্ড দিতে হবে, নাহলে router/network এ flood হতে পারে।`);
  }

  const dynamicTimeoutMs = Math.max(15000, count * intervalSec * 1200 + 5000);

  let result;
  if (isBinaryApiProtocol(routerCfg)) {
    const apiParams = [`=address=${host}`, `=count=${count}`, `=interval=${intervalSec}`];
    if (srcAddress) apiParams.push(`=src-address=${srcAddress}`);
    result = await routerosApiCall(routerCfg, "/ping", apiParams, dynamicTimeoutMs);
  } else {
    const body = { address: host, count: String(count), interval: String(intervalSec) };
    if (srcAddress) body["src-address"] = srcAddress;
    result = await routerosCall(routerCfg, "/ping", "POST", body, dynamicTimeoutMs);
  }

  let sent = 0,
    received = 0,
    totalMs = 0;
  for (const r of result) {
    sent++;
    if (r.time) {
      received++;
      totalMs += parseRouterTimeToMs(r.time);
    }
  }
  const avgMs = received > 0 ? +(totalMs / received).toFixed(1) : null;
  const lossPercent = sent > 0 ? +(((sent - received) / sent) * 100).toFixed(1) : 100;

  return { host, sent, received, avgMs, lossPercent, raw: result };
}

// ---------------------------------------------------------------------------
// BANDWIDTH
// ---------------------------------------------------------------------------
export async function getBandwidth(routerCfg, iface) {
  if (!iface) throw new Error("iface আবশ্যক");

  let data;
  if (isBinaryApiProtocol(routerCfg)) {
    const result = await routerosApiCall(routerCfg, "/interface/monitor-traffic", [`=interface=${iface}`, "=once="]);
    data = Array.isArray(result) ? result[0] : result;
  } else {
    const result = await routerosCall(routerCfg, "/interface/monitor-traffic", "POST", { interface: iface, once: "" });
    data = Array.isArray(result) ? result[0] : result;
  }

  const rxMbps = +((data["rx-bits-per-second"] || 0) / 1000000).toFixed(2);
  const txMbps = +((data["tx-bits-per-second"] || 0) / 1000000).toFixed(2);
  return { interface: iface, rxMbps, txMbps };
}

// ---------------------------------------------------------------------------
// INTERFACE LIST — P2P/VLAN/ইথারনেট ইন্টারফেসের নাম + running/disabled
// স্ট্যাটাস তালিকা করার জন্য (UI তে ড্রপডাউন/অটোকমপ্লিট দেখানোর কাজে লাগে,
// যাতে ইউজারকে ইন্টারফেসের নাম আন্দাজে টাইপ করতে না হয়)।
// ---------------------------------------------------------------------------
export async function listInterfaces(routerCfg) {
  let rows;
  if (isBinaryApiProtocol(routerCfg)) {
    rows = await routerosApiCall(routerCfg, "/interface/print", []);
  } else {
    rows = await routerosCall(routerCfg, "/interface", "GET");
  }
  return (Array.isArray(rows) ? rows : []).map((r) => ({
    name: r.name,
    type: r.type || "",
    running: r.running === true || r.running === "true",
    disabled: r.disabled === true || r.disabled === "true",
    comment: r.comment || "",
  }));
}

// ---------------------------------------------------------------------------
// TELEGRAM
// ---------------------------------------------------------------------------
export async function sendTelegram({ message, botToken, chatId }) {
  if (!message) throw new Error("message আবশ্যক");
  if (!botToken || !chatId) throw new Error("Telegram bot token / chat ID সেট করা নেই");

  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const tgRes = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: message }),
  });
  const tgData = await tgRes.json();
  if (!tgData.ok) throw new Error(tgData.description || "Telegram পাঠাতে ব্যর্থ");
  return tgData;
}

// ---------------------------------------------------------------------------
// COMBINED CHECK — একটা router এর সব targets ping করে, limit cross করলে
// bandwidth সহ Telegram এ alert পাঠায়। (server.js এর /api/check এর single-group
// সংস্করণ — এখানে routerCfg সবসময় একটাই router এর জন্য, কারণ store-এ প্রতিটা
// router আলাদা document হিসেবে থাকে।)
// ---------------------------------------------------------------------------
export async function runCheck(routerCfg, { targets, botToken, chatId } = {}) {
  const routerLabel = routerCfg.name || routerCfg.host || "Router";
  const routerHostIp = routerCfg.host || "unknown";

  const targetPromises = (targets || []).map(async (t) => {
    try {
      const pingRes = await pingHost(routerCfg, {
        host: t.host,
        srcAddress: t.srcAddress || routerCfg.srcAddress,
        count: t.count || routerCfg.pingCount || 100,
        interval: t.interval ?? routerCfg.pingInterval ?? 0.1,
      });

      const srcTag = `Router=${routerLabel}(${routerHostIp}) SrcIP=${t.srcAddress || routerCfg.srcAddress || "default"}`;

      let alert = null;
      const lossLimit = t.lossLimit ?? routerCfg.lossLimit ?? 2;
      const msLimit = t.ms ?? t.msLimit ?? routerCfg.msLimit ?? 50;
      if (pingRes.received === 0) {
        alert = `LINK DOWN - ${t.label} (${t.host}) | ${srcTag} | no response`;
      } else if (pingRes.lossPercent >= lossLimit) {
        alert = `PACKET LOSS - ${t.label} (${t.host}) | ${srcTag} | loss=${pingRes.lossPercent}%`;
      } else if (pingRes.avgMs > msLimit) {
        alert = `HIGH LATENCY - ${t.label} (${t.host}) | ${srcTag} | avg=${pingRes.avgMs}ms (limit ${msLimit}ms)`;
      }

      let bandwidth = null;
      if (alert && t.vlan) {
        bandwidth = await getBandwidth(routerCfg, t.vlan).catch(() => null);
        if (bandwidth && !bandwidth.error) {
          alert += ` | BW(${t.vlan}): RX=${bandwidth.rxMbps}Mbps TX=${bandwidth.txMbps}Mbps`;
        }
      }

      if (alert && botToken && chatId) {
        await sendTelegram({ message: alert, botToken, chatId }).catch((e) =>
          console.error("[Telegram ping alert পাঠাতে ব্যর্থ]", routerLabel, e.message)
        );
      }

      return {
        ...pingRes,
        bandwidth,
        alert,
        label: t.label,
        srcAddress: t.srcAddress || null,
        routerLabel,
        routerHost: routerHostIp,
      };
    } catch (err) {
      return {
        host: t.host,
        error: err.message,
        label: t.label,
        srcAddress: t.srcAddress || null,
        routerLabel,
        routerHost: routerHostIp,
      };
    }
  });

  const results = await Promise.all(targetPromises);
  return { routerLabel, routerHost: routerHostIp, results, checkedAt: new Date().toISOString() };
}

// ---------------------------------------------------------------------------
// BGP SUMMARY — RouterOS v7 এ BGP মেনু "/routing/bgp/session" (connection-ভিত্তিক),
// আর v6/পুরনো v7 তে "/routing/bgp/peer"। দুটো ভিন্ন শেপ, তাই আগে v7 চেষ্টা করা হয়,
// সেটা খালি/error দিলে v6 ফলব্যাক করা হয় — ইউজারকে RouterOS ভার্সন জিজ্ঞেস করতে হয় না।
// ---------------------------------------------------------------------------
function normalizeBgpRow(row, schema) {
  // schema "v7" (session) বা "v6" (peer) — দুটোর ফিল্ড নাম আলাদা
  if (schema === "v7") {
    // RouterOS v7 "/routing/bgp/session" এ কোনো "state" field নেই।
    // পরিবর্তে ".flags" field-এ "E" থাকলে Established বোঝায়।
    const flags = row[".flags"] || row["flags"] || "";
    const established =
      row.established === true ||
      row.established === "true" ||
      /established/i.test(row.state || "") ||
      (typeof flags === "string" && flags.includes("E")) ||
      (typeof flags === "number" && (flags & 1) === 1);
    const stateText = established ? "Established" : (row.state || "Not Established");
    return {
      name: row.name || row.peer || "",
      remoteAddress: row["remote.address"] || row["remote-address"] || "",
      remoteAs: row["remote.as"] || row["remote-as"] || row["as"] || "",
      state: stateText,
      established,
      uptime: row.uptime || "",
      prefixCount: row["prefix-count"] ?? row.prefixCount ?? null,
    };
  }
  // v6 শেপ
  const established = /established/i.test(row.state || "");
  return {
    name: row.name || "",
    remoteAddress: row["remote-address"] || "",
    remoteAs: row["remote-as"] || "",
    state: row.state || "unknown",
    established,
    uptime: row.uptime || "",
    prefixCount: row["prefix-count"] ?? null,
  };
}

export async function getBgpSummary(routerCfg) {
  let rows = null;
  let schema = null;
  let lastErr = null;

  // প্রথমে RouterOS v7 এর "/routing/bgp/session" চেষ্টা করা হয়
  try {
    if (isBinaryApiProtocol(routerCfg)) {
      rows = await routerosApiCall(routerCfg, "/routing/bgp/session/print", []);
    } else {
      rows = await routerosCall(routerCfg, "/routing/bgp/session", "GET");
    }
    if (Array.isArray(rows) && rows.length > 0) schema = "v7";
  } catch (err) {
    lastErr = err;
    rows = null;
  }

  // v7 খালি/error দিলে v6 এর "/routing/bgp/peer" ফলব্যাক
  if (!rows || rows.length === 0) {
    try {
      if (isBinaryApiProtocol(routerCfg)) {
        rows = await routerosApiCall(routerCfg, "/routing/bgp/peer/print", []);
      } else {
        rows = await routerosCall(routerCfg, "/routing/bgp/peer", "GET");
      }
      schema = "v6";
    } catch (err) {
      // দুটো endpoint-ই ব্যর্থ হলে BGP প্যাকেজ enable নেই বা পিয়ার সেট করা নেই ধরে নেওয়া হয়
      if (!rows) {
        throw new Error(
          `BGP তথ্য আনা যায়নি — BGP package enable আছে কিনা এবং কোনো peer/connection সেট করা আছে কিনা চেক করুন। (${
            lastErr?.message || err.message
          })`
        );
      }
    }
  }

  const peers = (rows || []).map((r) => normalizeBgpRow(r, schema));
  const peersTotal = peers.length;
  const downPeers = peers.filter((p) => !p.established).length;

  return { schema, peersTotal, downPeers, peers };
}


// ---------------------------------------------------------------------------
// BGP CHECK + TELEGRAM NOTIFY — BGP পিয়ার down হলে Telegram-এ alert পাঠানো
// ---------------------------------------------------------------------------
export async function checkBgpAndNotify(routerCfg) {
  const result = await getBgpSummary(routerCfg);

  const botToken = routerCfg.telegramBotToken;
  const chatId = routerCfg.telegramChatId;
  const hasNotif = botToken && chatId;

  if (hasNotif) {
    // MikroTik parsed peer: { name, remoteAddress, remoteAs, state, established, uptime, ... }
    const allPeers = result.peers || [];
    const downPeers = allPeers.filter((p) => !p.established);

    if (downPeers.length > 0) {
      const peerList = downPeers.map((p) =>
        `• ${p.name || p.remoteAddress || "?"} (AS${p.remoteAs || "?"}) — ${p.state || "unknown"}`
      ).join("\n");
      const msg =
        `🔴 BGP ALERT — ${routerCfg.name || routerCfg.host}\n` +
        `${downPeers.length}টি পিয়ার DOWN (মোট ${allPeers.length}টি)\n\n` +
        `${peerList}\n\n` +
        `⏰ ${new Date().toLocaleString("bn-BD", { timeZone: "Asia/Dhaka" })}`;
      await sendTelegram({ message: msg, botToken, chatId }).catch((e) =>
        console.error("[Telegram BGP ALERT পাঠাতে ব্যর্থ]", routerCfg.name, e.message)
      );
    } else if (allPeers.length > 0) {
      const msg =
        `✅ BGP OK — ${routerCfg.name || routerCfg.host}\n` +
        `সব ${allPeers.length}টি পিয়ার Established\n\n` +
        `⏰ ${new Date().toLocaleString("bn-BD", { timeZone: "Asia/Dhaka" })}`;
      await sendTelegram({ message: msg, botToken, chatId }).catch((e) =>
        console.error("[Telegram BGP OK পাঠাতে ব্যর্থ]", routerCfg.name, e.message)
      );
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// DEVICE HEALTH — CPU, Memory, Uptime (RouterOS REST API দিয়ে)
// ---------------------------------------------------------------------------
export async function getDeviceHealth(routerCfg) {
  let cpuPercent = null;
  let memoryPercent = null;
  let memoryUsedMB = null;
  let memoryTotalMB = null;
  let uptime = null;

  try {
    // CPU load — /system/resource endpoint
    const resource = isBinaryApiProtocol(routerCfg)
      ? (await routerosApiCall(routerCfg, "/system/resource/print", []))[0]
      : (await routerosCall(routerCfg, "/system/resource", "GET"))[0] ||
        await routerosCall(routerCfg, "/system/resource", "GET").then(r => Array.isArray(r) ? r[0] : r);

    if (resource) {
      cpuPercent = parseInt(resource["cpu-load"] ?? resource["cpu_load"] ?? null, 10);
      if (isNaN(cpuPercent)) cpuPercent = null;

      const freeMemory = parseInt(resource["free-memory"] ?? resource["free_memory"] ?? 0, 10);
      const totalMemory = parseInt(resource["total-memory"] ?? resource["total_memory"] ?? 0, 10);
      if (totalMemory > 0) {
        memoryUsedMB = Math.round((totalMemory - freeMemory) / 1024 / 1024);
        memoryTotalMB = Math.round(totalMemory / 1024 / 1024);
        memoryPercent = Math.round(((totalMemory - freeMemory) / totalMemory) * 100);
      }

      uptime = resource["uptime"] || resource["up-time"] || null;
    }
  } catch (_) {
    // health পাওয়া না গেলে null ফেরানো হয়
  }

  return { cpuPercent, memoryPercent, memoryUsedMB, memoryTotalMB, uptime };
}
