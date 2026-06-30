// lib/junos-snmp.js
//
// net-snmp দিয়ে IF-MIB থেকে ইন্টারফেস স্ট্যাটাস ও byte counter পোল করে।
// SNMP দিয়ে ping/traceroute সম্ভব না (এটা active probe-এর কাজ, polling-এর নয়)
// তাই এই মডিউল শুধু ইন্টারফেস/bandwidth-এর জন্য ব্যবহার হবে।

import snmp from "net-snmp";

const OID = {
  ifDescr: "1.3.6.1.2.1.2.2.1.2",
  ifOperStatus: "1.3.6.1.2.1.2.2.1.8",
  ifInOctets: "1.3.6.1.2.1.2.2.1.10",
  ifOutOctets: "1.3.6.1.2.1.2.2.1.16",
};

function walk(session, oid) {
  return new Promise((resolve, reject) => {
    const results = {};
    session.subtree(
      oid,
      20,
      (varbinds) => {
        for (const vb of varbinds) {
          if (snmp.isVarbindError(vb)) continue;
          const idx = vb.oid.split(".").pop();
          results[idx] = vb.value;
        }
      },
      (error) => {
        if (error) reject(error);
        else resolve(results);
      }
    );
  });
}

export async function snmpInterfaces({ host, port = 161, community = "public" }) {
  const session = snmp.createSession(host, community, {
    port,
    timeout: 5000,
    retries: 1,
    version: snmp.Version2c,
  });

  try {
    const [descr, oper, inOct, outOct] = await Promise.all([
      walk(session, OID.ifDescr),
      walk(session, OID.ifOperStatus),
      walk(session, OID.ifInOctets),
      walk(session, OID.ifOutOctets),
    ]);

    const interfaces = Object.keys(descr).map((idx) => ({
      index: idx,
      name: descr[idx]?.toString?.() ?? String(descr[idx]),
      status: oper[idx] === 1 ? "up" : oper[idx] === 2 ? "down" : "unknown",
      inOctets: Number(inOct[idx] ?? 0),
      outOctets: Number(outOct[idx] ?? 0),
    }));

    return interfaces;
  } finally {
    session.close();
  }
}
