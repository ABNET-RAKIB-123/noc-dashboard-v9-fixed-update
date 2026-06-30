// app/components/RouterRail.js
"use client";

import { useState } from "react";
import StatusDot from "./StatusDot";

const JUNOS_PROTOCOL_LABEL = { ssh: "SSH", telnet: "Telnet", snmp: "SNMP" };
const JUNOS_PROTOCOLS = ["ssh", "telnet", "snmp"];
const MT_PROTOCOL_LABEL = { https: "HTTPS", http: "HTTP", api: "API", "api-ssl": "API-SSL" };
const MT_PROTOCOLS = ["https", "http", "api", "api-ssl"];

export default function RouterRail({
  routers,
  selected,
  onSelect,
  onDiscover,
  onDelete,
  onEdit,
  onShowAddForm,
}) {
  const [discovering, setDiscovering] = useState(null);
  const [editingRouter, setEditingRouter] = useState(null); // router object
  const [editForm, setEditForm] = useState({});
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState(null); // routerId

  async function handleDiscover(routerId) {
    setDiscovering(routerId);
    await onDiscover(routerId);
    setDiscovering(null);
  }

  function openEdit(router) {
    setEditingRouter(router);
    if (router.kind === "mikrotik") {
      setEditForm({
        name: router.name,
        host: router.host,
        port: router.port || "",
        protocol: router.protocol,
        username: router.username || "",
        password: "",
        srcAddress: router.srcAddress || "",
        telegramBotToken: "",
        telegramChatId: router.telegramChatId || "",
      });
    } else {
      setEditForm({
        name: router.name,
        host: router.host,
        port: router.port || "",
        protocol: router.protocol,
        username: router.username || "",
        password: "",
        snmpCommunity: router.snmpCommunity || "",
        telegramBotToken: "",
        telegramChatId: router.telegramChatId || "",
      });
    }
    setEditError("");
  }

  async function saveEdit() {
    setEditSaving(true);
    setEditError("");
    try {
      const patch = { ...editForm };
      // password ফাঁকা থাকলে patch থেকে বাদ দেওয়া হয় (পুরনো password অপরিবর্তিত থাকে)
      if (!patch.password) delete patch.password;
      // port ফাঁকা থাকলে বাদ দেওয়া হয়
      if (!patch.port) delete patch.port;
      // telegramBotToken: সবসময় পাঠানো হয় — ফাঁকা হলে "" পাঠাবে (token clear হবে),
      // নতুন token দিলে সেটা save হবে। আগে delete করার কারণে token save হচ্ছিল না।
      await onEdit(editingRouter.id, patch);
      setEditingRouter(null);
    } catch (err) {
      setEditError(err.message || "সেভ করতে সমস্যা হয়েছে।");
    } finally {
      setEditSaving(false);
    }
  }

  function confirmDelete(routerId) {
    setDeleteConfirm(routerId);
  }

  function doDelete(routerId) {
    onDelete(routerId);
    setDeleteConfirm(null);
  }

  const junosRouters = routers.filter((r) => r.kind !== "mikrotik");
  const mtRouters = routers.filter((r) => r.kind === "mikrotik");

  return (
    <div className="rail">
      <div className="rail-header">
        <span className="rail-title">রাউটার</span>
        <button className="btn-add" onClick={onShowAddForm} title="নতুন রাউটার যুক্ত করুন">+</button>
      </div>

      {routers.length === 0 && (
        <p className="empty-hint">কোনো রাউটার যুক্ত নেই। "+" চেপে একটি যুক্ত করুন।</p>
      )}

      {mtRouters.length > 0 && (
        <div className="group">
          <p className="group-title">MikroTik</p>

          <button
            className={`all-mt-item ${selected?.routerId === "__all_mikrotik__" ? "active" : ""}`}
            onClick={() => onSelect({ routerId: "__all_mikrotik__", lrName: null })}
          >
            <span className="all-mt-icon">⊞</span>
            <span>সব MikroTik (একসাথে)</span>
            <span className="all-mt-count">{mtRouters.length}</span>
          </button>

          <div className="router-list">
            {mtRouters.map((router) => {
              const isSelected = selected?.routerId === router.id;
              return (
                <div key={router.id} className="router-block">
                  <button
                    className={`router-item ${isSelected ? "active" : ""}`}
                    onClick={() => onSelect({ routerId: router.id, lrName: null })}
                  >
                    <StatusDot status="unknown" />
                    <span className="router-name">{router.name}</span>
                    <span className="router-proto mt">{MT_PROTOCOL_LABEL[router.protocol]}</span>
                  </button>
                  <div className="router-meta">{router.host}</div>

                  <div className="lr-section">
                    <div className="lr-actions">
                      <button className="link-btn edit" onClick={() => openEdit(router)}>
                        সম্পাদনা
                      </button>
                      {deleteConfirm === router.id ? (
                        <span className="delete-confirm">
                          নিশ্চিত?&nbsp;
                          <button className="link-btn danger" onClick={() => doDelete(router.id)}>হ্যাঁ</button>
                          &nbsp;/&nbsp;
                          <button className="link-btn" onClick={() => setDeleteConfirm(null)}>না</button>
                        </span>
                      ) : (
                        <button className="link-btn danger" onClick={() => confirmDelete(router.id)}>
                          মুছুন
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {junosRouters.length > 0 && (
        <div className="group">
          <p className="group-title">Junos</p>
          <div className="router-list">
            {junosRouters.map((router) => {
              const isSelected = selected?.routerId === router.id && !selected?.lrName;
              return (
                <div key={router.id} className="router-block">
                  <button
                    className={`router-item ${isSelected ? "active" : ""}`}
                    onClick={() => onSelect({ routerId: router.id, lrName: null })}
                  >
                    <StatusDot status="unknown" />
                    <span className="router-name">{router.name}</span>
                    <span className="router-proto">{JUNOS_PROTOCOL_LABEL[router.protocol]}</span>
                  </button>
                  <div className="router-meta">{router.host}</div>

                  <div className="lr-section">
                    {router.logicalRouters?.length > 0 ? (
                      <ul className="lr-list">
                        {router.logicalRouters.map((lr) => {
                          const lrActive = selected?.routerId === router.id && selected?.lrName === lr;
                          return (
                            <li key={lr}>
                              <button
                                className={`lr-item ${lrActive ? "active" : ""}`}
                                onClick={() => onSelect({ routerId: router.id, lrName: lr })}
                              >
                                <span className="lr-branch">└</span>
                                {lr}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="lr-empty">এখনো Logical Router খুঁজে দেখা হয়নি</p>
                    )}

                    <div className="lr-actions">
                      <button
                        className="link-btn"
                        onClick={() => handleDiscover(router.id)}
                        disabled={discovering === router.id || router.protocol === "snmp"}
                        title={router.protocol === "snmp" ? "SNMP দিয়ে LR ডিসকভারি সম্ভব নয়" : "Logical Router খুঁজুন"}
                      >
                        {discovering === router.id ? "খোঁজা হচ্ছে…" : "LR খুঁজুন"}
                      </button>

                      <button className="link-btn edit" onClick={() => openEdit(router)}>
                        সম্পাদনা
                      </button>

                      {deleteConfirm === router.id ? (
                        <span className="delete-confirm">
                          নিশ্চিত?&nbsp;
                          <button className="link-btn danger" onClick={() => doDelete(router.id)}>হ্যাঁ</button>
                          &nbsp;/&nbsp;
                          <button className="link-btn" onClick={() => setDeleteConfirm(null)}>না</button>
                        </span>
                      ) : (
                        <button className="link-btn danger" onClick={() => confirmDelete(router.id)}>
                          মুছুন
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ─── Edit Modal ─── */}
      {editingRouter && (
        <div className="modal-backdrop" onClick={() => setEditingRouter(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span className="modal-title">
                রাউটার সম্পাদনা — {editingRouter.kind === "mikrotik" ? "MikroTik" : "Junos"}
              </span>
              <button className="modal-close" onClick={() => setEditingRouter(null)}>✕</button>
            </div>

            <div className="modal-body">
              <label>
                নাম
                <input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
              </label>
              <label>
                হোস্ট / IP
                <input value={editForm.host} onChange={(e) => setEditForm({ ...editForm, host: e.target.value })} />
              </label>
              <label>
                পোর্ট (ঐচ্ছিক)
                <input
                  type="number"
                  value={editForm.port}
                  onChange={(e) => setEditForm({ ...editForm, port: e.target.value })}
                  placeholder="ডিফল্ট পোর্ট ব্যবহৃত হবে"
                />
              </label>
              <label>
                প্রোটোকল
                <select value={editForm.protocol} onChange={(e) => setEditForm({ ...editForm, protocol: e.target.value })}>
                  {(editingRouter.kind === "mikrotik" ? MT_PROTOCOLS : JUNOS_PROTOCOLS).map((p) => (
                    <option key={p} value={p}>
                      {editingRouter.kind === "mikrotik" ? MT_PROTOCOL_LABEL[p] : JUNOS_PROTOCOL_LABEL[p]}
                    </option>
                  ))}
                </select>
              </label>

              {editingRouter.kind === "mikrotik" ? (
                <>
                  <label>
                    ইউজারনেম
                    <input value={editForm.username} onChange={(e) => setEditForm({ ...editForm, username: e.target.value })} />
                  </label>
                  <label>
                    পাসওয়ার্ড
                    <input
                      type="password"
                      value={editForm.password}
                      onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                      placeholder="না বদলালে ফাঁকা রাখুন"
                    />
                  </label>
                  <label>
                    Source address
                    <input value={editForm.srcAddress} onChange={(e) => setEditForm({ ...editForm, srcAddress: e.target.value })} />
                  </label>
                  <label>
                    Telegram bot token
                    <input
                      value={editForm.telegramBotToken}
                      onChange={(e) => setEditForm({ ...editForm, telegramBotToken: e.target.value })}
                      placeholder="না বদলালে ফাঁকা রাখুন"
                    />
                  </label>
                  <label>
                    Telegram chat ID
                    <input value={editForm.telegramChatId} onChange={(e) => setEditForm({ ...editForm, telegramChatId: e.target.value })} />
                  </label>
                </>
              ) : (
                <>
                  {editForm.protocol !== "snmp" && (
                    <>
                      <label>
                        ইউজারনেম
                        <input value={editForm.username} onChange={(e) => setEditForm({ ...editForm, username: e.target.value })} />
                      </label>
                      <label>
                        পাসওয়ার্ড
                        <input
                          type="password"
                          value={editForm.password}
                          onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                          placeholder="না বদলালে ফাঁকা রাখুন"
                        />
                      </label>
                    </>
                  )}
                  {editForm.protocol === "snmp" && (
                    <label>
                      Community String
                      <input value={editForm.snmpCommunity} onChange={(e) => setEditForm({ ...editForm, snmpCommunity: e.target.value })} />
                    </label>
                  )}
                  <div className="modal-section-title">🔔 Telegram BGP Alert</div>
                  <label>
                    Telegram bot token
                    <input
                      value={editForm.telegramBotToken}
                      onChange={(e) => setEditForm({ ...editForm, telegramBotToken: e.target.value })}
                      placeholder="না বদলালে ফাঁকা রাখুন"
                    />
                  </label>
                  <label>
                    Telegram chat ID
                    <input
                      value={editForm.telegramChatId}
                      onChange={(e) => setEditForm({ ...editForm, telegramChatId: e.target.value })}
                      placeholder="-4526403149"
                    />
                  </label>
                </>
              )}

              {editError && <p className="modal-error">{editError}</p>}
            </div>

            <div className="modal-footer">
              <button className="btn-cancel" onClick={() => setEditingRouter(null)}>বাতিল</button>
              <button className="btn-save" onClick={saveEdit} disabled={editSaving}>
                {editSaving ? "সেভ হচ্ছে…" : "সেভ করুন"}
              </button>
            </div>
          </div>
        </div>
      )}

      <style jsx>{`
        .rail {
          display: flex;
          flex-direction: column;
          gap: 14px;
          height: 100%;
          overflow-y: auto;
        }
        .rail-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 0 4px 8px 4px;
          border-bottom: 1px solid var(--hairline);
        }
        .rail-title {
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: var(--text-faint);
          font-weight: 600;
        }
        .btn-add {
          background: var(--accent-dim);
          color: var(--accent);
          border: none;
          border-radius: var(--radius-sm);
          width: 22px;
          height: 22px;
          font-size: 16px;
          line-height: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
        }
        .empty-hint {
          font-size: 12px;
          color: var(--text-faint);
          padding: 8px 4px;
        }
        .group {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .group-title {
          margin: 0;
          padding: 0 4px;
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: var(--text-faint);
          font-weight: 700;
        }
        .all-mt-item {
          display: flex;
          align-items: center;
          gap: 8px;
          width: 100%;
          background: var(--mt-accent-dim);
          border: 1px solid transparent;
          color: var(--mt-accent);
          padding: 8px 9px;
          border-radius: var(--radius-sm);
          font-size: 12.5px;
          font-weight: 600;
          text-align: left;
          cursor: pointer;
        }
        .all-mt-item:hover { border-color: var(--mt-accent); }
        .all-mt-item.active {
          border-color: var(--mt-accent);
          background: var(--mt-accent-dim);
        }
        .all-mt-icon { font-size: 13px; }
        .all-mt-item span:nth-child(2) { flex: 1; }
        .all-mt-count {
          font-family: var(--font-mono);
          font-size: 10.5px;
          background: var(--panel);
          padding: 1px 7px;
          border-radius: 10px;
        }
        .router-list {
          display: flex;
          flex-direction: column;
          gap: 14px;
        }
        .router-block {
          display: flex;
          flex-direction: column;
        }
        .router-item {
          display: flex;
          align-items: center;
          gap: 8px;
          width: 100%;
          background: transparent;
          border: none;
          color: var(--text-primary);
          padding: 7px 8px;
          border-radius: var(--radius-sm);
          font-size: 13px;
          font-weight: 500;
          text-align: left;
          cursor: pointer;
        }
        .router-item:hover { background: var(--panel-raised); }
        .router-item.active { background: var(--accent-dim); }
        .router-name {
          flex: 1;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .router-proto {
          font-family: var(--font-mono);
          font-size: 10px;
          color: var(--text-faint);
          border: 1px solid var(--hairline);
          padding: 1px 5px;
          border-radius: 3px;
        }
        .router-proto.mt {
          color: var(--mt-accent, #19c37d);
          border-color: var(--mt-accent, #19c37d);
        }
        .router-meta {
          font-family: var(--font-mono);
          font-size: 11px;
          color: var(--text-faint);
          padding: 0 8px 4px 30px;
        }
        .lr-section { padding-left: 18px; }
        .lr-list {
          list-style: none;
          margin: 0;
          padding: 0;
          display: flex;
          flex-direction: column;
        }
        .lr-item {
          display: flex;
          align-items: center;
          gap: 6px;
          width: 100%;
          background: transparent;
          border: none;
          color: var(--text-muted);
          padding: 5px 8px;
          border-radius: var(--radius-sm);
          font-size: 12.5px;
          font-family: var(--font-mono);
          text-align: left;
          cursor: pointer;
        }
        .lr-item:hover { background: var(--panel-raised); color: var(--text-primary); }
        .lr-item.active { background: var(--accent-dim); color: var(--accent); }
        .lr-branch { color: var(--text-faint); }
        .lr-empty {
          font-size: 11.5px;
          color: var(--text-faint);
          padding: 4px 8px;
          margin: 0;
        }
        .lr-actions {
          display: flex;
          gap: 10px;
          padding: 4px 8px 0 8px;
          flex-wrap: wrap;
          align-items: center;
        }
        .link-btn {
          background: none;
          border: none;
          color: var(--accent);
          font-size: 11.5px;
          padding: 0;
          cursor: pointer;
        }
        .link-btn:disabled { color: var(--text-faint); cursor: not-allowed; }
        .link-btn.danger { color: var(--signal-down); }
        .link-btn.edit { color: var(--text-muted); }
        .link-btn.edit:hover { color: var(--text-primary); }
        .delete-confirm {
          font-size: 11.5px;
          color: var(--signal-down);
          display: flex;
          align-items: center;
          gap: 2px;
        }

        /* ─── Modal ─── */
        .modal-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(0,0,0,0.55);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 100;
        }
        .modal {
          background: var(--panel);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-md);
          width: 380px;
          max-width: 95vw;
          max-height: 90vh;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          box-shadow: 0 8px 32px rgba(0,0,0,0.4);
        }
        .modal-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 16px 20px 12px;
          border-bottom: 1px solid var(--hairline);
        }
        .modal-title {
          font-size: 14px;
          font-weight: 600;
          color: var(--text-primary);
        }
        .modal-close {
          background: none;
          border: none;
          color: var(--text-faint);
          font-size: 15px;
          cursor: pointer;
          padding: 2px 6px;
        }
        .modal-close:hover { color: var(--text-primary); }
        .modal-body {
          padding: 16px 20px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .modal-body label {
          display: flex;
          flex-direction: column;
          gap: 5px;
          font-size: 12px;
          color: var(--text-muted);
        }
        .modal-body input,
        .modal-body select {
          background: var(--bg);
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-primary);
          padding: 7px 10px;
          font-size: 13px;
          font-family: var(--font-mono);
          width: 100%;
        }
        .modal-body select {
          font-family: inherit;
        }
        .modal-error {
          font-size: 12px;
          color: var(--signal-down);
          margin: 0;
          padding: 6px 10px;
          background: var(--signal-down-dim);
          border-radius: var(--radius-sm);
        }
        .modal-section-title {
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: var(--text-faint);
          margin-top: 4px;
          padding-top: 10px;
          border-top: 1px solid var(--hairline);
        }
        .modal-footer {
          display: flex;
          justify-content: flex-end;
          gap: 10px;
          padding: 12px 20px 16px;
          border-top: 1px solid var(--hairline);
        }
        .btn-cancel {
          background: none;
          border: 1px solid var(--hairline);
          border-radius: var(--radius-sm);
          color: var(--text-muted);
          padding: 7px 16px;
          font-size: 13px;
          cursor: pointer;
        }
        .btn-save {
          background: var(--accent);
          border: none;
          border-radius: var(--radius-sm);
          color: #0e1116;
          padding: 7px 18px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }
        .btn-save:disabled { opacity: 0.6; cursor: wait; }
      `}</style>
    </div>
  );
}
