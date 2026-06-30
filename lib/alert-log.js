// lib/alert-log.js
//
// সব MikroTik রাউটার মিলিয়ে একটা কমন Alert History লগ — যখনই কোনো check-এ
// (single বা all-routers) কোনো target অ্যালার্ট কন্ডিশনে পড়ে (LINK DOWN /
// PACKET LOSS / HIGH LATENCY), সেটা এখানে এক-একটা এন্ট্রি হিসেবে যুক্ত হয়।
// নতুন এন্ট্রি সবসময় তালিকার শুরুতে (সবচেয়ে নতুন প্রথমে)।

import fs from "fs";
import path from "path";

const DATA_DIR = path.join(process.cwd(), "data");
const LOG_FILE = path.join(DATA_DIR, "alert-log.json");

// সীমাহীন বাড়তে দিলে ফাইল বড় হয়ে যাবে — তাই সর্বোচ্চ এই কয়টা এন্ট্রি রাখা হয়
const MAX_ENTRIES = 1000;

function ensureLog() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(LOG_FILE)) fs.writeFileSync(LOG_FILE, JSON.stringify([], null, 2));
}

function readAll() {
  ensureLog();
  try {
    return JSON.parse(fs.readFileSync(LOG_FILE, "utf-8"));
  } catch (_) {
    return [];
  }
}

function writeAll(entries) {
  ensureLog();
  fs.writeFileSync(LOG_FILE, JSON.stringify(entries.slice(0, MAX_ENTRIES), null, 2));
}

// একটা check-run এর সব রেজাল্ট থেকে, যেগুলোতে alert আছে সেগুলোকেই লগে যুক্ত করে।
// duplicate এড়ানোর কোনো দরকার নেই — প্রতিটা check-run নিজেই একটা টাইমস্ট্যাম্পড ঘটনা।
export function logAlerts({ routerId, routerLabel, routerHost, results }) {
  const alertResults = (results || []).filter((r) => r.alert);
  if (alertResults.length === 0) return [];

  const now = new Date().toISOString();
  const entries = alertResults.map((r) => ({
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
    routerId,
    routerLabel,
    routerHost,
    targetLabel: r.label,
    targetHost: r.host,
    message: r.alert,
    avgMs: r.avgMs ?? null,
    lossPercent: r.lossPercent ?? null,
    severity: r.received === 0 ? "down" : r.lossPercent >= 50 ? "down" : "warn",
  }));

  const all = readAll();
  const next = [...entries, ...all]; // নতুনগুলো শুরুতে
  writeAll(next);
  return entries;
}

// offset/limit দিয়ে পেজিনেটেড রিড — নতুন থেকে পুরনো দিকে
export function listAlerts({ offset = 0, limit = 20 } = {}) {
  const all = readAll();
  const page = all.slice(offset, offset + limit);
  return {
    entries: page,
    total: all.length,
    hasMore: offset + limit < all.length,
  };
}

export function clearAlerts() {
  writeAll([]);
}
