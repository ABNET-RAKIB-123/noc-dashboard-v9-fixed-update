// app/components/AddRouterForm.js
"use client";

import { useState } from "react";

const JUNOS_PROTOCOL_DEFAULT_PORT = { ssh: 22, telnet: 23, snmp: 161 };
const MIKROTIK_PROTOCOL_DEFAULT_PORT = { https: 443, http: 80, api: 8728, "api-ssl": 8729 };

export default function AddRouterForm({ onAdd, onCancel }) {
  const [kind, setKind] = useState("junos"); // "junos" | "mikrotik"

  const [junosForm, setJunosForm] = useState({
    name: "",
    host: "",
    username: "",
    password: "",
    protocol: "ssh",
    port: 22,
    snmpCommunity: "public",
    telegramBotToken: "",
    telegramChatId: "",
  });

  const [mtForm, setMtForm] = useState({
    name: "",
    host: "",
    username: "",
    password: "",
    protocol: "https",
    port: 443,
    srcAddress: "",
    telegramBotToken: "",
    telegramChatId: "",
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  function updateJunos(field, value) {
    setJunosForm((f) => {
      const next = { ...f, [field]: value };
      if (field === "protocol") next.port = JUNOS_PROTOCOL_DEFAULT_PORT[value];
      return next;
    });
  }

  function updateMt(field, value) {
    setMtForm((f) => {
      const next = { ...f, [field]: value };
      if (field === "protocol") next.port = MIKROTIK_PROTOCOL_DEFAULT_PORT[value];
      return next;
    });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const payload = kind === "junos" ? { ...junosForm, kind } : { ...mtForm, kind };
      const res = await fetch("/api/routers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "রাউটার যোগ করা যায়নি।");
      onAdd(data.router);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="add-form" onSubmit={handleSubmit}>
      <h3>নতুন রাউটার যুক্ত করুন</h3>

      <label>
        রাউটারের ধরন
        <div className="kind-toggle">
          <button
            type="button"
            className={`kind-btn ${kind === "junos" ? "active" : ""}`}
            onClick={() => setKind("junos")}
          >
            Junos (Juniper)
          </button>
          <button
            type="button"
            className={`kind-btn ${kind === "mikrotik" ? "active" : ""}`}
            onClick={() => setKind("mikrotik")}
          >
            MikroTik (RouterOS)
          </button>
        </div>
      </label>

      {kind === "junos" ? (
        <>
          <label>
            নাম / লেবেল
            <input
              value={junosForm.name}
              onChange={(e) => updateJunos("name", e.target.value)}
              placeholder="যেমন: Core-Router-1"
              required
            />
          </label>

          <label>
            Host / IP
            <input
              value={junosForm.host}
              onChange={(e) => updateJunos("host", e.target.value)}
              placeholder="192.168.1.1"
              required
            />
          </label>

          <div className="row">
            <label>
              প্রোটোকল
              <select value={junosForm.protocol} onChange={(e) => updateJunos("protocol", e.target.value)}>
                <option value="ssh">SSH</option>
                <option value="telnet">Telnet</option>
                <option value="snmp">SNMP</option>
              </select>
            </label>
            <label>
              পোর্ট
              <input
                type="number"
                value={junosForm.port}
                onChange={(e) => updateJunos("port", Number(e.target.value))}
              />
            </label>
          </div>

          {junosForm.protocol !== "snmp" ? (
            <>
              <label>
                ইউজারনেম
                <input
                  value={junosForm.username}
                  onChange={(e) => updateJunos("username", e.target.value)}
                  placeholder="admin"
                  required
                />
              </label>
              <label>
                পাসওয়ার্ড
                <input
                  type="password"
                  value={junosForm.password}
                  onChange={(e) => updateJunos("password", e.target.value)}
                  required
                />
              </label>
            </>
          ) : (
            <label>
              SNMP কমিউনিটি স্ট্রিং
              <input
                value={junosForm.snmpCommunity}
                onChange={(e) => updateJunos("snmpCommunity", e.target.value)}
                placeholder="public"
              />
            </label>
          )}

          {junosForm.protocol === "telnet" && (
            <p className="hint warn">
              সতর্কতা: Telnet আনএনক্রিপ্টেড — পাসওয়ার্ড নেটওয়ার্কে প্লেইনটেক্সটে যায়। শুধু
              ট্রাস্টেড/আইসোলেটেড ম্যানেজমেন্ট নেটওয়ার্কে ব্যবহার করুন।
            </p>
          )}

          <details className="telegram-details">
            <summary>🔔 Telegram BGP Alert (ঐচ্ছিক)</summary>
            <p className="hint" style={{ marginTop: 8 }}>
              BGP পিয়ার Up/Down হলে এই bot দিয়ে Telegram-এ নোটিফিকেশন পাবেন।
            </p>
            <label>
              Telegram bot token
              <input
                value={junosForm.telegramBotToken}
                onChange={(e) => updateJunos("telegramBotToken", e.target.value)}
                placeholder="123456789:ABC..."
              />
            </label>
            <label>
              Telegram chat ID
              <input
                value={junosForm.telegramChatId}
                onChange={(e) => updateJunos("telegramChatId", e.target.value)}
                placeholder="-4526403149"
              />
            </label>
          </details>
        </>
      ) : (
        <>
          <label>
            নাম / লেবেল
            <input
              value={mtForm.name}
              onChange={(e) => updateMt("name", e.target.value)}
              placeholder="যেমন: Router-1"
              required
            />
          </label>

          <label>
            Router IP
            <input
              value={mtForm.host}
              onChange={(e) => updateMt("host", e.target.value)}
              placeholder="192.168.1.1"
              required
            />
          </label>

          <div className="row">
            <label>
              Connection type
              <select value={mtForm.protocol} onChange={(e) => updateMt("protocol", e.target.value)}>
                <option value="https">HTTPS (www-ssl, 443)</option>
                <option value="http">HTTP (www, 80)</option>
                <option value="api">API (native, 8728)</option>
                <option value="api-ssl">API-SSL (native, 8729)</option>
              </select>
            </label>
            <label>
              পোর্ট
              <input
                type="number"
                value={mtForm.port}
                onChange={(e) => updateMt("port", Number(e.target.value))}
              />
            </label>
          </div>

          <label>
            ইউজারনেম
            <input
              value={mtForm.username}
              onChange={(e) => updateMt("username", e.target.value)}
              placeholder="apiuser"
              required
            />
          </label>
          <label>
            পাসওয়ার্ড
            <input
              type="password"
              value={mtForm.password}
              onChange={(e) => updateMt("password", e.target.value)}
              required
            />
          </label>

          <label>
            Source address (ঐচ্ছিক)
            <input
              value={mtForm.srcAddress}
              onChange={(e) => updateMt("srcAddress", e.target.value)}
              placeholder="103.59.177.52"
            />
          </label>

          <details className="telegram-details">
            <summary>Telegram alert (ঐচ্ছিক)</summary>
            <label>
              Telegram bot token
              <input
                value={mtForm.telegramBotToken}
                onChange={(e) => updateMt("telegramBotToken", e.target.value)}
                placeholder="123456789:ABC..."
              />
            </label>
            <label>
              Telegram chat ID
              <input
                value={mtForm.telegramChatId}
                onChange={(e) => updateMt("telegramChatId", e.target.value)}
                placeholder="-4526403149"
              />
            </label>
          </details>

          {mtForm.protocol === "http" && (
            <p className="hint warn">
              সতর্কতা: HTTP এ credentials প্লেইনটেক্সটে যায়। শুধু ট্রাস্টেড/প্রাইভেট LAN এ ব্যবহার করুন।
            </p>
          )}
        </>
      )}

      {error && <p className="hint error">{error}</p>}

      <div className="actions">
        <button type="button" className="btn-ghost" onClick={onCancel}>
          বাতিল
        </button>
        <button type="submit" className="btn-primary" disabled={submitting}>
          {submitting ? "যুক্ত করা হচ্ছে…" : "রাউটার যুক্ত করুন"}
        </button>
      </div>

      <style jsx>{`
        .add-form {
          display: flex;
          flex-direction: column;
          gap: 12px;
          background: var(--panel);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-md);
          padding: 20px;
        }
        h3 {
          margin: 0 0 4px 0;
          font-size: 14px;
          font-weight: 600;
          color: var(--text-primary);
        }
        label {
          display: flex;
          flex-direction: column;
          gap: 6px;
          font-size: 12px;
          color: var(--text-muted);
        }
        .kind-toggle {
          display: flex;
          gap: 8px;
        }
        .kind-btn {
          flex: 1;
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-muted);
          padding: 8px 10px;
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
        }
        .kind-btn.active {
          background: var(--accent-dim);
          color: var(--accent);
          border-color: var(--accent);
        }
        .row {
          display: grid;
          grid-template-columns: 1fr 100px;
          gap: 12px;
        }
        input,
        select {
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-primary);
          padding: 8px 10px;
          font-size: 13px;
          font-family: var(--font-mono);
        }
        input:focus,
        select:focus {
          border-color: var(--accent);
        }
        .hint {
          font-size: 12px;
          margin: 0;
          line-height: 1.5;
        }
        .hint.warn {
          color: var(--signal-warn);
        }
        .hint.error {
          color: var(--signal-down);
        }
        .telegram-details {
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          padding: 8px 10px;
        }
        .telegram-details summary {
          cursor: pointer;
          font-size: 12px;
          color: var(--text-muted);
          font-weight: 600;
        }
        .telegram-details label {
          margin-top: 10px;
        }
        .actions {
          display: flex;
          justify-content: flex-end;
          gap: 8px;
          margin-top: 4px;
        }
        .btn-ghost,
        .btn-primary {
          border-radius: var(--radius-sm);
          padding: 8px 16px;
          font-size: 13px;
          font-weight: 500;
          border: 1px solid var(--hairline);
        }
        .btn-ghost {
          background: transparent;
          color: var(--text-muted);
        }
        .btn-primary {
          background: var(--accent);
          color: #0e1116;
          border-color: var(--accent);
        }
        .btn-primary:disabled {
          opacity: 0.6;
          cursor: wait;
        }
      `}</style>
    </form>
  );
}
