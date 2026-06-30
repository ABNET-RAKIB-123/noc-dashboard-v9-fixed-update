import "./globals.css";

export const metadata = {
  title: "ইউনিফাইড NOC ড্যাশবোর্ড — MikroTik + Junos",
  description: "MikroTik (RouterOS) ও Junos (Juniper) দুই ধরনের রাউটারই একটি ড্যাশবোর্ড থেকে যুক্ত, মনিটর ও অ্যালার্ট করার জন্য",
};

export default function RootLayout({ children }) {
  return (
    <html lang="bn">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=Inter:wght@400;500;600;700&family=Hind+Siliguri:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
