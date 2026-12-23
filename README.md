# PIYAS ENTERPRISE ERP (Website + PWA + Cloud Sync)

Live website version of **PIYAS ENTERPRISE ERP** hosted on GitHub Pages.

- **Website URL:** https://jogotshongsar-dotcom.github.io/piyas-erp/
- **Offline Support:** Built-in Service Worker (`sw.js`) + Web App Manifest (`manifest.json`).
- **Cloud Sync Backend (Optional, Recommended):** See [`cloudflare-worker/worker.js`](cloudflare-worker/worker.js).

## Cloud Sync Setup (App Uninstall Korlew 100% Data Thakbe)

1. Go to [Cloudflare Dashboard](https://dash.cloudflare.com) (free account).
2. Open **Storage & Databases → KV** and create a namespace named `PIYAS_ERP_KV`.
3. Open **Workers & Pages → Create Worker**, paste the code from `cloudflare-worker/worker.js`, and click **Deploy**.
4. In the Worker's **Settings → Bindings**, add a **KV Namespace Binding**:
   - **Variable name:** `ERP_KV`
   - **KV namespace:** `PIYAS_ERP_KV`
5. Copy the Worker URL (for example `https://piyas-erp-sync.your-name.workers.dev`).
6. Open the ERP app/website → **সেটিং ও ব্যাকআপ (Settings & Backup)** → paste the URL in **ক্লাউড সিঙ্ক URL** → click **এখনই সিঙ্ক (Sync now)**.

Once connected, every change syncs automatically to Cloudflare KV, so your data stays safe even if you uninstall the app, switch phones, or open it from a computer browser.

> **Security tip:** Consider adding a secret path/token or Cloudflare Access if you want to restrict who can access your Worker URL.
