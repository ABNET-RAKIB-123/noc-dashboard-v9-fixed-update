/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // ssh2 has a native binding; keep it external to the server bundle.
  webpack: (config) => {
    config.externals = [...(config.externals || []), "ssh2", "telnet-client", "net-snmp", "node-routeros"];
    return config;
  },
};

module.exports = nextConfig;
