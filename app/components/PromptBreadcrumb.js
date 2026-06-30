// app/components/PromptBreadcrumb.js
//
// সিগনেচার এলিমেন্ট: Junos CLI প্রম্পটের আদলে breadcrumb।
// router@LR> অথবা router@LR# — ব্যবহারকারী এখন কোথায় আছে এবং কোন মোডে
// (Operational '>' বা Configuration '#') আছে তা CLI-র ভাষায় দেখায়।
// মোড বদলাতে chevron বাটন হিসেবেই কাজ করে — ক্লিক করলে operational ↔ configuration টগল হয়।

export default function PromptBreadcrumb({ routerName, lrName, action, mode = "operational", onToggleMode }) {
  const scope = lrName && lrName !== "__default__" ? `${routerName}:${lrName}` : routerName;
  const chevron = mode === "configuration" ? "#" : ">";

  return (
    <div className="prompt-breadcrumb">
      <span className="prompt-user">operator</span>
      <span className="prompt-at">@</span>
      <span className="prompt-host">{scope || "no-router"}</span>
      {onToggleMode ? (
        <button
          type="button"
          className={`prompt-chevron toggle ${mode === "configuration" ? "config" : "oper"}`}
          onClick={onToggleMode}
          title={
            mode === "configuration"
              ? "Configuration Mode (#) — ক্লিক করে Operational Mode (>) এ ফিরুন"
              : "Operational Mode (>) — ক্লিক করে Configuration Mode (#) এ যান"
          }
        >
          {chevron}
        </button>
      ) : (
        <span className="prompt-chevron">{chevron}</span>
      )}
      {action ? <span className="prompt-action">{action}</span> : null}
      <span className="prompt-cursor" aria-hidden="true" />

      <style jsx>{`
        .prompt-breadcrumb {
          font-family: var(--font-mono);
          font-size: 13px;
          color: var(--text-muted);
          display: flex;
          align-items: center;
          gap: 2px;
          padding: 10px 16px;
          background: var(--panel-raised);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          white-space: nowrap;
          overflow-x: auto;
        }
        .prompt-user {
          color: var(--accent);
        }
        .prompt-at {
          color: var(--text-faint);
        }
        .prompt-host {
          color: var(--signal-up);
          font-weight: 600;
        }
        .prompt-chevron {
          color: var(--text-faint);
          margin: 0 8px 0 4px;
        }
        .prompt-chevron.toggle {
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: 4px;
          padding: 1px 8px;
          font-family: var(--font-mono);
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          line-height: 1.4;
        }
        .prompt-chevron.toggle.oper {
          color: var(--signal-up, #4ade80);
        }
        .prompt-chevron.toggle.config {
          color: var(--signal-warn, #f5a524);
          background: var(--signal-warn-dim, rgba(245,165,36,0.12));
          border-color: var(--signal-warn, #f5a524);
        }
        .prompt-action {
          color: var(--text-primary);
        }
        .prompt-cursor {
          width: 7px;
          height: 14px;
          background: var(--text-primary);
          margin-left: 6px;
          animation: blink 1.1s steps(1) infinite;
        }
        @keyframes blink {
          50% {
            opacity: 0;
          }
        }
      `}</style>
    </div>
  );
}
