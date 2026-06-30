// lib/junos-client.js
//
// রাউটারের প্রোটোকল (ssh / telnet / snmp) যাই হোক, এই মডিউল একই
// ফাংশন-সিগনেচার দিয়ে ফলাফল ফেরায়, যাতে API রুটগুলো প্রোটোকল নিয়ে
// মাথা না ঘামিয়ে শুধু একটা কনসিস্টেন্ট রেজাল্ট পায়।

import { sshExec } from "./junos-ssh";
import { telnetExec } from "./junos-telnet";
import { snmpInterfaces } from "./junos-snmp";

// terse আউটপুট থেকে একটি interface-এর IP/prefix parse করা
// "ae1.203   up  up  inet  10.111.3.5/30" → { myIp: "10.111.3.5", prefix: 30, otherEnd: "10.111.3.6" }
function parseTerseIp(terseText, ifName) {
  const lines = terseText.split("\n");
  for (const line of lines) {
    // inet লাইন খোঁজা যেখানে x.x.x.x/xx আছে
    const m = line.match(/inet\s+(\d+\.\d+\.\d+\.\d+)\/(\d+)/);
    if (!m) continue;
    const myIp = m[1];
    const prefix = parseInt(m[2], 10);
    // /30 বা /31 হলে other end বের করা যায়
    let otherEnd = null;
    if (prefix === 30) {
      const parts = myIp.split(".").map(Number);
      const last = parts[3];
      // /30 block: .0/.1/.2/.3 — .1 ↔ .2 (usable), .0=network, .3=broadcast
      if (last % 4 === 1) otherEnd = parts.slice(0, 3).join(".") + "." + (last + 1);
      else if (last % 4 === 2) otherEnd = parts.slice(0, 3).join(".") + "." + (last - 1);
      else if (last % 4 === 3) otherEnd = parts.slice(0, 3).join(".") + "." + (last - 1); // edge case
      else otherEnd = parts.slice(0, 3).join(".") + "." + (last + 1);
    } else if (prefix === 31) {
      const parts = myIp.split(".").map(Number);
      const last = parts[3];
      otherEnd = parts.slice(0, 3).join(".") + "." + (last % 2 === 0 ? last + 1 : last - 1);
    } else if (prefix === 29) {
      // /29: .0-.7, usable .1-.6
      const parts = myIp.split(".").map(Number);
      const last = parts[3];
      const base = last - (last % 8);
      // gateway সাধারণত .1, other end বের করা কঠিন — শুধু /30 ও /31 auto-detect
      otherEnd = null;
    }
    return { myIp, prefix, otherEnd };
  }
  return null;
}

function cliExec(router, commands, { perCommandTimeoutMs } = {}) {
  const opts = {
    host: router.host,
    port: router.port,
    username: router.username,
    password: router.password,
    commands,
    ...(perCommandTimeoutMs ? { perCommandTimeoutMs } : {}),
  };
  if (router.protocol === "ssh") return sshExec(opts);
  if (router.protocol === "telnet") return telnetExec(opts);
  throw new Error(`cliExec শুধু ssh/telnet সাপোর্ট করে, পাওয়া গেছে: ${router.protocol}`);
}

function withInstance(cmd, lrName) {
  // "__default__" সেন্টিনেল ছাড়াও, ডিভাইসের আসল "default" নামের logical-system
  // (যেমন "show bgp summary logical-system all"-এর আউটপুটে আসা "default" ব্লক)
  // আসলে base routing instance-কেই বোঝায় — "logical-system default" কমান্ডে
  // যুক্ত করলে Junos সেটা বৈধ logical-system নাম হিসেবে নেয় না এবং syntax error
  // দেয়। তাই কেস-ইনসেনসিটিভভাবে "default" হলেও কোনো suffix যুক্ত করা হয় না।
  if (!lrName || lrName === "__default__" || String(lrName).toLowerCase() === "default") return cmd;
  // এই ডিভাইসে Logical System (LSYS) ব্যবহার হয়, Routing Instance না।
  // সিনট্যাক্স: <command> logical-system <name>  (যেমন: ping ... logical-system FNA_RT)
  return `${cmd} logical-system ${lrName}`;
}

// ---------------------------------------------------------------------------

export async function discoverLogicalRouters(router) {
  if (router.protocol === "snmp") {
    // SNMP দিয়ে নির্ভরযোগ্যভাবে LR/LSYS তালিকা পাওয়া যায় না — খালি দেখানো হলো
    return [];
  }
  const out = await cliExec(router, ["show system logical-system"]);
  const text = out["show system logical-system"] || "";
  const names = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    // হেডার/টোটাল লাইন এড়িয়ে যাওয়া (Logical System, Name, ---, Total ইত্যাদি দিয়ে শুরু হওয়া লাইন)
    if (/^(logical|name|---|total|interfaces?)/i.test(line)) continue;
    const first = line.split(/\s+/)[0];
    if (first && first !== "#" && !names.includes(first)) names.push(first);
  }
  return names;
}

export async function getInterfaces(router, lrName, filter) {
  if (router.protocol === "snmp") {
    const list = await snmpInterfaces({
      host: router.host,
      port: router.port,
      community: router.snmpCommunity,
    });
    const filtered = filter
      ? list.filter((ifc) => ifc.name.toUpperCase().includes(filter.toUpperCase()))
      : list;
    return { mode: "snmp", interfaces: filtered };
  }

  // আগে এখানে দুইটা আলাদা cliExec কল হতো (descriptions আনার জন্য একবার, তারপর
  // terse/extensive আনার জন্য আরেকবার) — মানে প্রতি ক্লিকে দুইটা সম্পূর্ণ নতুন SSH
  // সংযোগ (connect + login + setup) লাগতো। ধীর/দূরবর্তী রাউটারে এটা সহজেই মোট
  // টাইমআউট বাজেট পার করে ফেলে। এখন একটাই SSH সেশনে তিনটা কমান্ড একসাথে চালানো
  // হয়, ফলে একটামাত্র connect+login লাগে।
  const descCmd = withInstance("show interfaces descriptions", lrName);
  const terseCmd = withInstance("show interfaces terse", lrName);
  const statsCmd = withInstance(
    'show interfaces extensive | match "Physical interface|Input rate|Output rate"',
    lrName
  );

  const out = await cliExec(router, [descCmd, terseCmd, statsCmd]);
  const descText = out[descCmd] || "";
  const terseText = out[terseCmd] || "";
  const statsText = out[statsCmd] || "";

  if (!filter) {
    return { mode: "cli", terse: terseText, stats: statsText, matched: null };
  }

  // descriptions আউটপুট থেকে filter-এর সাথে ম্যাচ করা ইন্টারফেসের নাম বের করা হয়
  const upperFilter = filter.toUpperCase();
  const ifNames = [];
  for (const rawLine of descText.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^(interface|---)/i.test(line)) continue;
    if (!line.toUpperCase().includes(upperFilter)) continue;
    const name = line.split(/\s+/)[0];
    if (name && !ifNames.includes(name)) ifNames.push(name);
  }

  if (ifNames.length === 0) {
    return { mode: "cli", terse: "", stats: "", matched: [] };
  }

  // terse ও stats আউটপুট থেকে শুধু ম্যাচ করা ইন্টারফেসের লাইনগুলো বেছে নেওয়া হয়
  const matchesAnyName = (line) => ifNames.some((n) => line.startsWith(n + " ") || line.startsWith(n + "\t"));

  const filteredTerse = terseText
    .split("\n")
    .filter((line) => matchesAnyName(line.trim()))
    .join("\n");

  // extensive | match আউটপুটে দুই রকম ব্লক-হেডার থাকতে পারে:
  //   "Physical interface: ae1, ..."        — input/output rate এখানেই থাকে (bps)
  //   "Logical interface ae1.2657 (...)"    — byte/packet counter থাকে, rate সাধারণত না
  // ব্যবহারকারীর দেওয়া ইন্টারফেস নাম (যেমন ae1.2657) লজিক্যাল ইউনিট হলে তার
  // ফিজিক্যাল প্যারেন্ট (ae1) এর rate ব্লকও রাখা হয়, যাতে আসল bandwidth/rate
  // তথ্য বাদ না পড়ে।
  const physicalNames = new Set(ifNames.map((n) => n.split(".")[0]));
  const statsLines = statsText.split("\n");
  const filteredStatsLines = [];
  let keepingBlock = false;
  for (const line of statsLines) {
    const trimmed = line.trim();
    if (/^Physical interface:/i.test(trimmed)) {
      const physName = trimmed.replace(/^Physical interface:\s*/i, "").split(",")[0].trim();
      keepingBlock = physicalNames.has(physName);
    } else if (/^Logical interface/i.test(trimmed)) {
      keepingBlock = ifNames.some((n) => trimmed.includes(n));
    }
    if (keepingBlock) filteredStatsLines.push(line);
  }

  return {
    mode: "cli",
    terse: filteredTerse,
    stats: filteredStatsLines.join("\n"),
    matched: ifNames,
  };
}

// mode: "operational" (>) হলে কমান্ড সরাসরি যায়।
// mode: "configuration" (#) হলে কমান্ডের আগে "configure" এবং পরে
// "exit configuration-mode" পাঠানো হয়, যাতে আসল রাউটার-স্টেট configuration
// মোডে থেকেই কমান্ডটা (যেমন "run ping ...", "set ...", "show | compare") চালায়।
function buildModeQueue(cmd, mode) {
  if (mode === "configuration") {
    return { pre: ["configure"], main: cmd, post: ["exit configuration-mode"] };
  }
  return { pre: [], main: cmd, post: [] };
}

export function buildPingCommand(target, { count = 5, lrName, rapid = false } = {}) {
  const rapidFlag = rapid ? " rapid" : "";
  return withInstance(`ping ${target} count ${count}${rapidFlag}`, lrName);
}

export async function pingHost(router, target, { count = 5, lrName, rapid = false, mode = "operational", rawCommand } = {}) {
  if (router.protocol === "snmp") {
    throw new Error("SNMP দিয়ে ping সম্ভব নয় — SSH বা Telnet ব্যবহার করুন।");
  }
  // rapid মোডে Junos প্যাকেটের মাঝে ১ সেকেন্ড অপেক্ষা করে না, প্রায় সাথে সাথেই পাঠায়।
  // তাই বেশি count দিলেও দ্রুত শেষ হয়।
  let cmd = (rawCommand && rawCommand.trim()) || buildPingCommand(target, { count, lrName, rapid });

  // Configuration mode (#) থেকে চালালে operational কমান্ডের আগে "run " লাগে —
  // যেমন: NOC@IPCL_CR# run ping logical-system NIX_RT count 100 rapid 10.111.14.2
  if (mode === "configuration" && !/^run\s+/i.test(cmd.trim())) {
    cmd = `run ${cmd}`;
  }

  // rapid ping-এ !!!!!!!! একটানা আসে, 600ms idle gap হয় না।
  // তাই sentinel পাঠানো হয় না এবং perCommandTimeout হিট করে।
  // rapid হলে একটু বেশি timeout + sentinel idle কমানো হচ্ছে।
  // normal ping: count সেকেন্ড + 10s buffer
  // rapid ping: count টা packet ~1-2ms করে + 15s buffer
  const timeoutMs = rapid
    ? Math.ceil(count * 0.01 * 1000) + 15000   // rapid: count×10ms + 15s
    : count * 1000 + 15000;                      // normal: count×1s + 15s

  const { pre, post } = buildModeQueue(cmd, mode);
  const out = await cliExec(router, [...pre, cmd, ...post], { perCommandTimeoutMs: timeoutMs });
  return out[cmd] || "";
}

// সাধারণ raw command runner — mode-aware (operational '>' বা configuration '#')।
// CheckPanel-এর এডিটেবল কমান্ড বক্স থেকে ব্যবহারকারী যা টাইপ করেন, তা হুবহু এখানে আসে।
export async function runRawCommand(router, rawCommand, { mode = "operational", perCommandTimeoutMs } = {}) {
  if (router.protocol === "snmp") {
    throw new Error("SNMP প্রোটোকলে raw CLI কমান্ড চালানো সম্ভব নয় — SSH বা Telnet ব্যবহার করুন।");
  }
  const cmd = (rawCommand || "").trim();
  if (!cmd) throw new Error("কমান্ড খালি — কিছু একটা টাইপ করুন।");

  const { pre, post } = buildModeQueue(cmd, mode);
  const out = await cliExec(router, [...pre, cmd, ...post], {
    perCommandTimeoutMs: perCommandTimeoutMs || 25000,
  });
  return out[cmd] || "";
}

// ---------------------------------------------------------------------------
// Interface ফ্লো: দুই ধাপে ভাগ করা হয়েছে।
// ধাপ ১ — listInterfaceNames: শুধু descriptions দেখিয়ে নাম + বিবরণ তালিকা দেয়।
// ধাপ ২ — getInterfaceStats: নির্দিষ্ট একটি ইন্টারফেসের terse + bandwidth দেয়।

export async function listInterfaceNames(router, lrName, filter) {
  if (router.protocol === "snmp") {
    // SNMP মোডে সব ইন্টারফেস নাম ও স্ট্যাটাস একসাথে ফেরানো হয়
    const list = await snmpInterfaces({
      host: router.host,
      port: router.port,
      community: router.snmpCommunity,
    });
    const filtered = filter
      ? list.filter((ifc) => ifc.name.toUpperCase().includes(filter.toUpperCase()))
      : list;
    return { mode: "snmp", interfaces: filtered };
  }

  const descCmd = withInstance("show interfaces descriptions", lrName);
  const terseAllCmd = withInstance("show interfaces terse", lrName);
  const out = await cliExec(router, [descCmd, terseAllCmd]);
  const descText = out[descCmd] || "";
  const terseAllText = out[terseAllCmd] || "";

  // terse আউটপুট থেকে interface → IP map তৈরি
  // "ae1.203   up  up  inet  10.111.3.5/30" এই ফরম্যাট
  const ipMap = {}; // ifName → { myIp, prefix, otherEnd }
  let currentIf = null;
  for (const rawLine of terseAllText.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    // interface নাম লাইন: "ae1.203   up  up  ..."
    const ifMatch = line.match(/^(\S+)\s+(up|down)\s+(up|down)/i);
    if (ifMatch) { currentIf = ifMatch[1]; continue; }
    // inet IP লাইন: "inet  10.111.3.5/30"
    if (currentIf) {
      const ipMatch = line.match(/^inet\s+(\d+\.\d+\.\d+\.\d+)\/(\d+)/);
      if (ipMatch && !ipMap[currentIf]) {
        const myIp = ipMatch[1];
        const prefix = parseInt(ipMatch[2], 10);
        let otherEnd = null;
        if (prefix === 30) {
          const parts = myIp.split(".").map(Number);
          const last = parts[3];
          if (last % 4 === 1)      otherEnd = [...parts.slice(0,3), last+1].join(".");
          else if (last % 4 === 2) otherEnd = [...parts.slice(0,3), last-1].join(".");
        } else if (prefix === 31) {
          const parts = myIp.split(".").map(Number);
          const last = parts[3];
          otherEnd = [...parts.slice(0,3), last%2===0 ? last+1 : last-1].join(".");
        }
        ipMap[currentIf] = { myIp, prefix, otherEnd };
      }
    }
  }

  // descriptions থেকে ইন্টারফেস নাম + বিবরণ পার্স করা
  const upperFilter = filter ? filter.toUpperCase() : null;
  const interfaces = [];
  for (const rawLine of descText.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^(interface|---)/i.test(line)) continue;
    if (upperFilter && !line.toUpperCase().includes(upperFilter)) continue;
    const parts = line.split(/\s{2,}/);
    const name = parts[0]?.trim();
    const admin = parts[1]?.trim() || "";
    const link = parts[2]?.trim() || "";
    const description = parts.slice(3).join("  ").trim() || parts[1]?.trim() || "";
    if (name) interfaces.push({ name, admin, link, description, ip: ipMap[name] || null });
  }

  return { mode: "cli-list", interfaces, rawDesc: descText };
}

export async function getInterfaceStats(router, lrName, ifName) {
  if (router.protocol === "snmp") {
    throw new Error("SNMP মোডে এই ফাংশন ব্যবহার করা যাবে না।");
  }

  // ae1.2708, xe-0/0/0.0 — ডট থাকলে এটি logical unit।
  // ae1, xe-0/0/0 — ডট নেই, physical interface।
  const isLogical = ifName.includes(".");

  const terseCmd = withInstance(`show interfaces ${ifName} terse`, lrName);

  let statsCmd;
  if (isLogical) {
    // Logical interface-এ "Input rate"/"Output rate" লাইন নেই।
    // Statistics ব্লকে "Input :" / "Output :" এবং "bps" কলাম থাকে।
    statsCmd = withInstance(
      // "Input" / "Output" — স্পেস সহ বা ছাড়া উভয় ফরম্যাট ধরতে হবে (Junos ভার্সনভেদে আলাদা)
      `show interfaces ${ifName} extensive | match "Logical interface|Statistics|Bundle|Input|Output|bps"`,
      lrName
    );
  } else {
    // Physical interface-এ "Input rate" / "Output rate" আলাদা লাইনে আসে।
    statsCmd = withInstance(
      `show interfaces ${ifName} extensive | match "Physical interface|Input rate|Output rate"`,
      lrName
    );
  }

  const out = await cliExec(router, [terseCmd, statsCmd]);

  let statsText = out[statsCmd] || "";

  // Logical interface: শুধু প্রথম Logical interface ব্লক রাখা হচ্ছে
  if (isLogical && statsText) {
    const lines = statsText.split("\n");
    const kept = [];
    let started = false;
    for (const line of lines) {
      if (!started && /Logical interface/i.test(line)) {
        started = true;
      }
      if (started) kept.push(line);
    }
    statsText = kept.join("\n");
  }

  // terse আউটপুট থেকে IP parse করা
  const ipInfo = parseTerseIp(out[terseCmd] || "", ifName);

  return {
    mode: "cli-detail",
    ifName,
    isLogical,
    terse: out[terseCmd] || "",
    stats: statsText,
    ip: ipInfo, // { myIp, prefix, otherEnd } অথবা null
  };
}

// ---------------------------------------------------------------------------
// BGP Summary: "show bgp summary" আউটপুট পার্স করে স্ট্রাকচার্ড টেবিল বানানো হয়।
//
// সম্ভাব্য ফরম্যাট (Junos ভার্সনভেদে কিছুটা ভিন্ন হতে পারে):
//   Threading mode: BGP I/O                       <- কখনো কখনো থাকে (নতুন Junos)
//   Default eBGP mode: advertise - accept, ...     <- কখনো কখনো থাকে
//   Groups: 2 Peers: 4 Down peers: 1
//   Table          Tot Paths  Act Paths  Suppressed  History  Damp State  Pending
//     inet.0       6          4          0           0        0           0
//   Peer                AS      InPkt  OutPkt  OutQ  Flaps  Last Up/Dwn  State|#Active/Received/Accepted/Damped...
//     10.0.0.3            65002   86     90      0     2      42:54        Establ
//       inet.0: 1/1/1/0
//     10.0.0.6            65002   87     90      0     3      3            Active
//
// ডাউন পিয়ার-এ State কলামেই সরাসরি "Active"/"Idle"/"Connect" ইত্যাদি থাকে,
// টেবিল-লাইন থাকে না। Establ পিয়ার-এ এক বা একাধিক "<table>: a/r/acc/d" লাইন
// পরের সারিতে (indented) আসতে পারে — তাই ওই continuation লাইনগুলো ধরতে হবে।
function parseBgpSummary(text) {
  const lines = text.split("\n").map((l) => l.trimEnd());

  let groups = null, peersTotal = null, downPeers = null;
  const headerTables = []; // উপরের সারাংশ টেবিল (Table/Tot Paths/Act Paths/...)
  const peers = []; // { peer, asn, inPkt, outPkt, outQ, flaps, lastUpDwn, state, tables: [{table, active, received, accepted, damped}] }

  let section = "header"; // header → headerTable → peerHeader → peers
  let currentPeer = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // সারাংশ লাইন: "Groups: 2 Peers: 4 Down peers: 1" (Auto-discovered peers থাকলেও মিলবে)
    const summaryMatch = line.match(/Groups:\s*(\d+)\s+Peers:\s*(\d+)\s+Down peers:\s*(\d+)/i);
    if (summaryMatch) {
      groups = parseInt(summaryMatch[1], 10);
      peersTotal = parseInt(summaryMatch[2], 10);
      downPeers = parseInt(summaryMatch[3], 10);
      section = "headerTable";
      continue;
    }

    if (/^Threading mode:|^Default eBGP mode:|^Auto-discovered peers:/i.test(line)) {
      continue; // তথ্যগত লাইন, টেবিলে দরকার নেই, কিন্তু পার্সিং থামাবে না
    }

    // উপরের সারাংশ টেবিলের হেডার লাইন — স্কিপ করা হয়, কারণ এটা শুধু কলাম-নাম
    if (/^Table\s+Tot Paths/i.test(line)) {
      section = "headerTable";
      continue;
    }

    // পিয়ার-টেবিলের হেডার লাইন — এর পরের লাইনগুলো প্রতিটা পিয়ারের সারি
    if (/^Peer\s+AS\s+InPkt/i.test(line)) {
      section = "peers";
      continue;
    }

    if (section === "headerTable") {
      // "inet.0   6   4   0   0   0   0"  →  routing-table এর সামগ্রিক পরিসংখ্যান
      const m = line.match(/^(\S+\.\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)$/);
      if (m) {
        headerTables.push({
          table: m[1],
          totPaths: parseInt(m[2], 10),
          actPaths: parseInt(m[3], 10),
          suppressed: parseInt(m[4], 10),
          history: parseInt(m[5], 10),
          damp: parseInt(m[6], 10),
          pending: parseInt(m[7], 10),
        });
        continue;
      }
      // headerTable সেকশনে non-matching লাইন এলে সেটা সম্ভবত আগেভাগেই peer লাইন —
      // (কিছু পুরনো Junos ভার্সনে header table block থাকে না)
    }

    // routing-table continuation লাইন: "inet.0: 1/1/1/0" বা "bgp.l3vpn.0: 2/2/0"
    // (নামের শেষে কোনো সংখ্যা প্রিফিক্স আবশ্যক না — bgp.l2vpn.0, frame-vpn.l2vpn.0 ইত্যাদিও মিলবে)
    const tableLineMatch = line.match(/^([\w.\-]+):\s*([\d/]+)$/);
    if (tableLineMatch && currentPeer) {
      const counts = tableLineMatch[2].split("/").map((n) => parseInt(n, 10));
      // ৩টা (active/received/damped — পুরনো ফরম্যাট) বা ৪টা (active/received/accepted/damped) সংখ্যা হতে পারে
      const [active, received, acceptedOr3rd, damped] = counts;
      currentPeer.tables.push({
        table: tableLineMatch[1],
        active,
        received,
        accepted: counts.length === 4 ? acceptedOr3rd : null,
        damped: counts.length === 4 ? damped : acceptedOr3rd,
      });
      continue;
    }

    if (section === "peers") {
      // পিয়ার সারি — উদাহরণ:
      // "10.0.0.3   65002   86   90   0   2   42:54   Establ"          (state শব্দে)
      // "10.0.0.3   65002   86   90   0   2   42:54   1/1/1/0  1/1/1/0" (একাধিক টেবিলের counts inline, পুরনো ফরম্যাট)
      // "fe80::205:86ff:...%xe-0/0/0.0   65500   0   0   0   0   2:05   Active"
      const peerMatch = line.match(
        /^(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+([\w:]+(?:\s[\w:]+)?)\s+(.+)$/
      );
      if (peerMatch) {
        const [, peer, asn, inPkt, outPkt, outQ, flaps, lastUpDwn, rest] = peerMatch;
        const restTrim = rest.trim();

        currentPeer = {
          peer,
          asn: parseInt(asn, 10),
          inPkt: parseInt(inPkt, 10),
          outPkt: parseInt(outPkt, 10),
          outQ: parseInt(outQ, 10),
          flaps: parseInt(flaps, 10),
          lastUpDwn,
          state: null,
          tables: [],
        };

        // "rest" অংশে state শব্দ (Establ/Active/Idle/Connect) থাকতে পারে,
        // অথবা সরাসরি একাধিক "a/r/acc/d" inline counts (পুরনো এক-লাইন ফরম্যাট,
        // যেখানে state কলামটাই counts দিয়ে represent হয় এবং আলাদা state-word থাকে না)।
        const inlineCountsMatches = restTrim.match(/\d+\/\d+\/\d+(?:\/\d+)?/g);
        if (inlineCountsMatches) {
          inlineCountsMatches.forEach((c, idx) => {
            const counts = c.split("/").map((n) => parseInt(n, 10));
            currentPeer.tables.push({
              table: headerTables[idx] ? headerTables[idx].table : `table-${idx + 1}`,
              active: counts[0],
              received: counts[1],
              accepted: counts.length === 4 ? counts[2] : null,
              damped: counts.length === 4 ? counts[3] : counts[2],
            });
          });
          // inline counts-এর ঠিক আগে কোনো state শব্দ (যেমন "Establ") থাকতে পারে —
          // থাকলে সেটাই state, না থাকলে counts থাকা মানেই session up, তাই "Establ" ধরা হয়।
          const leadingWordMatch = restTrim.match(/^([A-Za-z]+)\s+\d+\//);
          currentPeer.state = leadingWordMatch ? leadingWordMatch[1] : "Establ";
        } else {
          currentPeer.state = restTrim; // Establ / Active / Idle / Connect ইত্যাদি (counts ছাড়া শুধু state শব্দ)
        }

        peers.push(currentPeer);
        continue;
      }
    }
  }

  return {
    groups,
    peersTotal,
    downPeers,
    headerTables,
    peers,
  };
}

// "show bgp summary logical-system all" আউটপুটে প্রতিটা logical-system-এর
// ব্লক শুরু হয় "Logical system: <name>" লাইন দিয়ে, তারপর সেই LR-এর নিজের
// Groups/Peers/Down peers + পিয়ার টেবিল আসে। এখানে টেক্সটটাকে প্রথমে
// "Logical system:" লাইনে ভেঙে আলাদা আলাদা chunk বানানো হয়, তারপর প্রতিটা
// chunk-এ আগের parseBgpSummary() ফাংশনটাই পুনরায় ব্যবহার করা হয় — যাতে
// সিঙ্গেল-LR পার্সিং লজিকটা ডুপ্লিকেট/ভেঙে না যায়। শেষে প্রতিটা পিয়ারে
// কোন logical-system থেকে এসেছে তা ট্যাগ করে একটামাত্র ফ্ল্যাট পিয়ার-লিস্টে
// মার্জ করে দেওয়া হয়, পাশাপাশি প্রতিটা LR-এর নিজস্ব summary-ও আলাদা রাখা হয়।
function parseBgpSummaryAllLogicalSystems(text) {
  // আসল Junos আউটপুটে হেডার লাইনটা হয় ঠিক এভাবে: "logical-system: NIX_RT"
  // (hyphen-joined, lowercase — কোনো capital "Logical system" বা space-joined
  // ফরম্যাট নয়)। আগে এই রেজেক্সে ভুল ফরম্যাট ধরা ছিল, যার কারণে কোনো ম্যাচ না পেয়ে
  // পুরো আউটপুট "default" ফলব্যাকে পড়ে যাচ্ছিল। সাথে প্রতিটা সেকশনের শেষে একটা
  // "-----" সেপারেটর লাইনও থাকে, যা parseBgpSummary() এমনিতেই উপেক্ষা করে কারণ
  // সেটা কোনো নির্দিষ্ট প্যাটার্নে ম্যাচ করে না।
  const lsHeaderRe = /^logical-system:\s*(\S+)\s*$/im;

  // প্রথম "logical-system:" লাইনের আগে কোনো কন্টেন্ট থাকলে (সাধারণত থাকে না,
  // কিন্তু কিছু Junos ভার্সনে একটা সাধারণ ভূমিকা লাইন থাকতে পারে) সেটা বাতিল।
  const firstMatch = text.search(lsHeaderRe);
  const body = firstMatch === -1 ? text : text.slice(firstMatch);

  // "logical-system: <name>" দিয়ে ভাগ করে প্রতিটা অংশের নাম + কন্টেন্ট আলাদা করা
  const parts = body.split(/^logical-system:\s*(\S+)\s*$/im);
  // split-এর রেজাল্ট: ["", "LR1", "...content1...", "LR2", "...content2...", ...]

  const logicalSystems = [];
  const allPeers = [];

  for (let i = 1; i < parts.length; i += 2) {
    const lsName = parts[i];
    const chunk = parts[i + 1] || "";
    const parsedChunk = parseBgpSummary(chunk);

    const taggedPeers = parsedChunk.peers.map((p) => ({ ...p, logicalSystem: lsName }));
    allPeers.push(...taggedPeers);

    logicalSystems.push({
      name: lsName,
      groups: parsedChunk.groups,
      peersTotal: parsedChunk.peersTotal,
      downPeers: parsedChunk.downPeers,
      headerTables: parsedChunk.headerTables,
      peers: taggedPeers,
    });
  }

  // যদি কোনো "Logical system:" হেডার না পাওয়া যায় (অপ্রত্যাশিত ফরম্যাট/পুরনো
  // Junos), নিরাপদভাবে পুরো টেক্সটটাকেই একটা সিঙ্গেল সেকশন হিসেবে পার্স করা হয়
  // — যাতে অন্তত খালি রেজাল্ট না দেখিয়ে যা পাওয়া যায় তা দেখানো যায়।
  if (logicalSystems.length === 0) {
    const fallback = parseBgpSummary(text);
    return {
      logicalSystems: [{ name: "default", ...fallback }],
      peers: fallback.peers.map((p) => ({ ...p, logicalSystem: "default" })),
      groupsTotal: fallback.groups,
      peersGrandTotal: fallback.peersTotal,
      downPeersGrandTotal: fallback.downPeers,
    };
  }

  return {
    logicalSystems,
    peers: allPeers,
    groupsTotal: logicalSystems.reduce((sum, ls) => sum + (ls.groups || 0), 0),
    peersGrandTotal: logicalSystems.reduce((sum, ls) => sum + (ls.peersTotal || 0), 0),
    downPeersGrandTotal: logicalSystems.reduce((sum, ls) => sum + (ls.downPeers || 0), 0),
  };
}

// সব ইন্টারফেসের Rx/Tx Mbps একসাথে আনা (interface-list-bw action)
// প্রতিটি interface-এর জন্য "show interfaces <name> extensive | match bps" চালানো হয়
// এবং bps মান Mbps-এ রূপান্তর করে ফেরানো হয়।
export async function listInterfaceBandwidth(router, lrName, ifNames) {
  if (!ifNames || ifNames.length === 0) return {};

  // ডট থাকলে logical interface (ae1.2657), না থাকলে physical (ae1, xe-0/0/0)।
  // দুই ক্ষেত্রে Junos-এর extensive আউটপুট ফরম্যাট সম্পূর্ণ আলাদা, তাই আলাদা
  // match প্যাটার্ন ও আলাদা পার্সিং লাগে (নিচে দেখুন)।
  const commands = ifNames.map((name) => {
    const isLogical = name.includes(".");
    const matchPattern = isLogical
      ? "Logical interface|Statistics|Bundle|Input|Output"
      : "Physical interface|Input rate|Output rate";
    return withInstance(`show interfaces ${name} extensive | match "${matchPattern}"`, lrName);
  });

  const out = await cliExec(router, commands);

  // প্রতিটি ইন্টারফেসের bps মান বের করা
  const result = {};
  for (let i = 0; i < ifNames.length; i++) {
    const name = ifNames[i];
    const cmd = commands[i];
    const text = out[cmd] || "";
    const isLogical = name.includes(".");

    let rxBps = null;
    let txBps = null;

    if (isLogical) {
      // Logical interface-এর "Statistics" ব্লকে bps কলামে লেবেল থাকে না —
      // লাইনটা এরকম দেখায় (কলাম: Packets, pps, Bytes, bps):
      //   Input :  1750346835167   167573  1657671411143010   1191542752
      //   Output:  1327089656658   134765   558108500100737    550115080
      // অর্থাৎ bps হলো লাইনের শেষ সংখ্যাটা। "Bundle:" ব্লক (অ্যাগ্রিগেট bandwidth)
      // পাওয়া গেলে সেটাই ব্যবহার হয়; না থাকলে (single physical-member AE/non-aggregate
      // logical interface) প্রথম যেই Input/Output লাইন পাওয়া যায় সেটাই নেওয়া হয়।
      const lines = text.split("\n").map((l) => l.trim());
      let inBundleBlock = false;
      let bundleRx = null, bundleTx = null;
      let fallbackRx = null, fallbackTx = null;

      for (const line of lines) {
        if (!line) continue;
        if (/^Bundle:/i.test(line)) { inBundleBlock = true; continue; }
        // অন্য কোনো sub-block (Adaptive Statistics, Marker Statistics ইত্যাদি) শুরু
        // হলে Bundle ব্লক শেষ — আর কোনো Input/Output লাইন Bundle হিসেবে ধরা হবে না।
        if (/^[A-Za-z][\w\s]*:$/.test(line) && !/^(Input|Output)/i.test(line)) {
          inBundleBlock = false;
        }

        const ioMatch = line.match(/^(Input|Output)\s*:?\s+(.*)$/i);
        if (!ioMatch) continue;
        const numbers = ioMatch[2].match(/\d+/g);
        if (!numbers || numbers.length === 0) continue;
        const bps = parseInt(numbers[numbers.length - 1], 10); // লাইনের শেষ সংখ্যা = bps

        const isInput = /^input/i.test(ioMatch[1]);
        if (inBundleBlock) {
          if (isInput && bundleRx === null) bundleRx = bps;
          if (!isInput && bundleTx === null) bundleTx = bps;
        } else {
          if (isInput && fallbackRx === null) fallbackRx = bps;
          if (!isInput && fallbackTx === null) fallbackTx = bps;
        }
      }

      rxBps = bundleRx !== null ? bundleRx : fallbackRx;
      txBps = bundleTx !== null ? bundleTx : fallbackTx;
    } else {
      // Physical interface: "Input rate: 12345678 bps" / "Output rate: 87654321 bps"
      for (const rawLine of text.split("\n")) {
        const line = rawLine.trim();
        const inputMatch = line.match(/input\s*rate\s*:\s*(\d+)\s*bps/i);
        const outputMatch = line.match(/output\s*rate\s*:\s*(\d+)\s*bps/i);
        if (inputMatch && rxBps === null) rxBps = parseInt(inputMatch[1], 10);
        if (outputMatch && txBps === null) txBps = parseInt(outputMatch[1], 10);
      }
    }

    result[name] = {
      rxBps,
      txBps,
      rxMbps: rxBps !== null ? (rxBps / 1_000_000).toFixed(2) : null,
      txMbps: txBps !== null ? (txBps / 1_000_000).toFixed(2) : null,
    };
  }

  return result;
}

export async function getBgpSummary(router, lrName, { mode = "operational", allLogicalSystems = false } = {}) {
  if (router.protocol === "snmp") {
    throw new Error("SNMP প্রোটোকলে BGP summary দেখা সম্ভব নয় — SSH বা Telnet ব্যবহার করুন।");
  }

  // "logical-system all" দিলে নির্দিষ্ট lrName উপেক্ষা করে ডিভাইসের সব
  // logical-system-এর BGP সারাংশ একসাথে দেখায় — তাই lrName-aware withInstance()
  // ব্যবহার না করে সরাসরি কমান্ড বানানো হচ্ছে।
  let cmd = allLogicalSystems
    ? "show bgp summary logical-system all"
    : withInstance("show bgp summary", lrName);
  if (mode === "configuration") cmd = `run ${cmd}`;

  const { pre, post } = buildModeQueue(cmd, mode);
  // logical-system all-এ আউটপুট অনেক বড় হতে পারে (অনেকগুলো LR), তাই timeout বাড়ানো হলো
  const out = await cliExec(router, [...pre, cmd, ...post], {
    perCommandTimeoutMs: allLogicalSystems ? 40000 : 25000,
  });
  const raw = out[cmd] || "";

  if (allLogicalSystems) {
    const parsed = parseBgpSummaryAllLogicalSystems(raw);
    return { raw, allLogicalSystems: true, ...parsed };
  }

  const parsed = parseBgpSummary(raw);
  return { raw, allLogicalSystems: false, ...parsed };
}

// ---------------------------------------------------------------------------
// DEVICE HEALTH — CPU, Memory, Uptime (SSH/Telnet শুধু)
// ---------------------------------------------------------------------------
export async function getDeviceHealth(router) {
  if (router.protocol === "snmp") {
    throw new Error("SNMP প্রোটোকলে Device Health দেখা সম্ভব নয় — SSH বা Telnet ব্যবহার করুন।");
  }

  const cpuCmd = "show chassis routing-engine";
  const uptimeCmd = "show system uptime";

  const out = await cliExec(router, [cpuCmd, uptimeCmd], { perCommandTimeoutMs: 20000 });

  const cpuRaw = out[cpuCmd] || "";
  const uptimeRaw = out[uptimeCmd] || "";

  // ── CPU & Memory parse ─────────────────────────────────────────────────────
  // আসল Junos আউটপুট উদাহরণ (show chassis routing-engine):
  //   DRAM                      2048 MB (2048 MB installed)
  //   Memory utilization        51 percent
  //   5 sec CPU utilization:
  //     User                    62 percent
  //   1 min CPU utilization:
  //     User                    41 percent
  //   Uptime                    226 days, 17 hours, 40 minutes, 8 seconds
  let cpuPercent = null;      // "5 sec CPU utilization" → User %
  let memoryPercent = null;   // "Memory utilization" এর সরাসরি %
  let memoryTotalMB = null;   // "DRAM  2048 MB"
  let memoryUsedMB = null;

  let inCpuBlock = false;    // "5 sec CPU utilization:" ব্লকের ভেতরে আছি কিনা
  let cpuBlockDone = false;  // প্রথম (5-sec) block থেকেই CPU নেওয়া হয়েছে

  for (const rawLine of cpuRaw.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    // Memory utilization — "Memory utilization   51 percent"
    if (memoryPercent === null) {
      const m = line.match(/^Memory utilization\s+(\d+)\s+percent/i);
      if (m) memoryPercent = parseInt(m[1], 10);
    }

    // DRAM total — "DRAM   2048 MB (2048 MB installed)"
    if (memoryTotalMB === null) {
      const m = line.match(/^DRAM\s+(\d+)\s+MB/i);
      if (m) memoryTotalMB = parseInt(m[1], 10);
    }

    // CPU — "5 sec CPU utilization:" ব্লক শুরু
    if (!cpuBlockDone && /^5 sec CPU utilization/i.test(line)) {
      inCpuBlock = true;
      continue;
    }
    // পরের CPU block শুরু হলে 5-sec block শেষ
    if (inCpuBlock && /^\d+ min CPU utilization|^\d+ sec CPU utilization/i.test(line)) {
      inCpuBlock = false;
      cpuBlockDone = true;
    }
    // 5-sec block-এ User % নেওয়া (User = actual workload, Idle বাদ)
    if (inCpuBlock && cpuPercent === null) {
      const m = line.match(/^User\s+(\d+)\s+percent/i);
      if (m) {
        cpuPercent = parseInt(m[1], 10);
        inCpuBlock = false;
        cpuBlockDone = true;
      }
    }

    // Uptime — "Uptime   226 days, 17 hours, 40 minutes, 8 seconds"
  }

  // Memory used = total × utilization%
  if (memoryTotalMB !== null && memoryPercent !== null && memoryUsedMB === null) {
    memoryUsedMB = Math.round(memoryTotalMB * memoryPercent / 100);
  }

  // ── Uptime parse — "show system uptime" ───────────────────────────────────
  // আসল আউটপুট:
  //   Uptime        226 days, 17 hours, 40 minutes, 8 seconds
  // অথবা শেষ লাইনে:
  //   10:28AM  up 226 days, 17:40,  1 user,  load averages: 1.09, 0.56, 0.42
  let uptime = null;
  for (const rawLine of uptimeRaw.split("\n")) {
    const line = rawLine.trim();
    // "Uptime   226 days, 17 hours, ..." — সবচেয়ে পরিষ্কার
    const uptimeLine = line.match(/^Uptime\s+(.+)/i);
    if (uptimeLine) { uptime = uptimeLine[1].trim(); break; }
    // "10:28AM  up 226 days, 17:40, ..." — BSD uptime style
    const upLine = line.match(/\bup\s+(\d+\s+days?[^,]+)/i);
    if (upLine) { uptime = upLine[1].trim(); break; }
  }

  return {
    cpuPercent,
    memoryPercent,
    memoryUsedMB,
    memoryTotalMB,
    uptime,
    cpuRaw,
    uptimeRaw,
  };
}

// ---------------------------------------------------------------------------
// TELEGRAM — Junos রাউটার থেকে BGP alert পাঠানো (mikrotik-client.js-এর মতো)
// ---------------------------------------------------------------------------
export async function sendJunosTelegram({ message, botToken, chatId }) {
  if (!message) throw new Error("message আবশ্যক");
  if (!botToken || !chatId) throw new Error("Telegram bot token / chat ID সেট করা নেই");

  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const tgRes = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: message, parse_mode: "HTML" }),
  });
  const tgData = await tgRes.json();
  if (!tgData.ok) throw new Error(tgData.description || "Telegram পাঠাতে ব্যর্থ");
  return tgData;
}

// BGP সামারি নিয়ে Telegram-এ alert পাঠানো (state বদলানো পিয়ারগুলোর জন্য)
export async function checkBgpAndNotify(router, lrName, opts = {}) {
  const { mode } = opts;
  // allLogicalSystems: true — সব Logical System-এর পিয়ার একসাথে চেক করা।
  // lrName দেওয়া থাকলেও শুধু সেই LR-এর জন্য, কিন্তু auto-check-এ সব LR চাই।
  const useAllLs = opts.allLogicalSystems !== false; // default true
  const result = await getBgpSummary(router, lrName, { mode, allLogicalSystems: useAllLs });

  const botToken = router.telegramBotToken;
  const chatId = router.telegramChatId;
  const hasNotif = botToken && chatId;

  if (hasNotif) {
    // allLogicalSystems=true হলে result-এ logicalSystems[] + peers[] (flattened) থাকে
    // allLogicalSystems=false হলে result-এ সরাসরি peers[] থাকে
    const allPeers = result.peers || [];
    const totalPeers = result.peersGrandTotal ?? result.peersTotal ?? allPeers.length;
    const totalDown  = result.downPeersGrandTotal ?? result.downPeers ?? null;

    // Down peer list — peers[] থেকে state দিয়ে বের করা
    const downPeers = allPeers.filter(
      (p) => !String(p.state || "").toLowerCase().startsWith("establ")
    );
    const downCount = totalDown !== null ? totalDown : downPeers.length;

    // peer list তৈরি — logical system নাম সহ (যদি থাকে)
    const peerLines = downPeers.map((p) => {
      const ls = p.logicalSystem ? `[${p.logicalSystem}] ` : "";
      return `• ${ls}${p.peer || "?"} (AS${p.asn ?? "?"}) — ${p.state || "unknown"}`;
    });

    // Telegram max 4096 chars — বেশি হলে truncate করে "...আরো X টি" লেখা
    const MAX_LINES = 20;
    let peerListStr;
    if (peerLines.length > MAX_LINES) {
      peerListStr = peerLines.slice(0, MAX_LINES).join("\n") +
        `\n… আরো ${peerLines.length - MAX_LINES}টি পিয়ার`;
    } else {
      peerListStr = peerLines.join("\n");
    }

    if (downCount > 0) {
      const msg =
        `🔴 <b>BGP ALERT — ${router.name || router.host}</b>\n` +
        `${downCount}টি পিয়ার DOWN (মোট ${totalPeers}টি)\n\n` +
        `${peerListStr || "(peer তালিকা পাওয়া যায়নি)"}\n\n` +
        `⏰ ${new Date().toLocaleString("bn-BD", { timeZone: "Asia/Dhaka" })}`;
      await sendJunosTelegram({ message: msg, botToken, chatId }).catch((e) =>
        console.error("[Telegram Junos BGP ALERT পাঠাতে ব্যর্থ]", router.name, e.message)
      );
    } else if (totalPeers > 0) {
      const msg =
        `✅ <b>BGP OK — ${router.name || router.host}</b>\n` +
        `সব ${totalPeers}টি পিয়ার Established\n\n` +
        `⏰ ${new Date().toLocaleString("bn-BD", { timeZone: "Asia/Dhaka" })}`;
      await sendJunosTelegram({ message: msg, botToken, chatId }).catch((e) =>
        console.error("[Telegram Junos BGP OK পাঠাতে ব্যর্থ]", router.name, e.message)
      );
    }
  }

  return result;
}
