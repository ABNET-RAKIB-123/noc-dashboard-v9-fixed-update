// app/components/CheckPanel.js
"use client";

import { useState, Fragment } from "react";

// bps সংখ্যাগুলো Mbps-এ রূপান্তর করে stats টেক্সট পরিষ্কার করে দেখায়।
// যেমন: "220146968" → "220.15 Mbps", "16376664" → "16.38 Mbps"
function formatStatsWithMbps(text) {
  if (!text) return text;
  // লাইনগুলো ধরে ধরে bps কলাম খোঁজা হচ্ছে।
  // Junos Statistics লাইনের শেষে বড় সংখ্যা (≥1000) থাকলে সেটা bps হিসেবে রূপান্তর।
  return text
    .split("\n")
    .map((line) => {
      // "bps" হেডার লাইন বা Marker Statistics লাইন — অপরিবর্তিত রাখা
      if (/\bbps\b/.test(line) || /Marker Statistics/i.test(line)) return line;
      // লাইনের শেষ টোকেন বড় সংখ্যা (≥10000) হলে → Mbps দেখানো হবে
      return line.replace(/(\b)(\d{5,})(\s*)$/, (_, pre, num, trail) => {
        const mbps = (Number(num) / 1_000_000).toFixed(2);
        return `${pre}${num}${trail}  → ${mbps} Mbps`;
      });
    })
    .join("\n");
}
import PromptBreadcrumb from "./PromptBreadcrumb";

const TABS = [
  { id: "ping", label: "Ping" },
  { id: "interfaces", label: "Interface ও Bandwidth" },
  { id: "bgp", label: "BGP Summary" },
  { id: "health", label: "Device Health" },
];

// Uptime format helper — Junos: "226 days, 17 hours, 40 minutes, 8 seconds"
// RouterOS: "10w3d4h47m10s" দুটোই সুন্দরভাবে দেখানো হয়।
function formatUptime(raw) {
  if (!raw) return "—";
  if (raw.includes("day") || raw.includes("hour")) return raw; // Junos — already readable
  // RouterOS style compact
  const m = raw.match(/(?:(\d+)w)?(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
  if (!m) return raw;
  const [, w, d, h, min] = m;
  const parts = [];
  if (w) parts.push(`${w}w`);
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (min) parts.push(`${min}m`);
  return parts.length ? parts.join(" ") : raw;
}

// Operational ('>') ও Configuration ('#') মোডে একই অপারেশনাল কমান্ডের syntax আলাদা —
// configuration মোড থেকে চালাতে হলে আগে "run " যুক্ত করতে হয়।
// যেমন: ping ... → run ping ...   (NOC@IPCL_CR# run ping logical-system NIX_RT count 100 rapid 10.111.14.2)
function buildPingCliString({ target, count, rapid, lrName, mode }) {
  const lrPart = lrName && lrName !== "__default__" ? ` logical-system ${lrName}` : "";
  const rapidPart = rapid ? " rapid" : "";
  const base = `ping ${target || ""} count ${count}${rapidPart}${lrPart}`.replace(/\s+/g, " ").trim();
  return mode === "configuration" ? `run ${base}` : base;
}

export default function CheckPanel({ router, lrName }) {
  const [tab, setTab] = useState("ping");

  // --- Operational ('>') / Configuration ('#') মোড ---
  const [mode, setMode] = useState("operational");
  function toggleMode() {
    setMode((m) => (m === "configuration" ? "operational" : "configuration"));
  }

  // --- Ping state ---
  const [target, setTarget] = useState("8.8.8.8");
  const [count, setCount] = useState(5);
  const [rapid, setRapid] = useState(false);
  const [pingLoading, setPingLoading] = useState(false);
  const [pingError, setPingError] = useState("");
  const [pingOutput, setPingOutput] = useState(null);

  // এডিটেবল raw কমান্ড বক্স — target/count/rapid/mode বদলালে অটো-সিঙ্ক হয়, কিন্তু
  // ব্যবহারকারী চাইলে হাতে বদলেও দিতে পারেন (তখন সেটাই হুবহু পাঠানো হবে)।
  const [cmdOverride, setCmdOverride] = useState(null); // null = অটো-সিঙ্ক চালু
  const liveCmd = buildPingCliString({ target, count: rapid ? Math.max(count, 100) : count, rapid, lrName, mode });
  const effectiveCmd = cmdOverride !== null ? cmdOverride : liveCmd;

  function handleCmdEdit(value) {
    setCmdOverride(value);
  }
  function resetCmdToAuto() {
    setCmdOverride(null);
  }

  // --- Interface state ---
  const [filter, setFilter] = useState("IPCL");
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [ifList, setIfList] = useState(null); // { mode, interfaces }

  const [selectedIf, setSelectedIf] = useState(null); // string ifName
  const [manualIfName, setManualIfName] = useState(""); // ম্যানুয়ালি টাইপ করা ইন্টারফেস নাম
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState("");
  const [statsOutput, setStatsOutput] = useState(null);

  // সব ইন্টারফেসের Rx/Tx Mbps একসাথে দেখানোর state
  const [bwLoading, setBwLoading] = useState(false);
  const [bwError, setBwError] = useState("");
  const [bwMap, setBwMap] = useState(null); // { [ifName]: { rxMbps, txMbps } }

  // --- BGP Summary state ---
  const [bgpLoading, setBgpLoading] = useState(false);
  const [bgpError, setBgpError] = useState("");
  const [bgpOutput, setBgpOutput] = useState(null); // { raw, groups, peersTotal, downPeers, headerTables, peers } বা { logicalSystems, peers, ... } (all মোডে)
  const [bgpShowRaw, setBgpShowRaw] = useState(false);
  const [bgpAllLs, setBgpAllLs] = useState(false); // true হলে "logical-system all" — lrName উপেক্ষা করে সব LR একসাথে
  const [bgpNotifyStatus, setBgpNotifyStatus] = useState(""); // Telegram notify status

  // --- Device Health state ---
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState("");
  const [healthData, setHealthData] = useState(null);

  async function fetchBgpSummary() {
    setBgpLoading(true);
    setBgpError("");
    setBgpOutput(null);
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routerId: router.id,
          action: "bgp-summary",
          lrName,
          mode,
          allLogicalSystems: bgpAllLs,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "BGP summary আনতে সমস্যা হয়েছে।");
      setBgpOutput(data.result);
    } catch (err) {
      setBgpError(err.message);
    } finally {
      setBgpLoading(false);
    }
  }

  async function notifyBgpTelegram() {
    setBgpNotifyStatus("পাঠানো হচ্ছে…");
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routerId: router.id,
          action: "bgp-summary",
          lrName,
          mode,
          allLogicalSystems: bgpAllLs,
          notify: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Telegram পাঠাতে ব্যর্থ।");
      setBgpOutput(data.result);
      const downCount = data.result?.downPeers ?? 0;
      setBgpNotifyStatus(downCount > 0 ? `✅ ${downCount}টি down পিয়ার Telegram-এ পাঠানো হয়েছে` : "✅ সব পিয়ার UP — কোনো alert নেই");
    } catch (err) {
      setBgpNotifyStatus(`❌ ব্যর্থ: ${err.message}`);
    }
    setTimeout(() => setBgpNotifyStatus(""), 5000);
  }

  async function fetchDeviceHealth() {
    setHealthLoading(true);
    setHealthError("");
    setHealthData(null);
    try {
      const res = await fetch("/api/check-health", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routerId: router.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Health তথ্য আনতে সমস্যা হয়েছে।");
      setHealthData(data.health);
    } catch (err) {
      setHealthError(err.message);
    } finally {
      setHealthLoading(false);
    }
  }

  // --- BGP পিয়ার ping state ---
  // BGP টেবিলের প্রতিটা পিয়ারের পাশে একটা ping বাটন থাকে — ক্লিক করলে সেই
  // পিয়ারের IP-কে টার্গেট করে ping চলে। "logical-system all" মোডে প্রতিটা
  // পিয়ার ভিন্ন ভিন্ন LR-এর হতে পারে, তাই প্যানেল-ওয়াইড lrName না ব্যবহার করে
  // পিয়ারের নিজস্ব logicalSystem ট্যাগ অনুযায়ী আলাদাভাবে logical-system যুক্ত
  // করা হয় — ঠিক যেমন: ping <ip> count 100 rapid logical-system GGC_RT
  const [bgpPingTarget, setBgpPingTarget] = useState(null); // কোন পিয়ারের জন্য ping চলছে/দেখানো হচ্ছে (peer+ls key)
  const [bgpPingLoading, setBgpPingLoading] = useState(false);
  const [bgpPingError, setBgpPingError] = useState("");
  const [bgpPingOutput, setBgpPingOutput] = useState(null);
  const [bgpPingRapid, setBgpPingRapid] = useState(true);
  const [bgpPingCount, setBgpPingCount] = useState(100);

  function bgpPeerKey(p) {
    return `${p.logicalSystem || lrName || "default"}::${p.peer}`;
  }

  // Junos-এ "default" নামের কোনো logical-system আসলে base/default routing
  // instance-কেই বোঝায় — তাই কমান্ডে "logical-system default" যুক্ত করলে
  // syntax error হয় (ডিভাইস "default" কে বৈধ logical-system নাম হিসেবে নেয় না)।
  // এই হেল্পার "default" বা "__default__" হলে null ফেরায়, যাতে withInstance()
  // কোনো logical-system suffix যুক্ত না করে।
  function normalizeLrForCommand(lr) {
    if (!lr || lr === "__default__" || lr.toLowerCase() === "default") return null;
    return lr;
  }

  async function runBgpPeerPing(p) {
    const key = bgpPeerKey(p);
    setBgpPingTarget(key);
    setBgpPingLoading(true);
    setBgpPingOutput(null);
    setBgpPingError("");

    // "logical-system all" মোডে পিয়ারের নিজস্ব LR ট্যাগ ব্যবহার করা হয়, নাহলে
    // প্যানেলে বর্তমানে সিলেক্ট করা lrName-ই ব্যবহার হয়। "default" LR হলে
    // কোনো suffix যুক্ত হবে না (নিচের normalizeLrForCommand দেখুন)।
    const effectiveLr = normalizeLrForCommand(
      bgpOutput && bgpOutput.allLogicalSystems ? p.logicalSystem : lrName
    );

    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routerId: router.id,
          action: "ping",
          target: p.peer,
          count: bgpPingRapid ? Math.max(bgpPingCount, 100) : bgpPingCount,
          rapid: bgpPingRapid,
          lrName: effectiveLr,
          mode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "ping চালাতে সমস্যা হয়েছে।");
      setBgpPingOutput(data.result);
    } catch (err) {
      setBgpPingError(err.message);
    } finally {
      setBgpPingLoading(false);
    }
  }

  // P2P ping state
  const [p2pLoading, setP2pLoading] = useState(false);
  const [p2pOutput, setP2pOutput] = useState(null);
  const [p2pError, setP2pError] = useState("");
  const [p2pRapid, setP2pRapid] = useState(true); // default rapid=true — দ্রুত শেষ হয়
  const [p2pCount, setP2pCount] = useState(10);

  // ---- P2P Ping ----
  async function runP2pPing(otherEnd) {
    setP2pLoading(true);
    setP2pOutput(null);
    setP2pError("");
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routerId: router.id,
          action: "ping",
          target: otherEnd,
          count: p2pRapid ? Math.max(p2pCount, 10) : p2pCount,
          rapid: p2pRapid,
          lrName,
          mode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "P2P ping ব্যর্থ হয়েছে।");
      setP2pOutput(data.result);
    } catch (err) {
      setP2pError(err.message);
    } finally {
      setP2pLoading(false);
    }
  }

  // সাধারণ loading label — breadcrumb-এর জন্য
  const loading = pingLoading || listLoading || statsLoading || bgpLoading;
  const actionLabel = tab === "ping"
    ? effectiveCmd
    : tab === "bgp"
      ? bgpAllLs
        ? "show bgp summary logical-system all"
        : `show bgp summary${lrName && lrName !== "__default__" ? ` logical-system ${lrName}` : ""}`
      : selectedIf
        ? `show interfaces ${selectedIf}`
        : "show interfaces descriptions";

  // ---- Ping চালানো (এডিটেবল কমান্ড বক্সে যা আছে, হুবহু সেটাই পাঠানো হয়) ----
  async function runPing() {
    setPingLoading(true);
    setPingError("");
    setPingOutput(null);
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routerId: router.id,
          action: "ping",
          target,
          count: rapid ? Math.max(count, 100) : count,
          rapid,
          lrName,
          mode,
          rawCommand: effectiveCmd, // এডিটেবল বক্সে যা আছে, হুবহু সেটাই — ম্যানুয়ালি বদলালেও কাজ করবে
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "ping চালাতে সমস্যা হয়েছে।");
      setPingOutput(data.result);
    } catch (err) {
      setPingError(err.message);
    } finally {
      setPingLoading(false);
    }
  }

  // ---- Interface লিস্ট আনা (ধাপ ১) ----
  async function fetchInterfaceList() {
    setListLoading(true);
    setListError("");
    setIfList(null);
    setSelectedIf(null);
    setStatsOutput(null);
    setStatsError("");
    setBwMap(null);
    setBwError("");
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routerId: router.id,
          action: "interface-list",
          filter: filter.trim() || null,
          lrName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "ইন্টারফেস লিস্ট আনতে সমস্যা হয়েছে।");
      setIfList(data.result);
    } catch (err) {
      setListError(err.message);
    } finally {
      setListLoading(false);
    }
  }

  // ---- নির্দিষ্ট ইন্টারফেসের stats আনা (ধাপ ২) ----
  async function fetchIfStats(ifName) {
    setSelectedIf(ifName);
    setStatsLoading(true);
    setStatsError("");
    setStatsOutput(null);
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routerId: router.id,
          action: "interface-stats",
          ifName,
          lrName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "ইন্টারফেস ডেটা আনতে সমস্যা হয়েছে।");
      setStatsOutput(data.result);
    } catch (err) {
      setStatsError(err.message);
    } finally {
      setStatsLoading(false);
    }
  }

  // ---- সব ইন্টারফেসের Rx/Tx Mbps একসাথে আনা ----
  async function fetchAllBandwidth() {
    if (!ifList || ifList.interfaces.length === 0) return;
    setBwLoading(true);
    setBwError("");
    setBwMap(null);
    try {
      const ifNames = ifList.interfaces.map((i) => i.name);
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routerId: router.id,
          action: "interface-list-bw",
          ifNames,
          lrName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Bandwidth ডেটা আনতে সমস্যা হয়েছে।");
      setBwMap(data.result);
    } catch (err) {
      setBwError(err.message);
    } finally {
      setBwLoading(false);
    }
  }

  function switchTab(t) {
    setTab(t);
    setPingOutput(null); setPingError(""); setCmdOverride(null);
    setIfList(null); setListError("");
    setSelectedIf(null); setManualIfName(""); setStatsOutput(null); setStatsError("");
    setBgpOutput(null); setBgpError("");
    setBgpPingTarget(null); setBgpPingOutput(null); setBgpPingError("");
    setBwMap(null); setBwError("");
  }

  return (
    <div className="panel">
      <PromptBreadcrumb
        routerName={router.name}
        lrName={lrName}
        action={loading ? `${actionLabel} …` : null}
        mode={mode}
        onToggleMode={toggleMode}
      />

      {mode === "configuration" && (
        <p className="info-note config-note">
          ⚠️ Configuration Mode (#) — কমান্ড আগে <code>configure</code> এ ঢুকে তারপর চলবে, শেষে স্বয়ংক্রিয়ভাবে{" "}
          <code>exit configuration-mode</code> দিয়ে operational মোডে ফিরে আসবে। অপারেশনাল কমান্ডের (ping/show)
          আগে <code>run</code> অটো-যুক্ত হয় — যেমন: <code>run ping ... logical-system {lrName && lrName !== "__default__" ? lrName : "NIX_RT"} count 100 rapid</code>
        </p>
      )}

      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tab ${tab === t.id ? "active" : ""}`}
            onClick={() => switchTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ═══════════════ PING TAB ═══════════════ */}
      {tab === "ping" && (
        <>
          <div className="controls">
            <label>
              টার্গেট হোস্ট
              <input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="8.8.8.8" />
            </label>

            <label className="count-field">
              কাউন্ট
              <input
                type="number"
                min={1}
                max={rapid ? 1000 : 20}
                value={rapid ? Math.max(count, 100) : count}
                onChange={(e) => setCount(Number(e.target.value))}
              />
            </label>

            <label className="rapid-label">
              <span>Rapid মোড</span>
              <button
                className={`rapid-toggle ${rapid ? "on" : "off"}`}
                onClick={() => {
                  const next = !rapid;
                  setRapid(next);
                  if (next && count < 100) setCount(100);
                }}
                type="button"
                title="Rapid মোডে Junos প্রতি প্যাকেটের মাঝে ১ সেকেন্ড অপেক্ষা করে না"
              >
                {rapid ? "চালু" : "বন্ধ"}
              </button>
            </label>

            <button className="btn-run" onClick={runPing} disabled={pingLoading}>
              {pingLoading ? "চালানো হচ্ছে…" : "চালান"}
            </button>
          </div>

          {/* এডিটেবল কমান্ড প্রিভিউ — breadcrumb-এর লাইভ কমান্ড স্ট্রিং, ইচ্ছেমতো বদলানো যাবে */}
          <div className="cmd-preview">
            <label className="cmd-preview-label">
              <span>
                CLI কমান্ড {mode === "configuration" ? "(# — configuration)" : "(> — operational)"}
                {cmdOverride !== null && <span className="cmd-edited-badge">এডিট করা</span>}
              </span>
              <div className="cmd-input-row">
                <span className="cmd-prompt-prefix">NOC@{router.name}{mode === "configuration" ? "#" : ">"}</span>
                <input
                  className="cmd-input mono"
                  value={effectiveCmd}
                  onChange={(e) => handleCmdEdit(e.target.value)}
                  spellCheck={false}
                />
                {cmdOverride !== null && (
                  <button type="button" className="cmd-reset-btn" onClick={resetCmdToAuto} title="ফর্ম থেকে অটো-জেনারেট করা কমান্ডে ফিরে যান">
                    ↺ রিসেট
                  </button>
                )}
              </div>
            </label>
          </div>

          {rapid && (
            <p className="info-note">
              ⚡ Rapid মোড — Junos প্রতি প্যাকেটের মাঝে ১ সেকেন্ড অপেক্ষা করে না, সাথে সাথেই পাঠায়।
              count স্বয়ংক্রিয়ভাবে ন্যূনতম ১০০ সেট হয়েছে।
            </p>
          )}

          {router.protocol === "snmp" && (
            <p className="notice">SNMP প্রোটোকলে ping সম্ভব নয় — SSH বা Telnet ব্যবহার করুন।</p>
          )}

          {pingError && <p className="notice error">{pingError}</p>}

          {pingOutput && (
            <div className="output-area">
              <pre className="terminal">{pingOutput || "(খালি আউটপুট)"}</pre>
            </div>
          )}
        </>
      )}

      {/* ═══════════════ INTERFACE TAB ═══════════════ */}
      {tab === "interfaces" && (
        <>
          {/* ধাপ ১ — ফিল্টার + লিস্ট বাটন */}
          <div className="controls">
            <label>
              নাম ফিল্টার (যেমন: IPCL)
              <input
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setIfList(null);
                  setSelectedIf(null);
                  setStatsOutput(null);
                }}
                placeholder="ফাঁকা রাখলে সব ইন্টারফেস দেখাবে"
              />
            </label>
            <button className="btn-run" onClick={fetchInterfaceList} disabled={listLoading}>
              {listLoading ? "লোড হচ্ছে…" : "ইন্টারফেস লিস্ট দেখুন"}
            </button>
          </div>

          {router.protocol !== "snmp" && (
            <div className="manual-if-row">
              <label className="manual-if-label">
                বা ম্যানুয়ালি ইন্টারফেসের নাম টাইপ করুন
                <div className="manual-if-input-group">
                  <input
                    className="mono"
                    value={manualIfName}
                    onChange={(e) => setManualIfName(e.target.value)}
                    placeholder="যেমন: ae1, xe-0/0/0, ae1.2657"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && manualIfName.trim()) {
                        setP2pOutput(null); setP2pError("");
                        fetchIfStats(manualIfName.trim());
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn-run btn-secondary"
                    disabled={!manualIfName.trim() || statsLoading}
                    onClick={() => {
                      setP2pOutput(null); setP2pError("");
                      fetchIfStats(manualIfName.trim());
                    }}
                  >
                    {statsLoading && selectedIf === manualIfName.trim() ? "লোড হচ্ছে…" : "চেক করুন"}
                  </button>
                </div>
              </label>
            </div>
          )}

          {listError && <p className="notice error">{listError}</p>}

          {/* CLI লিস্ট */}
          {ifList?.mode === "cli-list" && (
            <div className="if-list-section">
              {ifList.interfaces.length === 0 ? (
                <p className="notice">
                  "{filter}" দিয়ে কোনো ইন্টারফেস ম্যাচ করেনি। ফিল্টার পরীক্ষা করুন বা ফাঁকা রেখে আবার চালান।
                </p>
              ) : (
                <>
                  <p className="list-meta">
                    {filter ? `"${filter}" ফিল্টারে` : "মোট"} {ifList.interfaces.length}টি ইন্টারফেস —
                    একটিতে ক্লিক করুন traffic/bandwidth দেখতে:
                  </p>
                  <div className="bw-fetch-bar">
                    <button
                      type="button"
                      className="btn-run btn-bw"
                      onClick={fetchAllBandwidth}
                      disabled={bwLoading}
                    >
                      {bwLoading ? "Bandwidth লোড হচ্ছে…" : bwMap ? "↻ Bandwidth রিফ্রেশ করুন" : "⚡ সব Interface-এর Rx/Tx Mbps দেখুন"}
                    </button>
                    {bwMap && !bwLoading && (
                      <span className="bw-last-updated">সর্বশেষ আপডেট: {new Date().toLocaleTimeString("bn-BD")}</span>
                    )}
                  </div>
                  {bwError && <p className="notice error">{bwError}</p>}
                  <div className="if-list">
                    {ifList.interfaces.map((ifc) => {
                      const bw = bwMap ? bwMap[ifc.name] : null;
                      return (
                        <button
                          key={ifc.name}
                          className={`if-row ${selectedIf === ifc.name ? "selected" : ""}`}
                          onClick={() => { fetchIfStats(ifc.name); setP2pOutput(null); setP2pError(""); }}
                          disabled={statsLoading && selectedIf === ifc.name}
                        >
                          <span className="if-name">{ifc.name}</span>
                          <span className={`if-link ${ifc.link === "up" ? "up" : ifc.link === "down" ? "down" : ""}`}>
                            {ifc.link || ifc.admin || ""}
                          </span>
                          {ifc.description && (
                            <span className="if-desc">{ifc.description}</span>
                          )}
                          {ifc.ip?.myIp && (
                            <span className="if-ip">
                              {ifc.ip.myIp}/{ifc.ip.prefix}
                              {ifc.ip.otherEnd && (
                                <span className="if-p2p-ip"> ⇄ {ifc.ip.otherEnd}</span>
                              )}
                            </span>
                          )}
                          {bw && (
                            <span className="if-bw-badges">
                              <span className="bw-badge rx" title="Receive (Input)">
                                ↓ {bw.rxMbps !== null ? `${bw.rxMbps} Mbps` : "—"}
                              </span>
                              <span className="bw-badge tx" title="Transmit (Output)">
                                ↑ {bw.txMbps !== null ? `${bw.txMbps} Mbps` : "—"}
                              </span>
                            </span>
                          )}
                          {bwLoading && !bwMap && (
                            <span className="if-loading">⏳</span>
                          )}
                          {selectedIf === ifc.name && statsLoading && (
                            <span className="if-loading">লোড হচ্ছে…</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* SNMP লিস্ট */}
          {ifList?.mode === "snmp" && (
            <table className="snmp-table">
              <thead>
                <tr>
                  <th>ইন্টারফেস</th>
                  <th>স্ট্যাটাস</th>
                  <th>ইনপুট বাইট</th>
                  <th>আউটপুট বাইট</th>
                </tr>
              </thead>
              <tbody>
                {ifList.interfaces.map((ifc) => (
                  <tr key={ifc.index}>
                    <td>{ifc.name}</td>
                    <td className={ifc.status === "up" ? "ok" : "down"}>{ifc.status.toUpperCase()}</td>
                    <td>{ifc.inOctets.toLocaleString()}</td>
                    <td>{ifc.outOctets.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* ধাপ ২ — নির্বাচিত ইন্টারফেসের stats */}
          {statsError && <p className="notice error">{statsError}</p>}

          {statsOutput && (
            <div className="stats-section">
              <div className="stats-header">
                <span className="stats-title">
                  📡 {statsOutput.ifName}
                </span>
                <button
                  className="back-btn"
                  onClick={() => {
                    setSelectedIf(null);
                    setStatsOutput(null);
                    setStatsError("");
                  }}
                >
                  ← লিস্টে ফিরুন
                </button>
              </div>
              {/* P2P Info Card */}
              {statsOutput.ip ? (
                <div className="p2p-card">
                  <div className="p2p-row">
                    <span className="p2p-label">আমার IP</span>
                    <span className="p2p-val mono">{statsOutput.ip.myIp}/{statsOutput.ip.prefix}</span>
                  </div>
                  {statsOutput.ip.otherEnd && (
                    <div className="p2p-row">
                      <span className="p2p-label">Other End (P2P)</span>
                      <span className="p2p-val mono">{statsOutput.ip.otherEnd}</span>
                      <span className="p2p-controls">
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={p2pCount}
                          onChange={(e) => setP2pCount(Number(e.target.value))}
                          className="p2p-count-input"
                          title="কতটা packet"
                        />
                        <button
                          className={`p2p-rapid-btn ${p2pRapid ? "on" : "off"}`}
                          onClick={() => setP2pRapid((v) => !v)}
                          title="Rapid মোড — দ্রুত ping"
                          type="button"
                        >
                          {p2pRapid ? "⚡ Rapid" : "Rapid"}
                        </button>
                        <button
                          className="btn-p2p"
                          onClick={() => runP2pPing(statsOutput.ip.otherEnd)}
                          disabled={p2pLoading}
                        >
                          {p2pLoading ? "ping…" : "⇄ Ping"}
                        </button>
                      </span>
                    </div>
                  )}
                  {p2pError && <p className="notice error" style={{margin:"6px 0 0"}}>{p2pError}</p>}
                  {p2pOutput && (
                    <pre className="terminal p2p-out">{p2pOutput}</pre>
                  )}
                </div>
              ) : (
                <p className="p2p-no-ip">এই interface-এ কোনো inet IP পাওয়া যায়নি।</p>
              )}

              <h4>Interface Status (terse)</h4>
              <pre className="terminal">{statsOutput.terse || "(খালি)"}</pre>
              <h4>
                {statsOutput.isLogical
                  ? "Bandwidth / Traffic (Statistics — packets, bytes, bps)"
                  : "Bandwidth / Traffic Rate (input/output rate, bps)"}
              </h4>
              {statsOutput.stats
                ? <pre className="terminal">{formatStatsWithMbps(statsOutput.stats)}</pre>
                : <p className="notice">
                    ট্র্যাফিক ডেটা পাওয়া যায়নি।
                    {statsOutput.isLogical
                      ? " (Logical interface-এ extensive | match-এর ফলাফল খালি হতে পারে — রাউটারে সরাসরি চেক করুন।)"
                      : " (Physical interface-এ Input rate/Output rate লাইন পাওয়া যায়নি।)"}
                  </p>
              }
            </div>
          )}
        </>
      )}

      {/* ═══════════════ BGP SUMMARY TAB ═══════════════ */}
      {tab === "bgp" && (
        <div className="bgp-tab">
          <div className="controls">
            <button className="btn-run" onClick={fetchBgpSummary} disabled={bgpLoading}>
              {bgpLoading
                ? "আনা হচ্ছে…"
                : bgpAllLs
                  ? "সব Logical System-এর BGP Summary দেখুন"
                  : "BGP Summary দেখুন"}
            </button>

            {router.hasTelegramBotToken && (
              <button
                className="btn-run btn-notify"
                onClick={notifyBgpTelegram}
                disabled={bgpLoading}
                title="BGP চেক করে down পিয়ারদের Telegram-এ পাঠান"
              >
                🔔 Telegram Notify
              </button>
            )}

            <label className="bgp-all-ls-toggle">
              <input
                type="checkbox"
                checked={bgpAllLs}
                onChange={(e) => setBgpAllLs(e.target.checked)}
              />
              <span>সব Logical System (<code>logical-system all</code>)</span>
            </label>

            {bgpOutput && (
              <button
                type="button"
                className="btn-run btn-secondary"
                onClick={() => setBgpShowRaw((v) => !v)}
              >
                {bgpShowRaw ? "টেবিল ভিউ" : "Raw আউটপুট"}
              </button>
            )}
          </div>

          {bgpNotifyStatus && <p className="notify-status">{bgpNotifyStatus}</p>}

          {bgpAllLs && (
            <p className="info-note">
              ℹ️ <code>show bgp summary logical-system all</code> চলবে — এটা বর্তমানে সিলেক্ট করা
              Logical Router ({lrName && lrName !== "__default__" ? lrName : "default"}) উপেক্ষা করে
              ডিভাইসের <strong>সব</strong> logical-system-এর BGP পিয়ার একসাথে আনবে।
            </p>
          )}

          {router.protocol === "snmp" && (
            <p className="notice">SNMP প্রোটোকলে BGP summary দেখা সম্ভব নয় — SSH বা Telnet ব্যবহার করুন।</p>
          )}

          {bgpError && <p className="notice error">{bgpError}</p>}

          {bgpOutput && (
            <div className="bgp-result">
              <div className="bgp-stat-row">
                <span className="bgp-stat">
                  <strong>Groups:</strong> {(bgpOutput.allLogicalSystems ? bgpOutput.groupsTotal : bgpOutput.groups) ?? "—"}
                </span>
                <span className="bgp-stat">
                  <strong>Peers:</strong> {(bgpOutput.allLogicalSystems ? bgpOutput.peersGrandTotal : bgpOutput.peersTotal) ?? "—"}
                </span>
                <span className={`bgp-stat ${(bgpOutput.allLogicalSystems ? bgpOutput.downPeersGrandTotal : bgpOutput.downPeers) > 0 ? "down" : "up"}`}>
                  <strong>Down peers:</strong> {(bgpOutput.allLogicalSystems ? bgpOutput.downPeersGrandTotal : bgpOutput.downPeers) ?? "—"}
                </span>
                {bgpOutput.allLogicalSystems && bgpOutput.logicalSystems && (
                  <span className="bgp-stat">
                    <strong>Logical Systems:</strong> {bgpOutput.logicalSystems.length}
                  </span>
                )}
              </div>

              {bgpShowRaw ? (
                <pre className="terminal">{bgpOutput.raw || "(খালি)"}</pre>
              ) : bgpOutput.peers && bgpOutput.peers.length > 0 ? (
                <div className="bgp-table-wrap">
                  <table className="bgp-table">
                    <thead>
                      <tr>
                        {bgpOutput.allLogicalSystems && <th>Logical System</th>}
                        <th>Peer</th>
                        <th>AS</th>
                        <th>InPkt</th>
                        <th>OutPkt</th>
                        <th>OutQ</th>
                        <th>Flaps</th>
                        <th>Last Up/Dwn</th>
                        <th>State</th>
                        <th>Routing Tables (Active/Recv/Acc/Damp)</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bgpOutput.peers.map((p, i) => {
                        const isUp = /establ/i.test(p.state || "");
                        const key = bgpPeerKey(p);
                        const isThisPingOpen = bgpPingTarget === key;
                        return (
                          <Fragment key={p.logicalSystem + p.peer + i}>
                            <tr className={isUp ? "row-up" : "row-down"}>
                              {bgpOutput.allLogicalSystems && (
                                <td className="mono bgp-ls-cell">{p.logicalSystem}</td>
                              )}
                              <td className="mono">{p.peer}</td>
                              <td className="mono">{p.asn}</td>
                              <td className="mono">{p.inPkt}</td>
                              <td className="mono">{p.outPkt}</td>
                              <td className="mono">{p.outQ}</td>
                              <td className="mono">{p.flaps}</td>
                              <td className="mono">{p.lastUpDwn}</td>
                              <td>
                                <span className={`bgp-badge ${isUp ? "up" : "down"}`}>
                                  {isUp ? "Established" : p.state || "Down"}
                                </span>
                              </td>
                              <td className="mono">
                                {p.tables && p.tables.length > 0
                                  ? p.tables
                                      .map(
                                        (t) =>
                                          `${t.table}: ${t.active}/${t.received}/${t.accepted ?? "—"}/${t.damped}`
                                      )
                                      .join(" · ")
                                  : "—"}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="bgp-ping-btn"
                                  onClick={() => (isThisPingOpen ? setBgpPingTarget(null) : runBgpPeerPing(p))}
                                  disabled={bgpPingLoading && isThisPingOpen}
                                  title={`ping ${p.peer}${
                                    bgpOutput.allLogicalSystems && normalizeLrForCommand(p.logicalSystem)
                                      ? ` logical-system ${p.logicalSystem}`
                                      : ""
                                  }`}
                                >
                                  {bgpPingLoading && isThisPingOpen ? "ping…" : isThisPingOpen ? "✕ বন্ধ করুন" : "⇄ Ping"}
                                </button>
                              </td>
                            </tr>
                            {isThisPingOpen && (
                              <tr className="bgp-ping-row">
                                <td colSpan={bgpOutput.allLogicalSystems ? 11 : 10}>
                                  <div className="bgp-ping-inline">
                                    <div className="bgp-ping-controls">
                                      <span className="mono bgp-ping-cmd">
                                        ping {p.peer} count {bgpPingRapid ? Math.max(bgpPingCount, 100) : bgpPingCount}
                                        {bgpPingRapid ? " rapid" : ""}
                                        {bgpOutput.allLogicalSystems && normalizeLrForCommand(p.logicalSystem)
                                          ? ` logical-system ${p.logicalSystem}`
                                          : ""}
                                      </span>
                                      <label className="bgp-ping-rapid-toggle">
                                        <input
                                          type="checkbox"
                                          checked={bgpPingRapid}
                                          onChange={(e) => setBgpPingRapid(e.target.checked)}
                                        />
                                        Rapid
                                      </label>
                                      <input
                                        type="number"
                                        className="bgp-ping-count-input mono"
                                        value={bgpPingCount}
                                        min={1}
                                        max={1000}
                                        onChange={(e) => setBgpPingCount(Number(e.target.value) || 1)}
                                      />
                                      <button
                                        type="button"
                                        className="bgp-ping-rerun-btn"
                                        onClick={() => runBgpPeerPing(p)}
                                        disabled={bgpPingLoading}
                                      >
                                        {bgpPingLoading ? "চালানো হচ্ছে…" : "↻ আবার চালান"}
                                      </button>
                                    </div>
                                    {bgpPingError && <p className="notice error">{bgpPingError}</p>}
                                    {bgpPingOutput && <pre className="terminal">{bgpPingOutput}</pre>}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="notice">কোনো BGP পিয়ার পাওয়া যায়নি — raw আউটপুট দেখে নিশ্চিত করুন।</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════ DEVICE HEALTH TAB ═══════════════ */}
      {tab === "health" && (
        <div className="health-tab">
          <div className="controls">
            <button className="btn-run" onClick={fetchDeviceHealth} disabled={healthLoading}>
              {healthLoading ? "আনা হচ্ছে…" : "Device Health দেখুন"}
            </button>
            {router.protocol === "snmp" && (
              <p className="notice">SNMP প্রোটোকলে Device Health দেখা সম্ভব নয় — SSH বা Telnet ব্যবহার করুন।</p>
            )}
          </div>

          {healthError && <p className="notice error">{healthError}</p>}

          {healthData && (
            <div className="health-cards">
              <div className={`health-card ${healthData.cpuPercent !== null && healthData.cpuPercent > 80 ? "warn" : healthData.cpuPercent !== null && healthData.cpuPercent > 95 ? "danger" : ""}`}>
                <div className="health-label">CPU Usage</div>
                <div className="health-value">
                  {healthData.cpuPercent !== null ? (
                    <>
                      <span className="health-number">{healthData.cpuPercent}</span>
                      <span className="health-unit">%</span>
                    </>
                  ) : "—"}
                </div>
                {healthData.cpuPercent !== null && (
                  <div className="health-bar-wrap">
                    <div
                      className={`health-bar ${healthData.cpuPercent > 95 ? "bar-danger" : healthData.cpuPercent > 80 ? "bar-warn" : "bar-ok"}`}
                      style={{ width: `${Math.min(healthData.cpuPercent, 100)}%` }}
                    />
                  </div>
                )}
              </div>

              <div className={`health-card ${healthData.memoryPercent !== null && healthData.memoryPercent > 85 ? "warn" : ""}`}>
                <div className="health-label">Memory Usage</div>
                <div className="health-value">
                  {healthData.memoryPercent !== null ? (
                    <>
                      <span className="health-number">{healthData.memoryPercent}</span>
                      <span className="health-unit">%</span>
                    </>
                  ) : "—"}
                </div>
                {healthData.memoryUsedMB !== null && (
                  <div className="health-sub">
                    {healthData.memoryUsedMB} MB / {healthData.memoryTotalMB ?? "?"} MB
                  </div>
                )}
                {healthData.memoryPercent !== null && (
                  <div className="health-bar-wrap">
                    <div
                      className={`health-bar ${healthData.memoryPercent > 90 ? "bar-danger" : healthData.memoryPercent > 80 ? "bar-warn" : "bar-ok"}`}
                      style={{ width: `${Math.min(healthData.memoryPercent, 100)}%` }}
                    />
                  </div>
                )}
              </div>

              <div className="health-card">
                <div className="health-label">Uptime</div>
                <div className="health-value uptime-value">
                  {healthData.uptime ? formatUptime(healthData.uptime) : "—"}
                </div>
              </div>
            </div>
          )}

          {healthData && (healthData.cpuRaw || healthData.uptimeRaw) && (
            <details className="health-raw">
              <summary>Raw আউটপুট</summary>
              {healthData.cpuRaw && (
                <>
                  <p className="raw-label">show chassis routing-engine</p>
                  <pre className="raw-block">{healthData.cpuRaw}</pre>
                </>
              )}
              {healthData.uptimeRaw && (
                <>
                  <p className="raw-label">show system uptime</p>
                  <pre className="raw-block">{healthData.uptimeRaw}</pre>
                </>
              )}
            </details>
          )}
        </div>
      )}

      <style jsx>{`
        .panel {
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .tabs {
          display: flex;
          gap: 4px;
          border-bottom: 1px solid var(--hairline);
        }
        .tab {
          background: none;
          border: none;
          border-bottom: 2px solid transparent;
          color: var(--text-muted);
          padding: 10px 14px;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
        }
        .tab.active {
          color: var(--text-primary);
          border-bottom-color: var(--accent);
        }
        .controls {
          display: flex;
          align-items: flex-end;
          gap: 12px;
          flex-wrap: wrap;
        }
        .controls label {
          display: flex;
          flex-direction: column;
          gap: 6px;
          font-size: 12px;
          color: var(--text-muted);
        }
        .controls input {
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-primary);
          padding: 8px 10px;
          font-size: 13px;
          font-family: var(--font-mono);
          min-width: 200px;
        }
        .count-field input {
          width: 70px;
          min-width: 0;
        }
        /* Rapid toggle */
        .rapid-label {
          display: flex;
          flex-direction: column;
          gap: 6px;
          font-size: 12px;
          color: var(--text-muted);
        }
        .rapid-toggle {
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          padding: 8px 14px;
          font-size: 12px;
          font-weight: 600;
          font-family: var(--font-mono);
          cursor: pointer;
          transition: background 0.15s, color 0.15s;
        }
        .rapid-toggle.off {
          background: var(--bg);
          color: var(--text-faint);
        }
        .rapid-toggle.on {
          background: var(--accent-dim);
          color: var(--accent);
          border-color: var(--accent);
        }
        .btn-run {
          background: var(--accent);
          color: #0e1116;
          border: none;
          border-radius: var(--radius-sm);
          padding: 9px 18px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }
        .btn-run:disabled {
          opacity: 0.6;
          cursor: wait;
        }
        .btn-secondary {
          background: var(--bg);
          color: var(--text-primary);
          border: 1px solid var(--hairline);
        }

        /* এডিটেবল CLI কমান্ড প্রিভিউ বক্স */
        .cmd-preview {
          display: flex;
          flex-direction: column;
        }
        .cmd-preview-label {
          display: flex;
          flex-direction: column;
          gap: 6px;
          font-size: 12px;
          color: var(--text-muted);
        }
        .cmd-edited-badge {
          margin-left: 8px;
          font-size: 10px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--signal-warn, #f5a524);
          background: var(--signal-warn-dim, rgba(245,165,36,0.12));
          border-radius: 8px;
          padding: 1px 7px;
        }
        .cmd-input-row {
          display: flex;
          align-items: center;
          gap: 8px;
          background: #0a0d11;
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          padding: 8px 10px;
        }
        .cmd-prompt-prefix {
          color: var(--signal-up, #4ade80);
          font-family: var(--font-mono);
          font-size: 12.5px;
          white-space: nowrap;
        }
        .cmd-input {
          flex: 1;
          background: transparent;
          border: none;
          outline: none;
          color: #c8e6d4;
          font-size: 12.5px;
          padding: 0;
          min-width: 0;
        }
        .cmd-reset-btn {
          background: none;
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-faint);
          font-size: 11px;
          padding: 3px 9px;
          cursor: pointer;
          white-space: nowrap;
        }
        .cmd-reset-btn:hover {
          color: var(--text-primary);
        }

        /* Configuration mode সতর্কতা নোট */
        .config-note {
          color: var(--signal-warn, #f5a524) !important;
          background: var(--signal-warn-dim, rgba(245,165,36,0.1)) !important;
        }
        .config-note code {
          background: rgba(255,255,255,0.08);
          padding: 1px 5px;
          border-radius: 3px;
        }

        /* ম্যানুয়াল ইন্টারফেস নাম ইনপুট */
        .manual-if-row {
          display: flex;
        }
        .manual-if-label {
          display: flex;
          flex-direction: column;
          gap: 6px;
          font-size: 12px;
          color: var(--text-muted);
          width: 100%;
        }
        .manual-if-input-group {
          display: flex;
          gap: 8px;
        }
        .manual-if-input-group input {
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-primary);
          padding: 8px 10px;
          font-size: 13px;
          font-family: var(--font-mono);
          flex: 1;
          min-width: 0;
        }
        .info-note {
          font-size: 12px;
          color: var(--accent);
          background: var(--accent-dim);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          padding: 8px 12px;
          margin: 0;
          font-family: var(--font-mono);
        }
        .notice {
          font-size: 12.5px;
          color: var(--signal-warn);
          background: var(--signal-warn-dim);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          padding: 10px 12px;
          margin: 0;
        }
        .notice.error {
          color: var(--signal-down);
          background: var(--signal-down-dim);
        }

        /* Interface list */
        .if-list-section {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .list-meta {
          font-size: 12px;
          color: var(--text-faint);
          font-family: var(--font-mono);
          margin: 0;
        }
        .if-list {
          display: flex;
          flex-direction: column;
          gap: 2px;
          border: 1px solid var(--hairline);
          border-radius: var(--radius-md);
          overflow: hidden;
        }
        .if-row {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 9px 14px;
          background: var(--bg);
          border: none;
          border-bottom: 1px solid var(--hairline);
          cursor: pointer;
          text-align: left;
          transition: background 0.1s;
        }
        .if-row:last-child {
          border-bottom: none;
        }
        .if-row:hover {
          background: var(--panel);
        }
        .if-row.selected {
          background: var(--accent-dim);
          border-left: 3px solid var(--accent);
        }
        .if-name {
          font-family: var(--font-mono);
          font-size: 13px;
          font-weight: 600;
          color: var(--text-primary);
          min-width: 160px;
        }
        .if-link {
          font-family: var(--font-mono);
          font-size: 11px;
          padding: 2px 7px;
          border-radius: 10px;
          background: var(--hairline);
          color: var(--text-muted);
        }
        .if-link.up {
          background: var(--signal-up-dim, #0d2e1a);
          color: var(--signal-up, #4ade80);
        }
        .if-link.down {
          background: var(--signal-down-dim);
          color: var(--signal-down);
        }
        .if-desc {
          font-size: 12px;
          color: var(--text-faint);
          font-family: var(--font-mono);
          flex: 1;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .if-loading {
          font-size: 11px;
          color: var(--accent);
          font-family: var(--font-mono);
          margin-left: auto;
        }
        /* Bandwidth fetch bar */
        .bw-fetch-bar {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
        }
        .btn-bw {
          font-size: 12px;
          padding: 7px 14px;
          background: var(--accent-dim);
          color: var(--accent);
          border: 1px solid var(--accent);
        }
        .btn-bw:hover {
          background: var(--accent);
          color: #0e1116;
        }
        .bw-last-updated {
          font-size: 11px;
          color: var(--text-faint);
          font-family: var(--font-mono);
        }
        /* Rx/Tx badges in interface rows */
        .if-bw-badges {
          display: flex;
          gap: 5px;
          margin-left: auto;
          flex-shrink: 0;
        }
        .bw-badge {
          font-family: var(--font-mono);
          font-size: 11px;
          font-weight: 600;
          padding: 2px 8px;
          border-radius: 10px;
          white-space: nowrap;
        }
        .bw-badge.rx {
          color: #38bdf8;
          background: rgba(56, 189, 248, 0.12);
          border: 1px solid rgba(56, 189, 248, 0.25);
        }
        .bw-badge.tx {
          color: #fb923c;
          background: rgba(251, 146, 60, 0.12);
          border: 1px solid rgba(251, 146, 60, 0.25);
        }
        .if-ip {
          font-family: var(--font-mono);
          font-size: 11px;
          color: var(--text-faint);
          margin-left: auto;
          white-space: nowrap;
        }
        .if-p2p-ip {
          color: var(--accent);
        }

        /* P2P Card */
        .p2p-card {
          background: var(--panel);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-md);
          padding: 12px 16px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .p2p-row {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
        }
        .p2p-label {
          font-size: 11px;
          color: var(--text-faint);
          text-transform: uppercase;
          letter-spacing: 0.05em;
          min-width: 110px;
        }
        .p2p-val {
          font-size: 13px;
          color: var(--text-primary);
        }
        .mono {
          font-family: var(--font-mono);
        }
        .btn-p2p {
          background: var(--accent-dim);
          color: var(--accent);
          border: 1px solid var(--accent);
          border-radius: var(--radius-sm);
          padding: 4px 14px;
          font-size: 12px;
          font-weight: 600;
          font-family: var(--font-mono);
          cursor: pointer;
          margin-left: auto;
        }
        .btn-p2p:disabled {
          opacity: 0.6;
          cursor: wait;
        }
        .p2p-out {
          margin-top: 4px;
          font-size: 12px;
        }
        .p2p-controls {
          display: flex;
          align-items: center;
          gap: 6px;
          margin-left: auto;
        }
        .p2p-count-input {
          width: 52px;
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-primary);
          font-family: var(--font-mono);
          font-size: 12px;
          padding: 3px 6px;
          text-align: center;
        }
        .p2p-rapid-btn {
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          font-size: 11px;
          font-weight: 600;
          padding: 3px 8px;
          cursor: pointer;
          font-family: var(--font-mono);
        }
        .p2p-rapid-btn.on {
          background: var(--accent-dim);
          color: var(--accent);
          border-color: var(--accent);
        }
        .p2p-rapid-btn.off {
          background: var(--bg);
          color: var(--text-faint);
        }
        .p2p-no-ip {
          font-size: 12px;
          color: var(--text-faint);
          font-family: var(--font-mono);
          margin: 0;
        }

        /* Stats section */
        .stats-section {
          display: flex;
          flex-direction: column;
          gap: 8px;
          border-top: 1px solid var(--hairline);
          padding-top: 16px;
        }
        .stats-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .stats-title {
          font-size: 14px;
          font-weight: 600;
          font-family: var(--font-mono);
          color: var(--text-primary);
        }
        .back-btn {
          background: none;
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-muted);
          font-size: 12px;
          padding: 5px 12px;
          cursor: pointer;
        }
        .back-btn:hover {
          color: var(--text-primary);
        }
        .output-area h4,
        .stats-section h4 {
          font-size: 12px;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--text-faint);
          margin: 12px 0 6px 0;
        }
        .terminal {
          background: #0a0d11;
          border: 1px solid var(--hairline);
          border-radius: var(--radius-md);
          padding: 14px 16px;
          font-family: var(--font-mono);
          font-size: 12.5px;
          line-height: 1.6;
          color: #c8e6d4;
          overflow-x: auto;
          white-space: pre-wrap;
          word-break: break-word;
        }
        .snmp-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13px;
          font-family: var(--font-mono);
        }
        .snmp-table th,
        .snmp-table td {
          text-align: left;
          padding: 8px 10px;
          border-bottom: 1px solid var(--hairline-soft);
        }
        .snmp-table th {
          color: var(--text-faint);
          font-weight: 500;
          font-size: 11px;
          text-transform: uppercase;
        }
        .snmp-table td.ok {
          color: var(--signal-up);
        }
        .snmp-table td.down {
          color: var(--signal-down);
        }

        /* ---- BGP Summary ---- */
        .bgp-tab {
          display: flex;
          flex-direction: column;
          gap: 14px;
        }
        .btn-notify {
          background: var(--accent-dim) !important;
          color: var(--accent) !important;
          border-color: var(--accent) !important;
        }
        .notify-status {
          font-size: 12px;
          color: var(--text-muted);
          margin: 0;
          padding: 6px 10px;
          background: var(--panel-raised);
          border-radius: var(--radius-sm);
          border-left: 3px solid var(--accent);
        }
        /* ── Health Tab ── */
        .health-tab {
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .health-cards {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
          gap: 12px;
        }
        .health-card {
          background: var(--panel-raised);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-md);
          padding: 14px 16px;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .health-card.warn { border-color: var(--signal-warn); }
        .health-card.danger { border-color: var(--signal-down); }
        .health-label {
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: 0.07em;
          color: var(--text-faint);
          font-weight: 700;
        }
        .health-value {
          font-family: var(--font-mono);
          font-size: 26px;
          font-weight: 700;
          color: var(--text-primary);
          line-height: 1.1;
        }
        .health-value.uptime-value {
          font-size: 14px;
          line-height: 1.5;
          word-break: break-word;
        }
        .health-unit {
          font-size: 14px;
          color: var(--text-muted);
          margin-left: 2px;
        }
        .health-sub {
          font-family: var(--font-mono);
          font-size: 11px;
          color: var(--text-faint);
        }
        .health-bar-wrap {
          height: 5px;
          background: var(--hairline);
          border-radius: 3px;
          overflow: hidden;
          margin-top: 4px;
        }
        .health-bar {
          height: 100%;
          border-radius: 3px;
          transition: width 0.4s ease;
        }
        .bar-ok { background: var(--signal-up, #19c37d); }
        .bar-warn { background: var(--signal-warn, #f5a623); }
        .bar-danger { background: var(--signal-down, #e53e3e); }
        .health-raw {
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          padding: 8px 12px;
        }
        .health-raw summary {
          cursor: pointer;
          font-size: 12px;
          color: var(--text-faint);
          font-weight: 600;
        }
        .raw-label {
          font-size: 11px;
          color: var(--text-faint);
          font-family: var(--font-mono);
          margin: 10px 0 4px;
        }
        .raw-block {
          font-family: var(--font-mono);
          font-size: 11.5px;
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          padding: 10px 12px;
          overflow-x: auto;
          white-space: pre;
          color: var(--text-muted);
          margin: 0;
        }
        .bgp-result {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .bgp-stat-row {
          display: flex;
          gap: 18px;
          flex-wrap: wrap;
          font-size: 13px;
          color: var(--text-muted);
        }
        .bgp-stat strong {
          color: var(--text-primary);
          font-weight: 600;
          margin-right: 4px;
        }
        .bgp-stat.down {
          color: var(--signal-down, #f87171);
        }
        .bgp-stat.up {
          color: var(--signal-up, #4ade80);
        }
        .bgp-table-wrap {
          overflow-x: auto;
          border: 1px solid var(--hairline);
          border-radius: var(--radius-md);
        }
        .bgp-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 12.5px;
          white-space: nowrap;
        }
        .bgp-table th,
        .bgp-table td {
          text-align: left;
          padding: 8px 12px;
          border-bottom: 1px solid var(--hairline-soft);
        }
        .bgp-table th {
          color: var(--text-faint);
          font-weight: 500;
          font-size: 11px;
          text-transform: uppercase;
          background: var(--panel-raised);
        }
        .bgp-table tr.row-down {
          background: rgba(248, 113, 113, 0.06);
        }
        .bgp-badge {
          display: inline-block;
          padding: 2px 9px;
          border-radius: 10px;
          font-size: 11px;
          font-weight: 600;
        }
        .bgp-badge.up {
          color: var(--signal-up, #4ade80);
          background: rgba(74, 222, 128, 0.12);
        }
        .bgp-badge.down {
          color: var(--signal-down, #f87171);
          background: rgba(248, 113, 113, 0.12);
        }
        .bgp-all-ls-toggle {
          display: flex !important;
          flex-direction: row !important;
          align-items: center;
          gap: 6px;
          font-size: 12.5px;
          color: var(--text-muted);
          cursor: pointer;
          white-space: nowrap;
          width: auto;
        }
        .bgp-all-ls-toggle input {
          cursor: pointer;
          accent-color: var(--accent);
          flex-shrink: 0;
          margin: 0;
        }
        .bgp-all-ls-toggle span {
          white-space: nowrap;
          display: inline;
        }
        .bgp-all-ls-toggle code {
          background: rgba(255, 255, 255, 0.06);
          padding: 1px 5px;
          border-radius: 3px;
          font-size: 11px;
          white-space: nowrap;
        }
        .bgp-ls-cell {
          color: var(--accent);
          font-weight: 600;
        }

        /* ---- BGP পিয়ার ping বাটন ও ইনলাইন রেজাল্ট ---- */
        .bgp-ping-btn {
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--accent);
          font-size: 11.5px;
          font-weight: 600;
          padding: 4px 10px;
          cursor: pointer;
          white-space: nowrap;
        }
        .bgp-ping-btn:hover {
          border-color: var(--accent);
        }
        .bgp-ping-btn:disabled {
          opacity: 0.6;
          cursor: wait;
        }
        tr.bgp-ping-row td {
          background: var(--panel-raised);
          padding: 12px 14px;
        }
        .bgp-ping-inline {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .bgp-ping-controls {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        .bgp-ping-cmd {
          color: var(--signal-up, #4ade80);
          font-size: 12px;
          background: #0a0d11;
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          padding: 6px 10px;
          flex: 1;
          min-width: 240px;
        }
        .bgp-ping-rapid-toggle {
          display: flex;
          align-items: center;
          gap: 5px;
          font-size: 12px;
          color: var(--text-muted);
          cursor: pointer;
          white-space: nowrap;
        }
        .bgp-ping-rapid-toggle input {
          cursor: pointer;
          accent-color: var(--accent);
        }
        .bgp-ping-count-input {
          width: 70px;
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-primary);
          padding: 6px 8px;
          font-size: 12.5px;
        }
        .bgp-ping-rerun-btn {
          background: var(--accent);
          color: var(--bg);
          border: none;
          border-radius: var(--radius-sm);
          padding: 6px 14px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          white-space: nowrap;
        }
        .bgp-ping-rerun-btn:disabled {
          opacity: 0.6;
          cursor: wait;
        }
      `}</style>
    </div>
  );
}
