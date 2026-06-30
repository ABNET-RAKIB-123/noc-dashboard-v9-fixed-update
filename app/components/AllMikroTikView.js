// app/components/AllMikroTikView.js
//
// সব MikroTik রাউটার একসাথে মনিটর করার গ্লোবাল ভিউ —
//   - Start All / Stop All: এক ক্লিকে সব রাউটারের সব target এর continuous
//     check শুরু/বন্ধ হয় (প্রতিটা রাউটারের নিজের continuousIntervalSec অনুযায়ী
//     ফ্রিকোয়েন্সিতে /api/mikrotik/check-all কল হয়; প্রতিটা রাউটার আলাদা
//     ইন্টারভ্যালে রাখার বদলে সবচেয়ে ছোট ইন্টারভ্যাল মেনে একসাথেই রিফ্রেশ করা
//     হয়, যাতে সব রাউটারের ডেটা সবসময় একই সাথে আপডেট হওয়া এক জায়গায় দেখা যায়)
//   - প্রতিটা রাউটারের latest check summary একটা কার্ড-গ্রিডে
//   - Alert History: সব রাউটার মিলিয়ে অ্যালার্ট লগ, নতুন থেকে পুরনো, ২০টা করে, Load more
"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import PromptBreadcrumb from "./PromptBreadcrumb";

const ALERTS_PAGE_SIZE = 20;

export default function AllMikroTikView({ routers, onSelectRouter }) {
  const mtRouters = routers.filter((r) => r.kind === "mikrotik");

  const [runningAll, setRunningAll] = useState(false);
  const [checkingNow, setCheckingNow] = useState(false);
  const [lastRunAt, setLastRunAt] = useState(null);
  const [perRouterResults, setPerRouterResults] = useState({}); // routerId -> result
  const [runError, setRunError] = useState("");
  const timerRef = useRef(null);

  // ─── Alert history state ───
  const [alerts, setAlerts] = useState([]);
  const [alertsTotal, setAlertsTotal] = useState(0);
  const [alertsHasMore, setAlertsHasMore] = useState(false);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alertsError, setAlertsError] = useState("");

  const loadAlerts = useCallback(async (offset = 0, append = false) => {
    setAlertsLoading(true);
    setAlertsError("");
    try {
      const res = await fetch(`/api/alerts?offset=${offset}&limit=${ALERTS_PAGE_SIZE}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Alert history আনতে ব্যর্থ হয়েছে");
      setAlerts((prev) => (append ? [...prev, ...data.entries] : data.entries));
      setAlertsTotal(data.total);
      setAlertsHasMore(data.hasMore);
    } catch (err) {
      setAlertsError(err.message);
    } finally {
      setAlertsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAlerts(0, false);
    return () => stopAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function runAllOnce() {
    setCheckingNow(true);
    setRunError("");
    try {
      const res = await fetch("/api/mikrotik/check-all", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "চেক করতে ব্যর্থ হয়েছে");
      const map = {};
      for (const r of data.routers) map[r.routerId] = r;
      setPerRouterResults(map);
      setLastRunAt(data.checkedAt);
      // নতুন অ্যালার্ট থাকতে পারে এমন আশায় হিস্ট্রি রিফ্রেশ করা হলো (প্রথম পেজ)
      loadAlerts(0, false);
    } catch (err) {
      setRunError(err.message);
    } finally {
      setCheckingNow(false);
    }
  }

  function stopAll() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRunningAll(false);
  }

  function startAll() {
    if (mtRouters.length === 0) return;
    // প্রতিটা রাউটারের নিজের continuousIntervalSec থেকে সবচেয়ে ছোটটা বেছে নেওয়া
    // হয়, যাতে কোনো রাউটারের চাহিদার চেয়ে কম ফ্রিকোয়েন্সিতে চেক না হয়
    const minInterval = Math.max(
      5,
      Math.min(...mtRouters.map((r) => Number(r.continuousIntervalSec) || 60))
    );
    runAllOnce();
    timerRef.current = setInterval(runAllOnce, minInterval * 1000);
    setRunningAll(true);
  }

  function toggleAll() {
    if (runningAll) stopAll();
    else startAll();
  }

  const totalTargets = mtRouters.reduce((sum, r) => sum + (r.targets?.length || 0), 0);
  const totalAlertsNow = Object.values(perRouterResults).reduce(
    (sum, r) => sum + (r.results || []).filter((x) => x.alert).length,
    0
  );
  const totalErrorsNow = Object.values(perRouterResults).filter((r) => r.error).length;

  return (
    <div className="all-mt">
      <PromptBreadcrumb routerName="all-mikrotik" action="global-monitor" mode="operational" />

      <div className="summary-row">
        <div className="summary-card">
          <span className="summary-label">Routers</span>
          <span className="summary-value">{mtRouters.length}</span>
        </div>
        <div className="summary-card">
          <span className="summary-label">Targets (মোট)</span>
          <span className="summary-value">{totalTargets}</span>
        </div>
        <div className="summary-card">
          <span className="summary-label">এই রানে Alert</span>
          <span className={`summary-value ${totalAlertsNow > 0 ? "danger" : ""}`}>{totalAlertsNow}</span>
        </div>
        <div className="summary-card">
          <span className="summary-label">এই রানে Error</span>
          <span className={`summary-value ${totalErrorsNow > 0 ? "danger" : ""}`}>{totalErrorsNow}</span>
        </div>
      </div>

      <section className="block">
        <div className="block-head">
          <h3>সব রাউটার একসাথে</h3>
          {lastRunAt && (
            <span className="muted small">সর্বশেষ রান: {new Date(lastRunAt).toLocaleTimeString("en-GB")}</span>
          )}
        </div>

        <div className="action-row">
          <button
            className={`btn-toggle-all ${runningAll ? "active" : ""}`}
            onClick={toggleAll}
            disabled={mtRouters.length === 0}
          >
            {runningAll ? "■ Stop All" : "▶ Start All"}
          </button>
          <button className="btn-ghost" onClick={runAllOnce} disabled={checkingNow || mtRouters.length === 0}>
            {checkingNow ? "চেক করা হচ্ছে…" : "এখন একবার Check করুন"}
          </button>
          {mtRouters.length === 0 && <span className="muted small">কোনো MikroTik রাউটার যুক্ত করা নেই।</span>}
        </div>

        {runError && <p className="error-text">{runError}</p>}

        {mtRouters.length > 0 && (
          <div className="router-grid">
            {mtRouters.map((router) => {
              const r = perRouterResults[router.id];
              const targetCount = router.targets?.length || 0;
              return (
                <button
                  key={router.id}
                  className="router-card"
                  onClick={() => onSelectRouter(router.id)}
                  title="এই রাউটারের বিস্তারিত প্যানেলে যান"
                >
                  <div className="router-card-head">
                    <span className="router-card-name">{router.name}</span>
                    <span className="router-card-host">{router.host}</span>
                  </div>

                  {!r && <p className="muted small">এখনো চেক করা হয়নি</p>}

                  {r && r.error && <p className="error-text small">{r.error}</p>}

                  {r && !r.error && (
                    <div className="router-card-body">
                      {(r.results || []).length === 0 ? (
                        <p className="muted small">কোনো target নেই</p>
                      ) : (
                        <>
                          {(() => {
                            const total = r.results.length;
                            const alertCount = r.results.filter((x) => x.alert).length;
                            const errCount = r.results.filter((x) => x.error).length;
                            const okCount = total - alertCount - errCount;
                            return (
                              <div className="router-card-stats">
                                <span className="stat-chip ok">{okCount} OK</span>
                                {alertCount > 0 && <span className="stat-chip warn">{alertCount} Alert</span>}
                                {errCount > 0 && <span className="stat-chip danger">{errCount} Error</span>}
                              </div>
                            );
                          })()}
                          {r.results
                            .filter((x) => x.alert)
                            .slice(0, 2)
                            .map((x, i) => (
                              <p className="mini-alert" key={i}>
                                {x.label}: {x.alert}
                              </p>
                            ))}
                        </>
                      )}
                    </div>
                  )}

                  <div className="router-card-foot">{targetCount} target(s)</div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="block">
        <div className="block-head">
          <h3>Alert History</h3>
          <span className="muted small">{alertsTotal} টা মোট</span>
        </div>

        {alertsError && <p className="error-text">{alertsError}</p>}

        {alerts.length === 0 && !alertsLoading && <p className="muted small">এখনো কোনো অ্যালার্ট নেই।</p>}

        <div className="alert-list">
          {alerts.map((a) => (
            <div className={`alert-row ${a.severity}`} key={a.id}>
              <span className={`alert-dot ${a.severity}`} />
              <div className="alert-main">
                <div className="alert-top">
                  <span className="alert-router">{a.routerLabel} ({a.routerHost})</span>
                  <span className="alert-time">{new Date(a.timestamp).toLocaleString("en-GB")}</span>
                </div>
                <p className="alert-msg">{a.message}</p>
              </div>
            </div>
          ))}
        </div>

        {alertsHasMore && (
          <button className="btn-ghost" onClick={() => loadAlerts(alerts.length, true)} disabled={alertsLoading}>
            {alertsLoading ? "লোড হচ্ছে…" : "আরও দেখুন (Load more)"}
          </button>
        )}
      </section>

      <style jsx>{`
        .all-mt {
          display: flex;
          flex-direction: column;
          gap: 18px;
        }
        .summary-row {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 10px;
        }
        .summary-card {
          background: var(--panel-raised);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-md);
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .summary-label {
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.05em;
          color: var(--text-faint);
        }
        .summary-value {
          font-family: var(--font-mono);
          font-size: 20px;
          font-weight: 700;
          color: var(--text-primary);
        }
        .summary-value.danger { color: var(--signal-down); }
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
        .block-head h3 {
          margin: 0;
          font-size: 13px;
          font-weight: 600;
          color: var(--text-primary);
        }
        .muted { color: var(--text-faint); font-size: 12px; }
        .muted.small { font-size: 11.5px; margin: 0; }
        .action-row {
          display: flex;
          gap: 12px;
          align-items: center;
          flex-wrap: wrap;
        }
        .btn-toggle-all {
          background: var(--mt-accent);
          color: #04140c;
          border: none;
          border-radius: var(--radius-sm);
          padding: 10px 18px;
          font-size: 13.5px;
          font-weight: 700;
          cursor: pointer;
        }
        .btn-toggle-all.active {
          background: var(--signal-down-dim);
          color: var(--signal-down);
        }
        .btn-toggle-all:disabled { opacity: 0.5; cursor: not-allowed; }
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
        .btn-ghost:disabled { opacity: 0.6; cursor: wait; }
        .error-text {
          color: var(--signal-down);
          font-size: 12.5px;
          margin: 0;
        }
        .error-text.small { font-size: 11.5px; }

        .router-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
          gap: 10px;
        }
        .router-card {
          background: var(--panel-raised);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-md);
          padding: 12px 14px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          text-align: left;
          cursor: pointer;
        }
        .router-card:hover { border-color: var(--mt-accent); }
        .router-card-head {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .router-card-name {
          font-size: 13px;
          font-weight: 700;
          color: var(--text-primary);
        }
        .router-card-host {
          font-family: var(--font-mono);
          font-size: 11px;
          color: var(--text-faint);
        }
        .router-card-body {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .router-card-stats {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }
        .stat-chip {
          font-size: 10.5px;
          padding: 2px 8px;
          border-radius: 20px;
          font-weight: 700;
        }
        .stat-chip.ok { background: var(--signal-up-dim); color: var(--signal-up); }
        .stat-chip.warn { background: var(--signal-warn-dim); color: var(--signal-warn); }
        .stat-chip.danger { background: var(--signal-down-dim); color: var(--signal-down); }
        .mini-alert {
          font-size: 11px;
          color: var(--signal-down);
          margin: 0;
          font-family: var(--font-mono);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .router-card-foot {
          font-size: 10.5px;
          color: var(--text-faint);
          border-top: 1px solid var(--hairline-soft);
          padding-top: 6px;
        }

        .alert-list {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .alert-row {
          display: flex;
          gap: 10px;
          align-items: flex-start;
          background: var(--panel-raised);
          border-radius: var(--radius-sm);
          padding: 9px 12px;
        }
        .alert-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          margin-top: 5px;
          flex-shrink: 0;
        }
        .alert-dot.down { background: var(--signal-down); }
        .alert-dot.warn { background: var(--signal-warn); }
        .alert-main {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 3px;
        }
        .alert-top {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .alert-router {
          font-size: 12px;
          font-weight: 600;
          color: var(--text-primary);
        }
        .alert-time {
          font-family: var(--font-mono);
          font-size: 10.5px;
          color: var(--text-faint);
        }
        .alert-msg {
          font-family: var(--font-mono);
          font-size: 11.5px;
          color: var(--text-muted);
          margin: 0;
        }

        @media (max-width: 760px) {
          .summary-row { grid-template-columns: repeat(2, 1fr); }
          .router-grid { grid-template-columns: 1fr; }
        }
      `}</style>
    </div>
  );
}
