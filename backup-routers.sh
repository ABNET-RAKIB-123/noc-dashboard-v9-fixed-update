#!/bin/bash
#
# backup-routers.sh
#
# data/routers.json এর একটা টাইমস্ট্যাম্পড ব্যাকআপ কপি নেয়, এবং পুরনো
# ব্যাকআপ (৩০ দিনের বেশি) মুছে দেয়, যাতে ফোল্ডার ভরে না যায়।
#
# ব্যবহার:
#   ১. এই স্ক্রিপ্টটা প্রজেক্টের রুটে রাখুন (noc-dashboard-updated/ এর ভিতরে)
#   ২. চালানোর অনুমতি দিন:  chmod +x backup-routers.sh
#   ৩. ম্যানুয়ালি টেস্ট করুন:  ./backup-routers.sh
#   ৪. cron এ বসান (প্রতিদিন রাত ৩টায়):
#        crontab -e
#      নিচের লাইনটা যুক্ত করুন (পাথ আপনার আসল প্রজেক্ট পাথ দিয়ে বদলে দিন):
#        0 3 * * * /home/ubuntu/noc-dashboard-updated/backup-routers.sh >> /home/ubuntu/noc-dashboard-updated/data/backups/backup.log 2>&1

set -euo pipefail

# এই স্ক্রিপ্ট যেখানে আছে, সেটাকেই প্রজেক্ট রুট ধরা হচ্ছে
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_FILE="$PROJECT_DIR/data/routers.json"
BACKUP_DIR="$PROJECT_DIR/data/backups"
TIMESTAMP="$(date +%Y-%m-%d_%H-%M-%S)"

mkdir -p "$BACKUP_DIR"

if [ ! -f "$DATA_FILE" ]; then
    echo "[$(date)] routers.json পাওয়া যায়নি ($DATA_FILE) — ব্যাকআপ স্কিপ করা হলো।"
    exit 0
fi

cp "$DATA_FILE" "$BACKUP_DIR/routers-$TIMESTAMP.json"
echo "[$(date)] ব্যাকআপ নেওয়া হলো: $BACKUP_DIR/routers-$TIMESTAMP.json"

# ৩০ দিনের পুরনো ব্যাকআপ ফাইল মুছে দেওয়া হচ্ছে
find "$BACKUP_DIR" -name "routers-*.json" -mtime +30 -delete

echo "[$(date)] ৩০ দিনের পুরনো ব্যাকআপ ক্লিনআপ সম্পন্ন।"
