#!/bin/bash
#
# bgp-auto-check-cron.sh
#
# এই স্ক্রিপ্টটা /api/bgp-auto-check endpoint কল করে, যেটা সব রাউটারের
# BGP পিয়ার চেক করে এবং down পিয়ার থাকলে (বা সব ঠিক থাকলে BGP OK)
# Telegram-এ notify করে দেয়। এটা ব্রাউজার ছাড়াই, সার্ভার থেকে সরাসরি কাজ করে।
#
# ব্যবহার:
#   ১. এই স্ক্রিপ্টটা প্রজেক্টের রুটে রাখুন (noc-dashboard/ এর ভিতরে)
#   ২. চালানোর অনুমতি দিন:  chmod +x bgp-auto-check-cron.sh
#   ৩. ম্যানুয়ালি টেস্ট করুন:  ./bgp-auto-check-cron.sh
#   ৪. cron এ বসান (প্রতি ৫ মিনিট পরপর চেক করার জন্য):
#        crontab -e
#      নিচের লাইনটা যুক্ত করুন (পাথ আপনার আসল প্রজেক্ট পাথ দিয়ে বদলে দিন):
#        */5 * * * * /var/www/noc-dashboard/bgp-auto-check-cron.sh >> /var/www/noc-dashboard/data/bgp-cron.log 2>&1

set -uo pipefail

# এই অ্যাপ যে পোর্টে চলছে
BGP_URL="http://localhost:3000/api/bgp-auto-check"
PING_URL="http://localhost:3000/api/mikrotik/check-all"

TIMESTAMP="$(date '+%Y-%m-%d %H:%M:%S')"

# ১. BGP পিয়ার চেক (সব MikroTik + Junos রাউটার)
BGP_RESPONSE=$(curl -s -m 30 "$BGP_URL")
BGP_STATUS=$?

if [ $BGP_STATUS -ne 0 ]; then
    echo "[$TIMESTAMP] ❌ BGP check ব্যর্থ (curl exit code: $BGP_STATUS) — অ্যাপ চলছে কিনা চেক করুন।"
else
    echo "[$TIMESTAMP] ✅ BGP auto-check চালানো হলো। Response: $BGP_RESPONSE"
fi

# ২. সব MikroTik এর Ping/Target চেক (loss, latency, bandwidth অ্যালার্ট)
PING_RESPONSE=$(curl -s -m 60 -X POST "$PING_URL")
PING_STATUS=$?

if [ $PING_STATUS -ne 0 ]; then
    echo "[$TIMESTAMP] ❌ MikroTik ping check ব্যর্থ (curl exit code: $PING_STATUS)"
else
    echo "[$TIMESTAMP] ✅ MikroTik ping check চালানো হলো।"
fi

