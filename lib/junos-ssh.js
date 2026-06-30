// lib/junos-ssh.js
//
// ssh2 দিয়ে Junos রাউটারে কানেক্ট করে CLI কমান্ড পাঠায় এবং
// raw text আউটপুট রিটার্ন করে।
//
// আগের ভার্সনে কমান্ড শেষ হওয়ার সময় বোঝা হতো "শেষ লাইনে prompt (>,%,#) আছে কিনা"
// দেখে — কিন্তু বাস্তব রাউটারে pagination ("---(more)---"), ব্যানার, ধীরভাবে/চাঙ্কড হয়ে
// আসা আউটপুট, prompt-এর সাথে hostname/path মেশানো থাকার কারণে এই detection ভুল হয়ে
// ফাঁকা ("result": "") আউটপুট বা পুরো সংযোগ টাইমআউট হয়ে যেতে পারে।
//
// এখন তার বদলে "sentinel" পদ্ধতি ব্যবহার হচ্ছে: প্রতিটা কমান্ডের পরে একটা ইউনিক
// র‍্যান্ডম টেক্সট আলাদা লাইনে পাঠানো হয়। Junos CLI এই টেক্সটটাকে চিনবে না, তাই
// "unknown command: <সেই টেক্সট>" লিখে ফিরতি প্রম্পটে চলে আসবে — এবং সেই টেক্সট
// স্ট্রিমে দেখা গেলেই বোঝা যাবে আগের কমান্ডের আউটপুট সম্পূর্ণ এসে গেছে। prompt-এর
// ফরম্যাট, hostname, mode (>,%,#) যাই হোক না কেন — এই পদ্ধতি কাজ করবে।
//
// একটাই data-listener পুরো সেশনে সক্রিয় থাকে; ধাপগুলো (setup কমান্ড বনাম আসল
// কমান্ড) একটা সাধারণ FIFO queue দিয়ে সিকোয়েন্সিয়ালি চালানো হয়, যাতে একসাথে দুটো
// listener বা race condition তৈরি না হয়।

import { Client } from "ssh2";

function makeSentinel() {
  return `__JUNOS_DONE_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}__`;
}

function debugLog(...args) {
  if (process.env.JUNOS_DEBUG) {
    console.log("[junos-ssh]", ...args);
  }
}

// raw buffer থেকে sentinel-এর আগের অংশটুকু বের করে কমান্ড-ইকো ও pagination noise
// সরিয়ে পরিষ্কার আউটপুট তৈরি করে।
function cleanupOutput(rawBuffer, cmd, sentinel) {
  let text = rawBuffer;
  if (sentinel) {
    const idx = text.indexOf(sentinel);
    if (idx !== -1) text = text.slice(0, idx);
  }
  const cmdEcho = cmd.trim();
  const lines = text.replace(/\r/g, "").split("\n");
  const out = [];
  let skippingLead = true;
  for (const line of lines) {
    const trimmed = line.trim();
    if (skippingLead) {
      if (trimmed === "" || trimmed === cmdEcho) continue;
      skippingLead = false;
    }
    if (/^---\(more.*\)---$/i.test(trimmed)) continue; // pager artifact-এর সেফটি-নেট
    // setup কমান্ড (exit configuration-mode) ব্যর্থ হলে Junos "^ unknown command." বা
    // "error: not in configuration mode" লেখে — এই লাইনগুলো সরিয়ে দেওয়া হচ্ছে।
    if (/^\^\s*$/.test(trimmed)) continue;                             // একা ^ লাইন
    if (/^unknown command/i.test(trimmed)) continue;                    // unknown command.
    if (/^error:\s*not in configuration mode/i.test(trimmed)) continue; // config mode error
    out.push(line);
  }
  return out.join("\n").trim();
}

export function sshExec({ host, port = 22, username, password, commands, perCommandTimeoutMs = 25000 }) {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    const outputs = {};
    let settled = false;
    let stream = null;
    let buffer = "";
    let perCmdTimer = null;
    let sentinelIdleTimer = null;
    let initialPromptSeen = false;

    // queue-এ প্রতিটা আইটেম: { cmd, isSetup, sentinel }
    // "exit configuration-mode" — রাউটার যদি [edit] কনফিগ মোডে থাকে তাহলে
    // operational মোডে ফিরিয়ে আনে। operational মোডে এই কমান্ড দিলে Junos
    // "error: not in configuration mode" বলে কিন্তু পরের কমান্ড স্বাভাবিকভাবে চলে।
    const setupCommands = [
      "exit configuration-mode",
      "set cli screen-length 0",
      "set cli screen-width 0",
    ];
    const queue = [
      ...setupCommands.map((cmd) => ({ cmd, isSetup: true })),
      ...commands.map((cmd) => ({ cmd, isSetup: false })),
    ];
    let qIndex = -1;
    let current = null;

    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      clearTimeout(sessionHardLimit);
      if (perCmdTimer) clearTimeout(perCmdTimer);
      if (sentinelIdleTimer) clearTimeout(sentinelIdleTimer);
      if (sentinelMaxTimer) clearTimeout(sentinelMaxTimer);
      try {
        if (stream) stream.end();
      } catch {
        /* ignore */
      }
      try {
        conn.end();
      } catch {
        /* ignore */
      }
      fn(arg);
    };

    const sessionHardLimit = setTimeout(() => {
      finish(reject, new Error("SSH session টাইমআউট (মোট সর্বোচ্চ সময় পার হয়েছে)"));
    }, Math.max(45000, queue.length * perCommandTimeoutMs + 20000));

    const armPerCommandTimeout = () => {
      if (perCmdTimer) clearTimeout(perCmdTimer);
      perCmdTimer = setTimeout(() => {
        debugLog(`কমান্ড "${current.cmd}" এর জবাব ${perCommandTimeoutMs}ms-এর মধ্যে সম্পূর্ণ আসেনি।`);
        debugLog("এই মুহূর্তের RAW BUFFER:\n" + buffer + "\n[/RAW BUFFER]");
        if (sentinelIdleTimer) clearTimeout(sentinelIdleTimer);
        if (!current.isSetup) {
          outputs[current.cmd] = cleanupOutput(buffer, current.cmd, null);
        }
        advance();
      }, perCommandTimeoutMs);
    };

    const advance = () => {
      if (sentinelMaxTimer) { clearTimeout(sentinelMaxTimer); sentinelMaxTimer = null; }
      buffer = "";
      qIndex += 1;
      if (qIndex >= queue.length) {
        finish(resolve, outputs);
        return;
      }
      current = queue[qIndex];
      current.sentinel = makeSentinel();
      current.sentinelSent = false;
      armPerCommandTimeout();
      debugLog(`পাঠানো হচ্ছে${current.isSetup ? " (setup)" : ""}: "${current.cmd}"`);
      stream.write(current.cmd + "\n");
      armSentinelIdleTimer();
    };

    // কমান্ড পাঠানোর পর সাথে সাথে sentinel না পাঠিয়ে, ডেটা স্ট্রিম থেমে যাওয়া
    // (idle gap) পর্যন্ত অপেক্ষা করা হয় — তারপর sentinel পাঠানো হয়। এটা জরুরি
    // কারণ "ping ... count 5"-এর মতো কমান্ড কয়েক সেকেন্ড ধরে আউটপুট স্ট্রিম করে;
    // সাথে সাথে sentinel পাঠালে সেটা চলমান কমান্ডের মাঝখানে কীবোর্ড ইনপুট হিসেবে
    // চলে যায় এবং Junos তা ঠিকভাবে প্রসেস করে না — ফলে ফাঁকা আউটপুট বা মিসম্যাচড
    // sentinel detection হয়। ৬০০ms কোনো নতুন ডেটা না এলে কমান্ড "থেমে গেছে" ধরে
    // নিয়ে sentinel পাঠানো হয়।
        // SENTINEL_IDLE_MS: কমান্ডের পরে এতটুকু সময় কোনো নতুন ডেটা না এলে sentinel পাঠানো হয়।
    // rapid ping-এ !!!!!! একটানা আসে, কোনো gap হয় না।
    // তাই sentinelMaxWaitMs দিয়ে একটা hard cap রাখা হয়েছে:
    // perCommandTimeoutMs-এর ৮০% পার হলে জোর করে sentinel পাঠানো হবে।
    const SENTINEL_IDLE_MS = 800;
    let sentinelMaxTimer = null;

    const armSentinelIdleTimer = () => {
      if (sentinelIdleTimer) clearTimeout(sentinelIdleTimer);
      sentinelIdleTimer = setTimeout(() => {
        if (settled || !current || current.sentinelSent) return;
        current.sentinelSent = true;
        if (sentinelMaxTimer) { clearTimeout(sentinelMaxTimer); sentinelMaxTimer = null; }
        debugLog(`idle গ্যাপ পাওয়া গেছে, sentinel পাঠানো হচ্ছে: "${current.cmd}"`);
        stream.write(current.sentinel + "\n");
      }, SENTINEL_IDLE_MS);

      // hard cap: perCommandTimeoutMs-এর 80% পার হলে জোর করে sentinel পাঠানো হবে
      // (rapid ping বা অন্য long-running কমান্ডের জন্য)
      if (!sentinelMaxTimer && current && !current.sentinelSent) {
        const hardCapMs = Math.max(3000, perCommandTimeoutMs * 0.8);
        sentinelMaxTimer = setTimeout(() => {
          if (settled || !current || current.sentinelSent) return;
          current.sentinelSent = true;
          if (sentinelIdleTimer) { clearTimeout(sentinelIdleTimer); sentinelIdleTimer = null; }
          debugLog(`hard cap পার, জোর করে sentinel পাঠানো হচ্ছে: "${current.cmd}"`);
          stream.write(current.sentinel + "\n");
        }, hardCapMs);
      }
    };

    conn
      .on("ready", () => {
        conn.shell({ term: "vt100", cols: 200, rows: 50 }, (err, str) => {
          if (err) return finish(reject, err);
          stream = str;
          stream.setWindow(50, 200, 480, 1600);

          stream.on("data", (data) => {
            buffer += data.toString();

            if (qIndex === -1) {
              // initial login banner/prompt-এর জন্য অপেক্ষা — কিছু ডেটা এলেই শুরু করা হবে।
              if (!initialPromptSeen) {
                initialPromptSeen = true;
                // ব্যানার সম্পূর্ণ আসার জন্য সামান্য সময় দিয়ে তারপর প্রথম (setup) কমান্ড পাঠানো হচ্ছে।
                setTimeout(() => {
                  if (!settled) advance();
                }, 800);
              }
              return;
            }

            if (!current) return;

            // sentinel এখনো পাঠানো না হলে, প্রতিটা নতুন ডেটা-চাঙ্কে idle টাইমার রিসেট
            // করা হয় — কমান্ড এখনো আউটপুট স্ট্রিম করছে, তাই অপেক্ষা চলবে।
            if (!current.sentinelSent) {
              armSentinelIdleTimer();
              return;
            }

            const idx = buffer.indexOf(current.sentinel);
            if (idx === -1) return;

            if (sentinelIdleTimer) clearTimeout(sentinelIdleTimer);
            if (perCmdTimer) clearTimeout(perCmdTimer);
            if (!current.isSetup) {
              const cleaned = cleanupOutput(buffer, current.cmd, current.sentinel);
              debugLog(`কমান্ড "${current.cmd}" সম্পন্ন | আউটপুট দৈর্ঘ্য: ${cleaned.length}`);
              debugLog("RAW BUFFER:\n" + buffer + "\n[/RAW BUFFER]");
              outputs[current.cmd] = cleaned;
            } else {
              debugLog(`setup কমান্ড "${current.cmd}" সম্পন্ন।`);
            }
            advance();
          });

          // গুরুত্বপূর্ণ: stream-এ error listener না থাকলে Node.js EventEmitter
          // "error" ইভেন্টে uncaught exception ছোঁড়ে, যা পুরো Next.js dev সার্ভার
          // প্রসেসটাকেই ক্র্যাশ/রিস্টার্ট করে দেয়। তখন ব্রাউজারে কোনো clean error
          // body আসে না — বরং DevTools-এ "Timed out while waiting for handshake"
          // এবং Network ট্যাবে 502 Bad Gateway দেখা যায় (যেহেতু সার্ভারটাই আর
          // চলছে না)। এই হ্যান্ডলারটা সেই uncaught exception ঠেকিয়ে পরিষ্কারভাবে
          // reject করে।
          stream.on("error", (err) => {
            debugLog("stream error:", err && err.message);
            finish(reject, err instanceof Error ? err : new Error(String(err)));
          });

          stream.stderr.on("data", () => {
            /* stderr noise উপেক্ষা করা হলো */
          });

          // stream.stderr-এও error listener দরকার — নাহলে সেখানেও uncaught
          // exception হয়ে প্রসেস ক্র্যাশ করতে পারে।
          stream.stderr.on("error", () => {
            /* stderr error উপেক্ষা করা হলো — মূল stream-এর error/close যথেষ্ট */
          });

          stream.on("close", () => {
            if (!settled) finish(resolve, outputs);
          });

          // কিছু ডিভাইস শুরুতে কোনো ব্যানার/ডেটা না পাঠালে সেফটি-নেট — ৩ সেকেন্ড পরেও
          // qIndex === -1 থাকলে নিজে থেকেই প্রথম কমান্ড পাঠানো শুরু হবে।
          setTimeout(() => {
            if (!settled && qIndex === -1 && !initialPromptSeen) {
              initialPromptSeen = true;
              advance();
            }
          }, 3000);
        });
      })
      .on("error", (err) => {
        finish(reject, err);
      })
      .connect({
        host,
        port,
        username,
        password,
        readyTimeout: 20000,
        // ssh2 v1.x ডিফল্টভাবে নিরাপত্তার কারণে অনেক পুরনো/legacy ক্রিপ্টো
        // algorithm বাদ দিয়ে রাখে। Junos ডিভাইস (বিশেষত পুরনো ভার্সন) প্রায়ই
        // ssh-rsa host key, CBC/CTR cipher, ও hmac-sha1 অফার করে — এগুলো
        // ssh2-এর ডিফল্ট তালিকায় না থাকলে handshake "Host accepted (verified)"
        // ধাপ পার হয়েও আটকে থেকে "Timed out while waiting for handshake" ছোঁড়ে,
        // যদিও সাধারণ SSH ক্লায়েন্ট (PuTTY/OpenSSH) ঠিকই কানেক্ট করতে পারে —
        // কারণ ওরা সবসময় এই legacy algorithm-গুলো সাপোর্ট করে।
        algorithms: {
          kex: [
            "diffie-hellman-group14-sha256",
            "diffie-hellman-group14-sha1",
            "diffie-hellman-group1-sha1",
            "diffie-hellman-group-exchange-sha256",
            "diffie-hellman-group-exchange-sha1",
            "ecdh-sha2-nistp256",
            "ecdh-sha2-nistp384",
            "ecdh-sha2-nistp521",
          ],
          serverHostKey: [
            "ssh-rsa",
            "rsa-sha2-256",
            "rsa-sha2-512",
            "ecdsa-sha2-nistp256",
            "ecdsa-sha2-nistp384",
            "ecdsa-sha2-nistp521",
            "ssh-ed25519",
            "ssh-dss",
          ],
          cipher: [
            "aes128-ctr",
            "aes192-ctr",
            "aes256-ctr",
            "aes128-cbc",
            "aes192-cbc",
            "aes256-cbc",
            "aes128-gcm",
            "aes128-gcm@openssh.com",
            "aes256-gcm",
            "aes256-gcm@openssh.com",
            "3des-cbc",
          ],
          hmac: [
            "hmac-sha2-256",
            "hmac-sha2-512",
            "hmac-sha1",
            "hmac-sha1-96",
          ],
        },
        // JUNOS_DEBUG=1 চালু থাকলে ssh2-এর নিজস্ব handshake-লেভেল ডিবাগ লগও
        // দেখা যাবে (KEX negotiation, host key, ইত্যাদি) — ঠিক কোন algorithm
        // মিসম্যাচ হচ্ছে তা ধরতে এটা সবচেয়ে কার্যকর।
        debug: process.env.JUNOS_DEBUG ? (msg) => debugLog("[ssh2]", msg) : undefined,
      });
  });
}
