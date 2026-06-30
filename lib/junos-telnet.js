// lib/junos-telnet.js
//
// telnet-client দিয়ে Junos রাউটারে কানেক্ট করে CLI কমান্ড পাঠায়।
// নোট: Telnet আনএনক্রিপ্টেড — পাসওয়ার্ড প্লেইনটেক্সটে যায়।
// শুধু ট্রাস্টেড/আইসোলেটেড ম্যানেজমেন্ট নেটওয়ার্কে ব্যবহার করার পরামর্শ দেওয়া উচিত।

import { Telnet } from "telnet-client";

export async function telnetExec({ host, port = 23, username, password, commands }) {
  const conn = new Telnet();

  const params = {
    host,
    port,
    shellPrompt: /[>%]\s*$/,
    loginPrompt: /login:\s*$/i,
    passwordPrompt: /password:\s*$/i,
    username,
    password,
    timeout: 15000,
    execTimeout: 20000,
    negotiationMandatory: false,
  };

  const outputs = {};

  try {
    await conn.connect(params);
    // কনফিগ মোডে থাকলে operational মোডে ফিরে আসা
    try { await conn.exec("exit configuration-mode", { timeout: 5000 }); } catch { /* ignore */ }
    await conn.exec("set cli screen-length 0", { timeout: 5000 });
    for (const cmd of commands) {
      const res = await conn.exec(cmd, { timeout: 20000 });
      outputs[cmd] = res.trim();
    }
  } finally {
    try {
      await conn.end();
    } catch {
      /* connection already closed */
    }
  }

  return outputs;
}
