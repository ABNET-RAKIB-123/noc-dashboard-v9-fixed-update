// app/components/StatusDot.js

export default function StatusDot({ status }) {
  // status: "up" | "down" | "warn" | "unknown"
  const colorVar =
    status === "up"
      ? "var(--signal-up)"
      : status === "down"
      ? "var(--signal-down)"
      : status === "warn"
      ? "var(--signal-warn)"
      : "var(--text-faint)";

  return (
    <span className="status-dot" style={{ background: colorVar }}>
      <style jsx>{`
        .status-dot {
          display: inline-block;
          width: 8px;
          height: 8px;
          border-radius: 50%;
          flex-shrink: 0;
        }
      `}</style>
    </span>
  );
}
