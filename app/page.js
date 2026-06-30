// app/page.js
"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import RouterRail from "./components/RouterRail";
import AddRouterForm from "./components/AddRouterForm";
import CheckPanel from "./components/CheckPanel";
import MikroTikPanel from "./components/MikroTikPanel";
import AllMikroTikView from "./components/AllMikroTikView";
import PromptBreadcrumb from "./components/PromptBreadcrumb";

const ALL_MIKROTIK = "__all_mikrotik__";
const BGP_INTERVALS = [
  { label: "৩ মিনিট", ms: 3 * 60 * 1000 },
  { label: "৫ মিনিট", ms: 5 * 60 * 1000 },
];

export default function DashboardPage() {
  const [routers, setRouters] = useState([]);
  const [selected, setSelected] = useState(null); // { routerId, lrName }
  const [showAddForm, setShowAddForm] = useState(false);
  const [loadingRouters, setLoadingRouters] = useState(true);

  // ── Auto BGP Check state ──────────────────────────────────────────────────
  const [autoBgpEnabled, setAutoBgpEnabled] = useState(false);
  const [autoBgpIntervalMs, setAutoBgpIntervalMs] = useState(3 * 60 * 1000); // default ৩ মিনিট
  const [autoBgpStatus, setAutoBgpStatus] = useState(""); // last check summary
  const [autoBgpLastAt, setAutoBgpLastAt] = useState(null); // Date
  const [autoBgpCountdown, setAutoBgpCountdown] = useState(0); // seconds
  const autoBgpTimer = useRef(null);
  const countdownTimer = useRef(null);

  useEffect(() => {
    loadRouters();
  }, []);

  const runAutoBgpCheck = useCallback(async () => {
    try {
      const res = await fetch("/api/bgp-auto-check");
      const data = await res.json();
      const now = new Date();
      setAutoBgpLastAt(now);

      if (!data.results || data.results.length === 0) {
        setAutoBgpStatus("⚠️ Telegram configured কোনো রাউটার নেই — রাউটার Edit করে Bot Token ও Chat ID যুক্ত করুন");
        return;
      }

      const totalDown = data.results.reduce((s, r) => s + (r.downPeers || 0), 0);
      const totalPeers = data.results.reduce((s, r) => s + (r.peersTotal || 0), 0);
      const errors = data.results.filter((r) => r.error).length;
      const checked = data.results.filter((r) => !r.error).length;

      if (totalDown > 0 && errors > 0) {
        setAutoBgpStatus(`🔴 ${totalDown}টি পিয়ার DOWN — Telegram পাঠানো হয়েছে (${errors}টি রাউটারে চেক ব্যর্থ)`);
      } else if (totalDown > 0) {
        setAutoBgpStatus(`🔴 ${totalDown}টি পিয়ার DOWN (${totalPeers}টির মধ্যে) — Telegram পাঠানো হয়েছে`);
      } else if (errors > 0) {
        setAutoBgpStatus(`⚠️ ${errors}টি রাউটারে চেক ব্যর্থ`);
      } else {
        setAutoBgpStatus(`✅ সব পিয়ার OK (${totalPeers}টি) — ${checked}টি রাউটার চেক হয়েছে`);
      }
    } catch (err) {
      setAutoBgpStatus(`❌ চেক ব্যর্থ: ${err.message}`);
    }
  }, []);

  useEffect(() => {
    if (autoBgpEnabled) {
      // প্রথমবার সাথে সাথে চেক
      runAutoBgpCheck();
      setAutoBgpCountdown(autoBgpIntervalMs / 1000);

      autoBgpTimer.current = setInterval(() => {
        runAutoBgpCheck();
        setAutoBgpCountdown(autoBgpIntervalMs / 1000);
      }, autoBgpIntervalMs);

      countdownTimer.current = setInterval(() => {
        setAutoBgpCountdown((c) => Math.max(0, c - 1));
      }, 1000);
    } else {
      clearInterval(autoBgpTimer.current);
      clearInterval(countdownTimer.current);
      setAutoBgpCountdown(0);
    }
    return () => {
      clearInterval(autoBgpTimer.current);
      clearInterval(countdownTimer.current);
    };
  }, [autoBgpEnabled, autoBgpIntervalMs, runAutoBgpCheck]);

  async function loadRouters() {
    setLoadingRouters(true);
    try {
      const res = await fetch("/api/routers");
      const data = await res.json();
      setRouters(data.routers || []);
    } finally {
      setLoadingRouters(false);
    }
  }

  function handleAdd(newRouter) {
    setRouters((rs) => [...rs, newRouter]);
    setShowAddForm(false);
    setSelected({ routerId: newRouter.id, lrName: null });
  }

  async function handleDiscover(routerId) {
    const res = await fetch(`/api/routers/${routerId}/discover`, { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setRouters((rs) => rs.map((r) => (r.id === routerId ? data.router : r)));
    }
  }

  async function handleEdit(routerId, patch) {
    const res = await fetch(`/api/routers/${routerId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "আপডেট ব্যর্থ হয়েছে।");
    setRouters((rs) => rs.map((r) => (r.id === routerId ? data.router : r)));
  }

  async function handleDelete(routerId) {
    await fetch(`/api/routers/${routerId}`, { method: "DELETE" });
    setRouters((rs) => rs.filter((r) => r.id !== routerId));
    if (selected?.routerId === routerId) setSelected(null);
  }

  function handleRouterUpdated(updatedRouter) {
    if (!updatedRouter) return;
    setRouters((rs) => rs.map((r) => (r.id === updatedRouter.id ? updatedRouter : r)));
  }

  const isAllMikrotik = selected?.routerId === ALL_MIKROTIK;
  const selectedRouter = isAllMikrotik ? null : routers.find((r) => r.id === selected?.routerId) || null;
  const isMikrotik = selectedRouter?.kind === "mikrotik";

  const telegramRouterCount = routers.filter((r) => r.hasTelegramBotToken).length;

  return (
    <div className="layout">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">NOC</span>
          <span className="brand-text">ইউনিফাইড রাউটার মনিটর</span>
        </div>
        <span className="brand-sub">MikroTik + Junos — এক ড্যাশবোর্ড, এক ব্যাকএন্ড</span>

        {/* ── Auto BGP Check Toggle ── */}
        <div className="auto-bgp-bar">
          <button
            className={`auto-bgp-btn ${autoBgpEnabled ? "active" : ""}`}
            onClick={() => setAutoBgpEnabled((v) => !v)}
            title={telegramRouterCount === 0 ? "Telegram configured কোনো রাউটার নেই" : ""}
          >
            {autoBgpEnabled ? "⏹ Auto BGP বন্ধ করুন" : "▶ Auto BGP চেক"}
          </button>

          <select
            className="auto-bgp-select"
            value={autoBgpIntervalMs}
            onChange={(e) => {
              const ms = Number(e.target.value);
              setAutoBgpIntervalMs(ms);
              if (autoBgpEnabled) {
                // চলমান থাকলে restart
                setAutoBgpEnabled(false);
                setTimeout(() => setAutoBgpEnabled(true), 50);
              }
            }}
          >
            {BGP_INTERVALS.map((opt) => (
              <option key={opt.ms} value={opt.ms}>{opt.label}</option>
            ))}
          </select>

          {autoBgpEnabled && (
            <span className="auto-bgp-countdown">
              পরবর্তী চেক: {autoBgpCountdown}s
            </span>
          )}

          {autoBgpStatus && (
            <span className={`auto-bgp-status ${autoBgpStatus.startsWith("🔴") ? "down" : autoBgpStatus.startsWith("✅") ? "up" : "warn"}`}>
              {autoBgpStatus}
              {autoBgpLastAt && (
                <span className="auto-bgp-time">
                  {" "}({autoBgpLastAt.toLocaleTimeString("bn-BD")})
                </span>
              )}
            </span>
          )}
        </div>
      </header>

      <div className="body">
        <aside className="sidebar">
          {loadingRouters ? (
            <p className="loading">রাউটার লোড হচ্ছে…</p>
          ) : (
            <RouterRail
              routers={routers}
              selected={selected}
              onSelect={setSelected}
              onDiscover={handleDiscover}
              onDelete={handleDelete}
              onEdit={handleEdit}
              onShowAddForm={() => setShowAddForm(true)}
            />
          )}
        </aside>

        <main className="main">
          {showAddForm && (
            <AddRouterForm onAdd={handleAdd} onCancel={() => setShowAddForm(false)} />
          )}

          {!showAddForm && isAllMikrotik && (
            <AllMikroTikView
              routers={routers}
              onSelectRouter={(routerId) => setSelected({ routerId, lrName: null })}
            />
          )}

          {!showAddForm && !isAllMikrotik && selectedRouter && isMikrotik && (
            <MikroTikPanel router={selectedRouter} onRouterUpdated={handleRouterUpdated} />
          )}

          {!showAddForm && !isAllMikrotik && selectedRouter && !isMikrotik && (
            <CheckPanel router={selectedRouter} lrName={selected?.lrName} />
          )}

          {!showAddForm && !isAllMikrotik && !selectedRouter && (
            <div className="empty-state">
              <PromptBreadcrumb routerName="no-router-selected" />
              <p>বাম দিক থেকে একটি রাউটার (MikroTik বা Junos), বা Junos রাউটারের কোনো Logical Router বেছে নিন।</p>
              <p className="muted">কোনো রাউটার যুক্ত করা না থাকলে "+" চেপে একটি যুক্ত করুন।</p>
            </div>
          )}
        </main>
      </div>

      <style jsx>{`
        .layout {
          display: flex;
          flex-direction: column;
          height: 100vh;
        }
        .topbar {
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 12px 24px;
          border-bottom: 1px solid var(--hairline);
          background: var(--panel);
          flex-wrap: wrap;
        }
        .brand {
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .brand-mark {
          font-family: var(--font-mono);
          font-weight: 700;
          font-size: 13px;
          background: var(--accent-dim);
          color: var(--accent);
          padding: 4px 8px;
          border-radius: var(--radius-sm);
          letter-spacing: 0.04em;
        }
        .brand-text {
          font-size: 15px;
          font-weight: 600;
        }
        .brand-sub {
          font-family: var(--font-mono);
          font-size: 11.5px;
          color: var(--text-faint);
        }

        /* ── Auto BGP Bar ── */
        .auto-bgp-bar {
          margin-left: auto;
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        .auto-bgp-btn {
          background: var(--panel-raised);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-muted);
          padding: 6px 14px;
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
          white-space: nowrap;
        }
        .auto-bgp-btn:hover { border-color: var(--accent); color: var(--accent); }
        .auto-bgp-select {
          background: var(--panel-raised);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-muted);
          padding: 5px 10px;
          font-size: 12px;
          cursor: pointer;
          outline: none;
        }
        .auto-bgp-select:focus { border-color: var(--accent); }
        .auto-bgp-btn.active {
          background: var(--accent-dim);
          border-color: var(--accent);
          color: var(--accent);
        }
        .auto-bgp-countdown {
          font-family: var(--font-mono);
          font-size: 11.5px;
          color: var(--text-faint);
          white-space: nowrap;
        }
        .auto-bgp-status {
          font-size: 12px;
          font-weight: 500;
          padding: 4px 10px;
          border-radius: var(--radius-sm);
          white-space: nowrap;
        }
        .auto-bgp-status.up {
          background: var(--signal-up-dim, rgba(25,195,125,0.12));
          color: var(--signal-up, #19c37d);
        }
        .auto-bgp-status.down {
          background: var(--signal-down-dim, rgba(229,62,62,0.12));
          color: var(--signal-down, #e53e3e);
        }
        .auto-bgp-status.warn {
          background: rgba(245,166,35,0.12);
          color: var(--signal-warn, #f5a623);
        }
        .auto-bgp-time {
          font-family: var(--font-mono);
          font-size: 10.5px;
          opacity: 0.7;
        }

        .body {
          flex: 1;
          display: grid;
          grid-template-columns: 280px 1fr;
          overflow: hidden;
        }
        .sidebar {
          border-right: 1px solid var(--hairline);
          padding: 16px 12px;
          overflow-y: auto;
          background: var(--bg);
        }
        .main {
          padding: 24px 28px;
          overflow-y: auto;
        }
        .loading {
          color: var(--text-faint);
          font-size: 13px;
          padding: 8px;
        }
        .empty-state {
          display: flex;
          flex-direction: column;
          gap: 12px;
          max-width: 480px;
        }
        .empty-state p {
          color: var(--text-muted);
          font-size: 13.5px;
          margin: 0;
        }
        .empty-state p.muted {
          color: var(--text-faint);
          font-size: 12.5px;
        }

        @media (max-width: 760px) {
          .body {
            grid-template-columns: 1fr;
            grid-template-rows: auto 1fr;
          }
          .sidebar {
            border-right: none;
            border-bottom: 1px solid var(--hairline);
            max-height: 40vh;
          }
          .auto-bgp-bar { margin-left: 0; width: 100%; }
        }
      `}</style>
    </div>
  );
}
