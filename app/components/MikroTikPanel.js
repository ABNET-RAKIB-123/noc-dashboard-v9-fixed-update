// app/components/MikroTikPanel.js
//
// MikroTik রাউটারের জন্য মনিটরিং প্যানেল। তিনটা ট্যাব — Junos এর CheckPanel.js
// এর সাথে মিল রেখে গঠন করা হয়েছে যাতে দুই ধরনের রাউটারেই একই রকম UX পাওয়া যায়:
//   1) Targets & Check  — ping target ম্যানেজমেন্ট + এক-ক্লিকে চেক + continuous + Telegram
//   2) Interface Bandwidth — যেকোনো একটা ইন্টারফেস/VLAN/P2P লিংকের তখনকার Rx/Tx (Mbps) দেখা
//   3) BGP Summary — RouterOS এর BGP পিয়ার/সেশন টেবিল (v6 "/routing/bgp/peer" বা v7 "/routing/bgp/session" — দুটোই সাপোর্টেড)
"use client";

import { useState, useEffect, useRef } from "react";
import PromptBreadcrumb from "./PromptBreadcrumb";

const TABS = [
  { id: "targets", label: "Targets ও Check" },
  { id: "interface", label: "Interface Bandwidth" },
  { id: "bgp", label: "BGP Summary" },
  { id: "health", label: "Device Health" },
];

// RouterOS uptime format: "10w3d4h47m10s" → "10 সপ্তাহ 3 দিন 4 ঘণ্টা 47 মিনিট"
function formatUptime(raw) {
  if (!raw) return "—";
  // Junos style — "226 days, 17 hours, 40 minutes, 8 seconds"
  if (raw.includes("day")) return raw;
  // RouterOS style — "10w3d4h47m10s"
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

export default function MikroTikPanel({ router, onRouterUpdated }) {
  const [tab, setTab] = useState("targets");

  // ─── Targets & Check state ───
  const [targets, setTargets] = useState(router.targets || []);
  const [newTarget, setNewTarget] = useState({ host: "", ms: "", vlan: "", srcAddress: "", label: "" });
  const [editingIdx, setEditingIdx] = useState(null);

  const [results, setResults] = useState(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");

  const [continuousOn, setContinuousOn] = useState(false);
  const [intervalSec, setIntervalSec] = useState(router.continuousIntervalSec || 60);
  const timerRef = useRef(null);

  const [savingTargets, setSavingTargets] = useState(false);
  const [telegramTestStatus, setTelegramTestStatus] = useState("");

  // ─── Interface Bandwidth state ───
  const [ifaceList, setIfaceList] = useState([]);
  const [ifaceLoading, setIfaceLoading] = useState(false);
  const [ifaceError, setIfaceError] = useState("");
  const [selectedIface, setSelectedIface] = useState("");
  const [bwResult, setBwResult] = useState(null);
  const [bwLoading, setBwLoading] = useState(false);
  const [bwError, setBwError] = useState("");

  // ─── BGP Summary state ───
  const [bgpLoading, setBgpLoading] = useState(false);
  const [bgpError, setBgpError] = useState("");
  const [bgpOutput, setBgpOutput] = useState(null); // { schema, peersTotal, downPeers, peers }
  const [bgpNotifyStatus, setBgpNotifyStatus] = useState("");

  // ─── Device Health state ───
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState("");
  const [healthData, setHealthData] = useState(null);

  useEffect(() => {
    setTargets(router.targets || []);
    setIntervalSec(router.continuousIntervalSec || 60);
    stopContinuous();
    setResults(null);
    setCheckError("");
    setIfaceList([]);
    setSelectedIface("");
    setBwResult(null);
    setBwError("");
    setBgpOutput(null);
    setBgpError("");
    setTab("targets");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.id]);

  useEffect(() => {
    return () => stopContinuous();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ═══════════════════════ Targets & Check ═══════════════════════

  async function persistTargets(next) {
    setSavingTargets(true);
    try {
      const res = await fetch(`/api/mikrotik/${router.id}/targets`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targets: next }),
      });
      const data = await res.json();
      if (res.ok) {
        setTargets(data.targets);
        onRouterUpdated?.(data.router);
      }
    } finally {
      setSavingTargets(false);
    }
  }

  function addOrUpdateTarget() {
    if (!newTarget.host.trim()) return;
    const t = {
      host: newTarget.host.trim(),
      ms: Number(newTarget.ms) || 50,
      vlan: newTarget.vlan.trim(),
      srcAddress: newTarget.srcAddress.trim(),
      label: newTarget.label.trim() || newTarget.host.trim(),
    };
    let next;
    if (editingIdx !== null) {
      next = targets.map((x, i) => (i === editingIdx ? t : x));
      setEditingIdx(null);
    } else {
      next = [...targets, t];
    }
    setNewTarget({ host: "", ms: "", vlan: "", srcAddress: "", label: "" });
    persistTargets(next);
  }

  function editTarget(i) {
    const t = targets[i];
    setNewTarget({
      host: t.host || "",
      ms: String(t.ms || ""),
      vlan: t.vlan || "",
      srcAddress: t.srcAddress || "",
      label: t.label || "",
    });
    setEditingIdx(i);
  }

  function removeTarget(i) {
    const next = targets.filter((_, idx) => idx !== i);
    persistTargets(next);
    if (editingIdx === i) setEditingIdx(null);
  }

  async function runCheck() {
    setChecking(true);
    setCheckError("");
    try {
      const res = await fetch("/api/mikrotik/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routerId: router.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "চেক করতে ব্যর্থ হয়েছে");
      setResults(data);
    } catch (err) {
      setCheckError(err.message);
    } finally {
      setChecking(false);
    }
  }

  function stopContinuous() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setContinuousOn(false);
  }

  function toggleContinuous() {
    if (continuousOn) {
      stopContinuous();
      return;
    }
    const sec = Number(intervalSec) || 60;
    runCheck();
    timerRef.current = setInterval(runCheck, sec * 1000);
    setContinuousOn(true);
  }

  async function testTelegram() {
    setTelegramTestStatus("পাঠানো হচ্ছে…");
    try {
      const res = await fetch("/api/mikrotik/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          routerId: router.id,
          message: `Test alert — ${router.name} (${router.host}) থেকে AB-NET NOC ড্যাশবোর্ড।`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "পাঠাতে ব্যর্থ হয়েছে");
      setTelegramTestStatus("পাঠানো হয়েছে ✓");
    } catch (err) {
      setTelegramTestStatus(`ব্যর্থ: ${err.message}`);
    }
  }

  // ═══════════════════════ Interface Bandwidth ═══════════════════════

  async function loadInterfaces() {
    setIfaceLoading(true);
    setIfaceError("");
    try {
      const res = await fetch("/api/mikrotik/interfaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routerId: router.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "ইন্টারফেস লিস্ট আনতে ব্যর্থ হয়েছে");
      setIfaceList(data.interfaces || []);
      if (!selectedIface && data.interfaces?.length > 0) {
        setSelectedIface(data.interfaces[0].name);
      }
    } catch (err) {
      setIfaceError(err.message);
    } finally {
      setIfaceLoading(false);
    }
  }

  async function checkBandwidth() {
    if (!selectedIface) return;
    setBwLoading(true);
    setBwError("");
    try {
      const res = await fetch("/api/mikrotik/bandwidth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routerId: router.id, iface: selectedIface }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Bandwidth চেক করতে ব্যর্থ হয়েছে");
      setBwResult({ ...data, checkedAt: new Date().toISOString() });
    } catch (err) {
      setBwError(err.message);
      setBwResult(null);
    } finally {
      setBwLoading(false);
    }
  }

  // ═══════════════════════ BGP Summary ═══════════════════════

  async function fetchBgpSummary() {
    setBgpLoading(true);
    setBgpError("");
    try {
      const res = await fetch("/api/mikrotik/bgp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routerId: router.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "BGP summary আনতে সমস্যা হয়েছে।");
      setBgpOutput(data);
    } catch (err) {
      setBgpError(err.message);
      setBgpOutput(null);
    } finally {
      setBgpLoading(false);
    }
  }

  async function notifyBgpTelegram() {
    setBgpNotifyStatus("পাঠানো হচ্ছে…");
    try {
      const res = await fetch("/api/mikrotik/bgp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routerId: router.id, notify: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Telegram পাঠাতে ব্যর্থ।");
      setBgpOutput(data);
      const downCount = data.downPeers ?? 0;
      setBgpNotifyStatus(downCount > 0 ? `✅ ${downCount}টি down পিয়ার Telegram-এ পাঠানো হয়েছে` : "✅ সব পিয়ার UP — কোনো alert নেই");
    } catch (err) {
      setBgpNotifyStatus(`❌ ব্যর্থ: ${err.message}`);
    }
    setTimeout(() => setBgpNotifyStatus(""), 5000);
  }

  // ═══════════════════════ Device Health ═══════════════════════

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

  const selectedIfaceMeta = ifaceList.find((i) => i.name === selectedIface);

  return (
    <div className="mt-panel">
      <PromptBreadcrumb routerName={router.name} action={`mikrotik-${tab}`} mode="operational" />

      <div className="top-row">
        <div className="info-card">
          <span className="info-label">Host</span>
          <span className="info-value">{router.host}</span>
        </div>
        <div className="info-card">
          <span className="info-label">Connection</span>
          <span className="info-value">{router.protocol}{router.port ? ` : ${router.port}` : ""}</span>
        </div>
        <div className="info-card">
          <span className="info-label">Source IP</span>
          <span className="info-value">{router.srcAddress || "—"}</span>
        </div>
        <div className="info-card">
          <span className="info-label">Telegram</span>
          <span className="info-value">{router.hasTelegramBotToken ? "configured" : "not set"}</span>
        </div>
      </div>

      <div className="tab-bar">
        {TABS.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {/* ═══════════════ TARGETS & CHECK TAB ═══════════════ */}
      {tab === "targets" && (
        <>
          <section className="block">
            <div className="block-head">
              <h3>Targets</h3>
              <span className="muted">{savingTargets ? "সেভ হচ্ছে…" : `${targets.length} target(s)`}</span>
            </div>

            <div className="target-form">
              <input
                placeholder="host / IP"
                value={newTarget.host}
                onChange={(e) => setNewTarget({ ...newTarget, host: e.target.value })}
              />
              <input
                placeholder="ms limit"
                type="number"
                value={newTarget.ms}
                onChange={(e) => setNewTarget({ ...newTarget, ms: e.target.value })}
              />
              <input
                placeholder="VLAN interface"
                value={newTarget.vlan}
                onChange={(e) => setNewTarget({ ...newTarget, vlan: e.target.value })}
              />
              <input
                placeholder="src IP (ঐচ্ছিক)"
                value={newTarget.srcAddress}
                onChange={(e) => setNewTarget({ ...newTarget, srcAddress: e.target.value })}
              />
              <input
                placeholder="label"
                value={newTarget.label}
                onChange={(e) => setNewTarget({ ...newTarget, label: e.target.value })}
              />
              <button className="btn-icon" onClick={addOrUpdateTarget} title={editingIdx !== null ? "আপডেট করুন" : "যুক্ত করুন"}>
                {editingIdx !== null ? "✓" : "+"}
              </button>
            </div>

            <div className="target-list">
              {targets.length === 0 && <div className="empty">কোনো target নেই</div>}
              {targets.map((t, i) => (
                <div className="target-row" key={i}>
                  <span className="lbl">{t.label}</span>
                  <span className="sm">{t.ms}ms</span>
                  <span className="sm">{t.vlan || "—"}</span>
                  <span className="sm">src:{t.srcAddress || router.srcAddress || "—"}</span>
                  <span className="sm">{t.host}</span>
                  <div className="row-actions">
                    <button onClick={() => editTarget(i)} title="Edit">✎</button>
                    <button onClick={() => removeTarget(i)} title="Delete">✕</button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="block">
            <div className="block-head">
              <h3>Check &amp; alert</h3>
            </div>
            <div className="action-row">
              <button className="btn-primary" onClick={runCheck} disabled={checking || targets.length === 0}>
                {checking ? "চেক করা হচ্ছে…" : "এখন Check করুন"}
              </button>
              <div className="continuous-control">
                <input
                  type="number"
                  value={intervalSec}
                  onChange={(e) => setIntervalSec(e.target.value)}
                  disabled={continuousOn}
                  title="Continuous interval (সেকেন্ড)"
                />
                <span className="unit">সেকেন্ড</span>
                <button
                  className={`btn-toggle ${continuousOn ? "active" : ""}`}
                  onClick={toggleContinuous}
                  disabled={targets.length === 0}
                >
                  {continuousOn ? "Stop" : "Start"} Continuous
                </button>
              </div>
              {router.hasTelegramBotToken && (
                <button className="btn-ghost" onClick={testTelegram}>
                  Test Telegram
                </button>
              )}
            </div>
            {telegramTestStatus && <p className="muted small">{telegramTestStatus}</p>}
            {checkError && <p className="error-text">{checkError}</p>}

            {results && (
              <div className="results">
                <p className="muted small">
                  সর্বশেষ চেক: {new Date(results.checkedAt).toLocaleTimeString("en-GB")} — {results.results.length} target(s)
                </p>
                {results.results.map((r, i) => {
                  if (r.error) {
                    return (
                      <div className="result-item" key={i}>
                        <div className="result-top">
                          <span>{r.label || r.host}: {r.error}</span>
                          <span className="badge danger">Error</span>
                        </div>
                      </div>
                    );
                  }
                  const badge = r.alert ? (r.received === 0 ? "danger" : "warn") : "ok";
                  const bw = r.bandwidth && !r.bandwidth.error
                    ? ` · RX ${r.bandwidth.rxMbps}Mbps TX ${r.bandwidth.txMbps}Mbps`
                    : "";
                  return (
                    <div className="result-item" key={i}>
                      <div className="result-top">
                        <span><b>{r.label}</b> — avg {r.avgMs ?? "N/A"}ms, loss {r.lossPercent}%{bw}</span>
                        <span className={`badge ${badge}`}>{r.alert ? "Alert" : "OK"}</span>
                      </div>
                      <div className="result-meta">
                        <span className="chip">router: {r.routerHost}</span>
                        <span className="chip">src: {r.srcAddress || "—"}</span>
                        <span className="chip">target: {r.host}</span>
                      </div>
                      {r.alert && <div className="result-alert">{r.alert}</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* ═══════════════ INTERFACE BANDWIDTH TAB ═══════════════ */}
      {tab === "interface" && (
        <section className="block">
          <div className="block-head">
            <h3>Interface / P2P Bandwidth</h3>
            <button className="link-btn" onClick={loadInterfaces} disabled={ifaceLoading}>
              {ifaceLoading ? "লোড হচ্ছে…" : "ইন্টারফেস লিস্ট রিফ্রেশ করুন"}
            </button>
          </div>

          <p className="muted small">
            যেকোনো ইন্টারফেস, VLAN, বা P2P লিংক বেছে নিয়ে তার এই মুহূর্তের Rx/Tx ব্যান্ডউইথ (Mbps) দেখুন।
            এটা <code>/interface/monitor-traffic</code> দিয়ে এক-বার (once) মাপা হয়, কোনো ধারাবাহিক স্ট্রিম নয়।
          </p>

          {ifaceError && <p className="error-text">{ifaceError}</p>}

          <div className="iface-row">
            {ifaceList.length > 0 ? (
              <select value={selectedIface} onChange={(e) => setSelectedIface(e.target.value)}>
                {ifaceList.map((i) => (
                  <option key={i.name} value={i.name}>
                    {i.name} {i.type ? `(${i.type})` : ""} {i.disabled ? "— disabled" : i.running ? "" : "— down"}
                  </option>
                ))}
              </select>
            ) : (
              <input
                placeholder="ইন্টারফেসের নাম লিখুন (যেমন: ether1, vlan100)"
                value={selectedIface}
                onChange={(e) => setSelectedIface(e.target.value)}
              />
            )}
            <button className="btn-primary" onClick={checkBandwidth} disabled={bwLoading || !selectedIface}>
              {bwLoading ? "মাপা হচ্ছে…" : "Bandwidth দেখুন"}
            </button>
          </div>

          {selectedIfaceMeta && (
            <div className="iface-meta-row">
              <span className={`status-chip ${selectedIfaceMeta.disabled ? "off" : selectedIfaceMeta.running ? "up" : "down"}`}>
                {selectedIfaceMeta.disabled ? "Disabled" : selectedIfaceMeta.running ? "Running" : "Not running"}
              </span>
              {selectedIfaceMeta.comment && <span className="chip">{selectedIfaceMeta.comment}</span>}
            </div>
          )}

          {bwError && <p className="error-text">{bwError}</p>}

          {bwResult && (
            <div className="bw-result">
              <div className="bw-stat-row">
                <div className="bw-stat">
                  <span className="bw-stat-label">Interface</span>
                  <span className="bw-stat-value">{bwResult.interface}</span>
                </div>
                <div className="bw-stat">
                  <span className="bw-stat-label">RX</span>
                  <span className="bw-stat-value rx">{bwResult.rxMbps} Mbps</span>
                </div>
                <div className="bw-stat">
                  <span className="bw-stat-label">TX</span>
                  <span className="bw-stat-value tx">{bwResult.txMbps} Mbps</span>
                </div>
              </div>
              <p className="muted small">পরিমাপের সময়: {new Date(bwResult.checkedAt).toLocaleTimeString("en-GB")}</p>
            </div>
          )}
        </section>
      )}

      {/* ═══════════════ BGP SUMMARY TAB ═══════════════ */}
      {tab === "bgp" && (
        <section className="block">
          <div className="block-head">
            <h3>BGP Summary</h3>
            <div className="block-head-actions">
              <button className="btn-primary" onClick={fetchBgpSummary} disabled={bgpLoading}>
                {bgpLoading ? "আনা হচ্ছে…" : "BGP Summary দেখুন"}
              </button>
              {router.hasTelegramBotToken && (
                <button className="btn-notify" onClick={notifyBgpTelegram} disabled={bgpLoading} title="BGP চেক করে down পিয়ারদের Telegram-এ পাঠান">
                  🔔 Telegram Notify
                </button>
              )}
            </div>
          </div>

          {bgpNotifyStatus && <p className="notify-status">{bgpNotifyStatus}</p>}

          <p className="muted small">
            RouterOS v7 এ <code>/routing/bgp/session</code> এবং v6/পুরনো v7 এ <code>/routing/bgp/peer</code> —
            দুটোই স্বয়ংক্রিয়ভাবে চেক করা হয়, কোনটা সঠিক সেটা বেছে নিতে হবে না।
          </p>

          {bgpError && <p className="error-text">{bgpError}</p>}

          {bgpOutput && (
            <>
              <div className="bgp-stat-row">
                <span className="bgp-stat">
                  <strong>Schema:</strong> {bgpOutput.schema === "v7" ? "RouterOS v7 (session)" : "RouterOS v6 (peer)"}
                </span>
                <span className="bgp-stat">
                  <strong>Peers:</strong> {bgpOutput.peersTotal}
                </span>
                <span className={`bgp-stat ${bgpOutput.downPeers > 0 ? "down" : "up"}`}>
                  <strong>Down peers:</strong> {bgpOutput.downPeers}
                </span>
              </div>

              {bgpOutput.peers.length === 0 ? (
                <p className="muted small">কোনো BGP peer/connection কনফিগার করা নেই।</p>
              ) : (
                <div className="bgp-table">
                  <div className="bgp-table-head">
                    <span>Name</span>
                    <span>Remote Address</span>
                    <span>Remote AS</span>
                    <span>State</span>
                    <span>Uptime</span>
                    <span>Prefixes</span>
                  </div>
                  {bgpOutput.peers.map((p, i) => (
                    <div className={`bgp-table-row ${p.established ? "up" : "down"}`} key={i}>
                      <span className="bold">{p.name}</span>
                      <span className="mono">{p.remoteAddress || "—"}</span>
                      <span className="mono">{p.remoteAs || "—"}</span>
                      <span>
                        <span className={`status-chip ${p.established ? "up" : "down"}`}>{p.state}</span>
                      </span>
                      <span className="mono">{p.uptime || "—"}</span>
                      <span className="mono">{p.prefixCount ?? "—"}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* ═══════════════ DEVICE HEALTH TAB ═══════════════ */}
      {tab === "health" && (
        <section className="block">
          <div className="block-head">
            <h3>Device Health</h3>
            <button className="btn-primary" onClick={fetchDeviceHealth} disabled={healthLoading}>
              {healthLoading ? "আনা হচ্ছে…" : "Health দেখুন"}
            </button>
          </div>

          {healthError && <p className="error-text">{healthError}</p>}

          {healthData && (
            <div className="health-cards">
              <div className={`health-card ${healthData.cpuPercent !== null && healthData.cpuPercent > 80 ? "warn" : ""}`}>
                <div className="health-label">CPU Usage</div>
                <div className="health-value">
                  {healthData.cpuPercent !== null ? (
                    <>{healthData.cpuPercent}<span className="health-unit">%</span></>
                  ) : "—"}
                </div>
                {healthData.cpuPercent !== null && (
                  <div className="health-bar-wrap">
                    <div
                      className={`health-bar ${healthData.cpuPercent > 90 ? "bar-danger" : healthData.cpuPercent > 75 ? "bar-warn" : "bar-ok"}`}
                      style={{ width: `${Math.min(healthData.cpuPercent, 100)}%` }}
                    />
                  </div>
                )}
              </div>

              <div className={`health-card ${healthData.memoryPercent !== null && healthData.memoryPercent > 85 ? "warn" : ""}`}>
                <div className="health-label">Memory Usage</div>
                <div className="health-value">
                  {healthData.memoryPercent !== null ? (
                    <>{healthData.memoryPercent}<span className="health-unit">%</span></>
                  ) : "—"}
                </div>
                {healthData.memoryUsedMB !== null && (
                  <div className="health-sub">{healthData.memoryUsedMB} MB / {healthData.memoryTotalMB ?? "?"} MB</div>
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

              <div className="health-card health-card-uptime">
                <div className="health-label">Uptime</div>
                <div className="health-value uptime-value">
                  {healthData.uptime
                    ? formatUptime(healthData.uptime)
                    : "—"}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      <style jsx>{`
        .mt-panel {
          display: flex;
          flex-direction: column;
          gap: 18px;
        }
        .top-row {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 10px;
        }
        .info-card {
          background: var(--panel-raised);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-md);
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .info-label {
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--text-faint);
        }
        .info-value {
          font-family: var(--font-mono);
          font-size: 13px;
          color: var(--text-primary);
        }
        .tab-bar {
          display: flex;
          gap: 4px;
          border-bottom: 1px solid var(--hairline);
        }
        .tab {
          background: none;
          border: none;
          border-bottom: 2px solid transparent;
          color: var(--text-muted);
          padding: 9px 14px;
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
        }
        .tab:hover { color: var(--text-primary); }
        .tab.active {
          color: var(--mt-accent);
          border-bottom-color: var(--mt-accent);
        }
        .block {
          background: var(--panel);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-md);
          padding: 16px 18px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .block-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .block-head-actions {
          display: flex;
          gap: 8px;
          align-items: center;
        }
        .btn-notify {
          background: var(--accent-dim);
          color: var(--accent);
          border: 1px solid var(--accent);
          border-radius: var(--radius-sm);
          padding: 6px 12px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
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
        /* ── Health Cards ── */
        .health-cards {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
          gap: 12px;
          margin-top: 8px;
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
        .health-card-uptime { border-color: var(--hairline) !important; }
        .health-card.warn { border-color: var(--signal-warn, #f5a623); }
        .health-label {
          font-size: 10.5px;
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
          font-size: 13px;
          line-height: 1.5;
          word-break: break-word;
        }
        .health-unit {
          font-size: 13px;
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
          margin-top: 2px;
        }
        .health-bar { height: 100%; border-radius: 3px; transition: width 0.4s ease; }
        .bar-ok { background: var(--signal-up, #19c37d); }
        .bar-warn { background: var(--signal-warn, #f5a623); }
        .bar-danger { background: var(--signal-down, #e53e3e); }
        .block-head h3 {
          margin: 0;
          font-size: 13px;
          font-weight: 600;
          color: var(--text-primary);
        }
        .muted { color: var(--text-faint); font-size: 12px; }
        .muted.small { font-size: 11.5px; margin: 0; line-height: 1.5; }
        .muted.small code {
          background: var(--panel-raised);
          padding: 1px 5px;
          border-radius: 3px;
          font-family: var(--font-mono);
        }
        .target-form {
          display: grid;
          grid-template-columns: 1.1fr 0.6fr 1fr 0.8fr 0.8fr 36px;
          gap: 6px;
          align-items: center;
        }
        .target-form input {
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-primary);
          padding: 8px 9px;
          font-size: 12.5px;
          font-family: var(--font-mono);
          width: 100%;
        }
        .btn-icon {
          background: var(--mt-accent-dim);
          color: var(--mt-accent);
          border: 1px solid var(--mt-accent);
          border-radius: var(--radius-sm);
          height: 34px;
          font-size: 16px;
          cursor: pointer;
        }
        .target-list {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .target-row {
          display: grid;
          grid-template-columns: 1.1fr 0.6fr 1fr 0.8fr 0.8fr 50px;
          gap: 6px;
          align-items: center;
          padding: 7px 8px;
          border-radius: var(--radius-sm);
          background: var(--panel-raised);
          font-size: 12px;
        }
        .target-row .lbl { font-weight: 600; color: var(--text-primary); }
        .target-row .sm { color: var(--text-muted); font-family: var(--font-mono); font-size: 11.5px; }
        .row-actions {
          display: flex;
          gap: 6px;
          justify-content: flex-end;
        }
        .row-actions button {
          background: none;
          border: none;
          color: var(--text-faint);
          cursor: pointer;
          font-size: 13px;
        }
        .row-actions button:hover { color: var(--accent); }
        .empty {
          color: var(--text-faint);
          font-size: 12px;
          padding: 10px 4px;
        }
        .action-row {
          display: flex;
          gap: 12px;
          align-items: center;
          flex-wrap: wrap;
        }
        .btn-primary {
          background: var(--mt-accent);
          color: #04140c;
          border: none;
          border-radius: var(--radius-sm);
          padding: 9px 16px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }
        .btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
        .btn-ghost {
          background: transparent;
          border: 1px solid var(--hairline);
          color: var(--text-muted);
          border-radius: var(--radius-sm);
          padding: 8px 14px;
          font-size: 12.5px;
          cursor: pointer;
        }
        .btn-ghost:hover { color: var(--text-primary); border-color: var(--accent); }
        .link-btn {
          background: none;
          border: none;
          color: var(--mt-accent);
          font-size: 12px;
          cursor: pointer;
          padding: 0;
        }
        .link-btn:disabled { color: var(--text-faint); cursor: not-allowed; }
        .continuous-control {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .continuous-control input {
          width: 64px;
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-primary);
          padding: 8px 8px;
          font-size: 12.5px;
          font-family: var(--font-mono);
        }
        .unit { font-size: 11.5px; color: var(--text-faint); }
        .btn-toggle {
          background: var(--panel-raised);
          border: 1px solid var(--hairline);
          color: var(--text-primary);
          border-radius: var(--radius-sm);
          padding: 8px 14px;
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
        }
        .btn-toggle.active {
          background: var(--mt-accent-dim);
          color: var(--mt-accent);
          border-color: var(--mt-accent);
        }
        .error-text {
          color: var(--signal-down);
          font-size: 12.5px;
          margin: 0;
        }
        .results {
          display: flex;
          flex-direction: column;
          gap: 8px;
          margin-top: 4px;
        }
        .result-item {
          background: var(--panel-raised);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .result-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 12.5px;
          color: var(--text-primary);
        }
        .badge {
          font-size: 10.5px;
          padding: 2px 8px;
          border-radius: 20px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.03em;
        }
        .badge.ok { background: var(--signal-up-dim); color: var(--signal-up); }
        .badge.warn { background: var(--signal-warn-dim); color: var(--signal-warn); }
        .badge.danger { background: var(--signal-down-dim); color: var(--signal-down); }
        .result-meta {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }
        .chip {
          font-family: var(--font-mono);
          font-size: 10.5px;
          color: var(--text-faint);
          border: 1px solid var(--hairline);
          padding: 1px 7px;
          border-radius: 10px;
        }
        .result-alert {
          font-family: var(--font-mono);
          font-size: 11.5px;
          color: var(--signal-down);
          background: var(--signal-down-dim);
          padding: 6px 9px;
          border-radius: var(--radius-sm);
        }

        /* ─── Interface Bandwidth tab ─── */
        .iface-row {
          display: flex;
          gap: 10px;
          align-items: center;
        }
        .iface-row select,
        .iface-row input {
          flex: 1;
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-primary);
          padding: 8px 10px;
          font-size: 13px;
          font-family: var(--font-mono);
        }
        .iface-meta-row {
          display: flex;
          gap: 8px;
          align-items: center;
        }
        .status-chip {
          font-size: 10.5px;
          padding: 2px 9px;
          border-radius: 20px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.03em;
        }
        .status-chip.up { background: var(--signal-up-dim); color: var(--signal-up); }
        .status-chip.down { background: var(--signal-down-dim); color: var(--signal-down); }
        .status-chip.off { background: var(--hairline-soft); color: var(--text-faint); }
        .bw-result {
          background: var(--panel-raised);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          padding: 14px 16px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .bw-stat-row {
          display: flex;
          gap: 24px;
        }
        .bw-stat {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }
        .bw-stat-label {
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--text-faint);
        }
        .bw-stat-value {
          font-family: var(--font-mono);
          font-size: 18px;
          font-weight: 700;
          color: var(--text-primary);
        }
        .bw-stat-value.rx { color: var(--signal-up); }
        .bw-stat-value.tx { color: var(--accent); }

        /* ─── BGP Summary tab ─── */
        .bgp-stat-row {
          display: flex;
          gap: 20px;
          font-size: 12.5px;
          color: var(--text-muted);
        }
        .bgp-stat strong { color: var(--text-primary); }
        .bgp-stat.down strong,
        .bgp-stat.down { color: var(--signal-down); }
        .bgp-stat.up { color: var(--text-muted); }
        .bgp-table {
          display: flex;
          flex-direction: column;
          gap: 2px;
          font-size: 12px;
        }
        .bgp-table-head,
        .bgp-table-row {
          display: grid;
          grid-template-columns: 1.2fr 1.2fr 0.8fr 1fr 1fr 0.8fr;
          gap: 8px;
          padding: 7px 10px;
          align-items: center;
        }
        .bgp-table-head {
          color: var(--text-faint);
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }
        .bgp-table-row {
          background: var(--panel-raised);
          border-radius: var(--radius-sm);
          border-left: 2px solid var(--hairline);
        }
        .bgp-table-row.up { border-left-color: var(--signal-up); }
        .bgp-table-row.down { border-left-color: var(--signal-down); }
        .bgp-table-row .bold { font-weight: 600; color: var(--text-primary); }
        .bgp-table-row .mono { font-family: var(--font-mono); color: var(--text-muted); }

        @media (max-width: 760px) {
          .top-row { grid-template-columns: repeat(2, 1fr); }
          .target-form { grid-template-columns: 1fr 1fr; }
          .target-row { grid-template-columns: 1fr 1fr; }
          .bgp-table-head, .bgp-table-row { grid-template-columns: 1fr 1fr; }
        }
      `}</style>
    </div>
  );
}
