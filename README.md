# ইউনিফাইড NOC ড্যাশবোর্ড — MikroTik + Junos (Next.js)

একটাই ড্যাশবোর্ড UI, একটাই Next.js ব্যাকএন্ড — যেখানে **MikroTik (RouterOS)** এবং
**Junos (Juniper)** দুই ধরনের রাউটারই একসাথে যুক্ত, মনিটর ও ম্যানেজ করা যায়।

আগে এই দুটো আলাদা প্রজেক্ট ছিল:
- `abnet-noc-package` — প্লেইন HTML ড্যাশবোর্ড + Express ব্যাকএন্ড (পোর্ট 4000), MikroTik-এর জন্য
- `junos-router-dashboard` — Next.js ফুল-স্ট্যাক অ্যাপ (পোর্ট 3000), Junos-এর জন্য

এখন দুটোই **একটা Next.js অ্যাপে** মার্জ করা হয়েছে — একটাই সার্ভার, একটাই পোর্ট, একটাই
সাইডবার যেখানে দুই ধরনের রাউটারই দেখা যায়।

## ফিচার

### Junos (অপরিবর্তিত)
- একাধিক ফিজিক্যাল রাউটার যুক্ত করা ও তালিকায় রাখা
- প্রতিটা রাউটারের Logical Router (LR) auto-discover
- Ping, Interface status, bandwidth/traffic — SSH / Telnet / SNMP দিয়ে
- ইন্টারফেস নাম ফিল্টার দিয়ে নির্দিষ্ট ইন্টারফেসের status/bandwidth দেখা

### MikroTik (অপরিবর্তিত লজিক, নতুন ব্যাকএন্ডে পোর্ট করা + Junos-এর সাথে ফিচার-প্যারিটির জন্য নতুন দুটো ট্যাব)
- একাধিক MikroTik রাউটার যুক্ত করা — REST API (HTTPS/HTTP) বা native binary API (api/api-ssl)
- প্রতিটা রাউটারে একাধিক ping target যুক্ত করা (host, ms-limit, VLAN, source IP, label)
- এক ক্লিকে সব target চেক করা, বা Continuous (নির্দিষ্ট ইন্টারভ্যালে অটো-রিপিট) চেক চালু রাখা
- Loss/latency limit ক্রস করলে **Telegram** এ অ্যালার্ট পাঠানো (যেমন আগে ছিল, MikroTik-এর জন্যই — Junos রাউটারে এই অ্যালার্ট সিস্টেম প্রযোজ্য নয়)
- alert হলে সংশ্লিষ্ট VLAN/ইন্টারফেসের তখনকার bandwidth (Rx/Tx Mbps) সহ রিপোর্ট
- **Interface Bandwidth ট্যাব (নতুন):** যেকোনো ইন্টারফেস/VLAN/P2P লিংক বেছে নিয়ে তার এই মুহূর্তের Rx/Tx (Mbps) এক ক্লিকে দেখা — Junos-এর "Interface ও Bandwidth" ট্যাবের সমতুল্য
- **BGP Summary ট্যাব (নতুন):** RouterOS এর BGP পিয়ার/সেশন টেবিল — RouterOS v7 এর `/routing/bgp/session` ও v6/পুরনো v7 এর `/routing/bgp/peer` দুটোই স্বয়ংক্রিয়ভাবে চেক করা হয় (কোনটা সঠিক জিজ্ঞেস করতে হয় না) — Junos-এর "BGP Summary" ট্যাবের সমতুল্য
- **"সব MikroTik (একসাথে)" গ্লোবাল ভিউ (নতুন):** এক ক্লিকে সব MikroTik রাউটারের সব target একসাথে Continuous check শুরু/বন্ধ করা (Start All / Stop All), প্রতিটা রাউটারের লাইভ সামারি একসাথে কার্ড-গ্রিডে, এবং সব রাউটার মিলিয়ে একটা Alert History (নতুন থেকে পুরনো, ২০টা করে, Load more সহ)। প্রতিটা রাউটার আলাদাভাবেও (single) যেকোনো সময় চেক করা যায় — গ্লোবাল ভিউ একদমই বাধা দেয় না, একই সাথে চলতে পারে।

## ইনস্টলেশন

```bash
npm install
npm run build
npm start
```

উন্নয়নের সময় (hot-reload সহ):
```bash
npm install
npm run dev
```

ডিফল্টে অ্যাপ চলবে: **http://localhost:3000** — এটাই এখন একমাত্র পোর্ট; পুরনো
Express ব্যাকএন্ডের পোর্ট 4000 আর লাগবে না, কারণ সেই লজিক এখন এই Next.js
অ্যাপের ভিতরেই API route হিসেবে আছে।

> **নোট:** `package.json`-এ MikroTik-এর জন্য `node-fetch` ও `node-routeros`
> এবং Junos-এর জন্য `ssh2`, `telnet-client`, `net-snmp` — দুটো dependency
> সেটই থাকা আবশ্যক, `npm install` এ এগুলো সবই বসে যাবে।

## রাউটার যুক্ত করা

বাম পাশের রেলে **+** চাপলে একটা ফর্ম আসবে যেখানে প্রথমেই **রাউটারের ধরন**
বেছে নিতে হবে — **Junos** বা **MikroTik**। ধরন অনুযায়ী ফর্মের ফিল্ড বদলে যায়:

- **Junos:** Host/IP, প্রোটোকল (SSH/Telnet/SNMP), পোর্ট, ইউজারনেম/পাসওয়ার্ড অথবা SNMP কমিউনিটি স্ট্রিং
- **MikroTik:** Router IP, Connection type (HTTPS/HTTP/API/API-SSL), পোর্ট, ইউজারনেম/পাসওয়ার্ড, Source address (ঐচ্ছিক), Telegram bot token/chat ID (ঐচ্ছিক)

যুক্ত হওয়া রাউটারগুলো সাইডবারে দুটো গ্রুপে ভাগ হয়ে দেখানো হয় — **MikroTik** ও
**Junos** — প্রতিটার পাশে তার প্রোটোকল ব্যাজ থাকে।

## MikroTik রাউটার মনিটর করা

রাউটার সিলেক্ট করলে যে প্যানেল খোলে তাতে তিনটা ট্যাব থাকে — Junos-এর `CheckPanel`-এর
ট্যাব-গঠনের সাথে মিল রেখেই বানানো হয়েছে:

### ১. Targets ও Check
1. **Targets** — host, ms-limit, VLAN ইন্টারফেস, source IP, label দিয়ে নতুন target
   যুক্ত করুন বা বিদ্যমান target এডিট/ডিলিট করুন। প্রতিটা পরিবর্তন সরাসরি
   `data/routers.json`-এ সেভ হয়ে যায়।
2. **এখন Check করুন** — সব target একসাথে ping করে loss/latency/bandwidth সহ
   রেজাল্ট দেখায়; কোনো target limit ক্রস করলে "Alert" ব্যাজ দেখায় এবং
   Telegram bot token/chat ID সেট করা থাকলে সেখানে অ্যালার্ট পাঠায়।
3. **Continuous** — একটা ইন্টারভ্যাল (সেকেন্ডে) দিয়ে অটো-রিপিট চেক চালু/বন্ধ করা যায়।
4. **Test Telegram** — bot token/chat ID ঠিকমতো কাজ করছে কিনা যাচাই করতে একটা
   টেস্ট মেসেজ পাঠানো যায়।

### ২. Interface Bandwidth (নতুন)
"ইন্টারফেস লিস্ট রিফ্রেশ করুন" চাপলে রাউটারের সব ইন্টারফেস (ইথারনেট, VLAN, P2P
টানেল, ব্রিজ ইত্যাদি) ড্রপডাউনে আসবে — প্রতিটার পাশে running/disabled স্ট্যাটাস
দেখানো হয়। একটা বেছে নিয়ে **"Bandwidth দেখুন"** চাপলে সেই মুহূর্তের Rx/Tx (Mbps)
এক-বার (`/interface/monitor-traffic ... once`) মাপা হয়ে দেখানো হয়। ইন্টারফেস
লিস্ট আনতে ব্যর্থ হলে (পারমিশন/পুরনো RouterOS) সরাসরি নাম টাইপ করার অপশনও থাকে।

### ৩. BGP Summary (নতুন)
"BGP Summary দেখুন" চাপলে রাউটারের সব BGP পিয়ার/সেশন একটা টেবিলে দেখানো হয় —
নাম, Remote address, Remote AS, State (Established/Idle/Connect ইত্যাদি),
Uptime, ও Prefix count সহ। ডাউন পিয়ার থাকলে "Down peers" কাউন্ট লাল রঙে
হাইলাইট হয়।

> **RouterOS ভার্সন নোট:** RouterOS v7-এ BGP মেনু `/routing/bgp/session`
> (connection-ভিত্তিক), পুরনো v7/v6-এ `/routing/bgp/peer`। অ্যাপ প্রথমে v7
> এন্ডপয়েন্ট চেষ্টা করে, খালি/error পেলে v6 এন্ডপয়েন্টে ফলব্যাক করে — তাই
> আপনার রাউটার কোন ভার্সন চালাচ্ছে তা আলাদাভাবে বলে দিতে হয় না।

## সব MikroTik একসাথে মনিটর করা ("সব MikroTik (একসাথে)")

সাইডবারে MikroTik গ্রুপের উপরে **"সব MikroTik (একসাথে)"** বাটনে ক্লিক করলে
একটা গ্লোবাল ভিউ খোলে:

- **▶ Start All** — সব MikroTik রাউটারের সব target একসাথে continuous check শুরু
  করে। প্রতিটা রাউটারের নিজের সেভ করা `continuousIntervalSec` থেকে সবচেয়ে
  ছোট ইন্টারভ্যালটা বেছে নিয়ে সেই ফ্রিকোয়েন্সিতে `/api/mikrotik/check-all`
  কল হয় — তাই কোনো রাউটারের প্রয়োজনের চেয়ে কম ঘনঘন চেক হয় না।
- **■ Stop All** — চলমান গ্লোবাল continuous check বন্ধ করে।
- **এখন একবার Check করুন** — শুধু একবার সব রাউটার চেক করে, continuous চালু না করেই।
- প্রতিটা রাউটারের একটা কার্ড দেখায় — কতগুলো target OK/Alert/Error অবস্থায়
  আছে, এবং সাম্প্রতিক অ্যালার্ট থাকলে তার প্রথম দুইটা লাইন। কার্ডে ক্লিক
  করলে সেই রাউটারের নিজের প্যানেলে (Targets/Interface/BGP ট্যাব সহ) চলে যাওয়া যায়।

**গ্লোবাল ভিউ এবং সিঙ্গেল-রাউটার ভিউ একসাথে, স্বাধীনভাবে কাজ করে** — "Start
All" চালু থাকা অবস্থায় কোনো একটা রাউটারে ঢুকে তার নিজের "এখন Check করুন" বা
"Start Continuous" চাপলে সেটা আলাদাভাবে চলবে, একে অপরকে বাধা দেবে না।

### Alert History

গ্লোবাল ভিউয়ের নিচে **Alert History** — যেকোনো রাউটারে (single check হোক বা
"Start All"-এর মাধ্যমে) কোনো target যখনই LINK DOWN / PACKET LOSS / HIGH
LATENCY কন্ডিশনে পড়ে, সেটা এখানে একটা এন্ট্রি হিসেবে জমা হয়। সব রাউটার
মিলিয়ে একটাই তালিকা, নতুন থেকে পুরনো ক্রমে। ডিফল্টে সর্বশেষ ২০টা দেখায়;
আরও থাকলে **"আরও দেখুন (Load more)"** বাটনে চাপলে পরের ২০টা যুক্ত হয়, এবং
এভাবেই যতবার চাপা হবে তত পুরনো এন্ট্রি লোড হতে থাকবে। এই হিস্ট্রি
`data/alert-log.json`-এ সংরক্ষিত থাকে (সর্বোচ্চ সাম্প্রতিক ১০০০টা এন্ট্রি),
তাই সার্ভার রিস্টার্ট করলেও হারাবে না।



## Junos রাউটার মনিটর করা ও Logical Router খুঁজে বের করা

আগের মতোই — রাউটারের নিচে **"LR খুঁজুন"** চাপলে `show system logical-system`
কমান্ড চালিয়ে সব Logical System (LSYS)-এর নাম বের করে আনবে। SNMP প্রোটোকলে
এটা কাজ করে না।

> **নোট:** Junos-এ দুই রকম "ভার্চুয়াল রাউটার" থাকতে পারে — **Logical System
> (LSYS)** এবং **Routing Instance**। এই অ্যাপ ধরে নেয় আপনার ডিভাইস Logical
> System ব্যবহার করছে। Routing Instance হলে `lib/junos-client.js`-এ
> `withInstance()` ফাংশন বদলে নিন।

## প্রোটোকল-ভিত্তিক সীমাবদ্ধতা (Junos)

| প্রোটোকল | Ping | Interface/Bandwidth | LR Discovery |
|---|---|---|---|
| SSH  | ✅ | ✅ rate (bps) সহ | ✅ |
| Telnet | ✅ (আনএনক্রিপ্টেড — সতর্কতা সহ) | ✅ rate সহ | ✅ |
| SNMP | ❌ (active probe সম্ভব না) | ✅ কিন্তু cumulative byte counter | ❌ |

## রাউটারে যা চালু থাকতে হবে

**Junos:**
```
set system services ssh
set system services telnet          (Telnet দিয়ে কানেক্ট করতে চাইলে)
set snmp community public authorization read-only   (SNMP দিয়ে কানেক্ট করতে চাইলে)
```

**MikroTik:** `IP > Services` থেকে `www`/`www-ssl` (REST API এর জন্য) অথবা
`api`/`api-ssl` (native binary API এর জন্য) সার্ভিস enable থাকতে হবে এবং
ব্যবহৃত ইউজারের `read`+`test` (ping/bandwidth এর জন্য) পারমিশন থাকতে হবে।
BGP Summary ট্যাব কাজ করার জন্য RouterOS এ `routing` প্যাকেজ enable ও অন্তত
একটা BGP peer/connection কনফিগার করা থাকতে হবে — না থাকলে ট্যাবে "কোনো BGP
peer/connection কনফিগার করা নেই" দেখাবে।

## ডেটা সংরক্ষণ

সব রাউটারের তথ্য (নাম, host, প্রোটোকল, পাসওয়ার্ড/কমিউনিটি/bot token, MikroTik
এর targets ইত্যাদি) একটাই ফাইলে — `data/routers.json` — সংরক্ষিত হয়, প্রতিটা
রাউটার অবজেক্টে একটা `kind: "mikrotik" | "junos"` ফিল্ড দিয়ে আলাদা করা থাকে।
এটা একটা সাধারণ লোকাল ফাইল-স্টোর, ডেটাবেজ নয়। প্রোডাকশন/মাল্টি-ইউজার
পরিবেশে ব্যবহার করতে চাইলে:
- পাসওয়ার্ড/টোকেন plaintext-এ না রেখে কোনো secret manager/vault ব্যবহার করার কথা বিবেচনা করুন
- `data/` ফোল্ডারে ফাইল-সিস্টেম পারমিশন সীমিত রাখুন

## প্রজেক্ট স্ট্রাকচার

```
app/
  page.js                              মূল ড্যাশবোর্ড পেজ — router.kind ও "সব MikroTik" সিলেকশন অনুযায়ী CheckPanel/MikroTikPanel/AllMikroTikView দেখায়
  layout.js                            root layout + ফন্ট
  globals.css                          ডিজাইন টোকেন (Junos অ্যাকসেন্ট নীল, MikroTik অ্যাকসেন্ট সবুজ)
  components/
    RouterRail.js                      বাম পাশে MikroTik + Junos রাউটার/LR তালিকা (দুই গ্রুপে), "সব MikroTik" বাটন, এডিট মোডাল
    AddRouterForm.js                   নতুন রাউটার যুক্ত করার ফর্ম — কাইন্ড টগল সহ
    CheckPanel.js                      Junos: Ping/Traceroute/Interface/BGP ট্যাব ও আউটপুট
    MikroTikPanel.js                   MikroTik (একটা রাউটার): Targets/Check, Interface Bandwidth, BGP Summary
    AllMikroTikView.js                 MikroTik (সব রাউটার একসাথে): Start All/Stop All, লাইভ কার্ড-গ্রিড, Alert History + Load more
    PromptBreadcrumb.js                CLI-প্রম্পট স্টাইলের ব্রেডক্রাম্ব (সব ভিউতে ব্যবহৃত)
    StatusDot.js                       স্ট্যাটাস ইন্ডিকেটর
  api/
    routers/route.js                   GET (লিস্ট, দুই কাইন্ড) / POST (যুক্ত করা, kind ভ্যালিডেশন সহ)
    routers/[id]/route.js              GET / PATCH / DELETE — যেকোনো কাইন্ডের রাউটার
    routers/[id]/discover/route.js     Junos LR ডিসকভারি (MikroTik এ 400 রিটার্ন করে)
    check/route.js                     Junos: ping/interfaces/BGP চালানো
    alerts/route.js                    সব MikroTik রাউটার মিলিয়ে Alert History (GET, offset/limit পেজিনেশন)
    mikrotik/check/route.js            MikroTik: একটা রাউটারের সব target check + Telegram alert + alert-log এ লগ
    mikrotik/check-all/route.js        MikroTik: সব রাউটার একসাথে (parallel) check + alert-log এ লগ
    mikrotik/ping/route.js             MikroTik: ad-hoc single-host ping
    mikrotik/bandwidth/route.js        MikroTik: ad-hoc single-interface bandwidth
    mikrotik/interfaces/route.js       MikroTik: ইন্টারফেস লিস্ট (Interface Bandwidth ট্যাবের ড্রপডাউনের জন্য)
    mikrotik/bgp/route.js              MikroTik: BGP পিয়ার/সেশন সারাংশ (v6+v7 দুটোই)
    mikrotik/telegram/route.js         MikroTik: টেস্ট অ্যালার্ট পাঠানো
    mikrotik/[id]/targets/route.js     MikroTik: একটা রাউটারের targets[] লিস্ট GET/PUT
lib/
  router-store.js                      JSON ফাইল-ব্যাকড ইউনিফাইড স্টোর — kind অনুযায়ী শেপ আলাদা
  alert-log.js                         JSON ফাইল-ব্যাকড Alert History স্টোর (সব রাউটার মিলিয়ে, পেজিনেটেড read)
  junos-ssh.js / junos-telnet.js / junos-snmp.js / junos-client.js   Junos ক্লায়েন্ট (অপরিবর্তিত)
  mikrotik-client.js                   MikroTik ক্লায়েন্ট — ping/bandwidth/telegram/check + interface list ও BGP summary
data/
  routers.json                         সংরক্ষিত রাউটার লিস্ট, দুই কাইন্ডই একসাথে (গিট-ইগনোর্ড)
  alert-log.json                       সব MikroTik রাউটারের Alert History (গিট-ইগনোর্ড)
```

## পুরনো প্রজেক্ট থেকে কী বদলেছে

- Express সার্ভার (`abnet-backend/server.js`) আর চালানোর দরকার নেই — তার
  সব লজিক (`routerosCall`, `routerosApiCall`, ping, bandwidth, telegram,
  check) এখন `lib/mikrotik-client.js`-এ এবং `app/api/mikrotik/*`
  রুটগুলোতে আছে।
- `ab-net-noc-dashboard.html`-এর localStorage-ভিত্তিক target/router তালিকা
  এখন সার্ভার-সাইড `data/routers.json`-এ — তাই ব্রাউজার/ডিভাইস বদলালেও
  ডেটা হারাবে না, এবং একাধিক ব্যবহারকারী একই ডেটা দেখতে পারবে।
- দুই প্রজেক্টের `.env`/`targets.json`-এ যা manually এডিট করতে হতো তা এখন
  UI থেকেই (Add Router ফর্ম, Targets সেকশন) করা যায়।
