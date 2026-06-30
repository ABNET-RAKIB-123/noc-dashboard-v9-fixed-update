// lib/router-store.js
//
// একটি ইউনিফায়েড ফাইল-ব্যাকড স্টোর — MikroTik (RouterOS) এবং Junos (Juniper)
// দুই ধরনের রাউটারই একই data/routers.json ফাইলে, একই লিস্টে সংরক্ষণ করে।
// প্রতিটা রাউটার অবজেক্টে একটা `kind: "mikrotik" | "junos"` ফিল্ড থাকে যা
// বলে দেয় কোন ক্লায়েন্ট/প্রোটোকল ব্যবহার হবে। প্রোডাকশনে দরকার হলে এটাকে
// সহজেই কোনো ডেটাবেজে বদলে নেওয়া যাবে, কিন্তু এই অ্যাপের জন্য একটা লোকাল
// JSON ফাইলই যথেষ্ট।

import fs from "fs";
import path from "path";

// Next.js production build-এ process.cwd() সবসময় project root দেখায়।
// Development ও Production দুটোতেই এটাই সবচেয়ে reliable।
// data/ ফোল্ডার project root-এ থাকে।
const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "routers.json");

function ensureStore() {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 2), "utf-8");
  } catch (err) {
    console.error("[router-store] ensureStore failed:", err.message, "DATA_FILE:", DATA_FILE);
  }
}

export function listRouters() {
  ensureStore();
  // fs.readFileSync সরাসরি disk থেকে পড়ে — Node.js এর require cache এখানে প্রযোজ্য নয়।
  // কিন্তু Next.js production build-এ module-level caching হতে পারে, তাই
  // প্রতিবার fresh read করা নিশ্চিত করতে try/catch দিয়ে পড়া হয়।
  try {
    const raw = fs.readFileSync(DATA_FILE, "utf-8");
    const parsed = JSON.parse(raw.trim() || "[]");
    return parsed.map((r) => (r.kind ? r : { ...r, kind: "junos" }));
  } catch (_) {
    return [];
  }
}

export function saveRouters(routers) {
  try {
    ensureStore();
    fs.writeFileSync(DATA_FILE, JSON.stringify(routers, null, 2), "utf-8");
  } catch (err) {
    console.error("[router-store] saveRouters failed:", err.message, "| DATA_FILE:", DATA_FILE);
    throw err;
  }
}

// Debug — path কোথায় দেখার জন্য
export function getDataFilePath() {
  return DATA_FILE;
}

function defaultPort(kind, protocol) {
  if (kind === "mikrotik") {
    return { https: 443, http: 80, api: 8728, "api-ssl": 8729 }[protocol] || 443;
  }
  if (protocol === "ssh") return 22;
  if (protocol === "telnet") return 23;
  if (protocol === "snmp") return 161;
  return 22;
}

// ---------------------------------------------------------------------------
// addRouter — kind অনুযায়ী আলাদা শেপের অবজেক্ট তৈরি করে, কিন্তু সবসময়
// id/kind/name/host/createdAt কমন ফিল্ড রাখে যাতে UI একইভাবে লিস্ট করতে পারে।
// ---------------------------------------------------------------------------
export function addRouter(router) {
  const routers = listRouters();
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const kind = router.kind === "mikrotik" ? "mikrotik" : "junos";

  let newRouter;
  if (kind === "mikrotik") {
    newRouter = {
      id,
      kind,
      name: router.name,
      host: router.host,
      protocol: router.protocol || "https", // https | http | api | api-ssl
      port: router.port || defaultPort(kind, router.protocol || "https"),
      username: router.username || "",
      password: router.password || "",
      srcAddress: router.srcAddress || "",
      pingCount: Number(router.pingCount) || 100,
      pingInterval: Number(router.pingInterval) || 0.1,
      lossLimit: Number(router.lossLimit) || 2,
      msLimit: Number(router.msLimit) || 50,
      targets: Array.isArray(router.targets) ? router.targets : [],
      // Telegram alert + continuous check শুধু MikroTik রাউটারের জন্যই (যেমন আগে ছিল)
      telegramBotToken: router.telegramBotToken || "",
      telegramChatId: router.telegramChatId || "",
      continuousIntervalSec: Number(router.continuousIntervalSec) || 60,
      createdAt: new Date().toISOString(),
    };
  } else {
    newRouter = {
      id,
      kind,
      name: router.name,
      host: router.host,
      username: router.username,
      password: router.password, // ডেমো/ইন্টারনাল টুল হিসেবে রাখা হলো; প্রোডাকশনে vault/secret manager ব্যবহার করুন
      protocol: router.protocol, // "ssh" | "telnet" | "snmp"
      port: router.port || defaultPort(kind, router.protocol),
      snmpCommunity: router.snmpCommunity || "public",
      logicalRouters: [], // discover করার পরে ভরবে
      // Telegram — BGP Up/Down নোটিফিকেশনের জন্য
      telegramBotToken: router.telegramBotToken || "",
      telegramChatId: router.telegramChatId || "",
      createdAt: new Date().toISOString(),
    };
  }

  routers.push(newRouter);
  saveRouters(routers);
  return newRouter;
}

export function updateRouter(id, patch) {
  const routers = listRouters();
  const idx = routers.findIndex((r) => r.id === id);
  if (idx === -1) return null;
  routers[idx] = { ...routers[idx], ...patch };
  saveRouters(routers);
  return routers[idx];
}

export function deleteRouter(id) {
  const routers = listRouters().filter((r) => r.id !== id);
  saveRouters(routers);
}

export function getRouter(id) {
  return listRouters().find((r) => r.id === id) || null;
}

// পাসওয়ার্ড/কমিউনিটি স্ট্রিং ছাড়া রাউটার অবজেক্ট ফেরত দেয় (ফ্রন্টএন্ডে পাঠানোর জন্য নিরাপদ)
export function sanitize(router) {
  if (!router) return null;
  const { password, snmpCommunity, telegramBotToken, ...safe } = router;
  return {
    ...safe,
    hasPassword: Boolean(password),
    hasSnmpCommunity: Boolean(snmpCommunity),
    hasTelegramBotToken: Boolean(telegramBotToken),
  };
}
