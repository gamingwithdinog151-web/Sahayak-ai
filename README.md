# 🛒 Sahayak AI – Shelf to Smart Inventory

### Your shelf is the inventory system.

Sahayak AI is an AI-powered inventory management prototype designed to simplify stock management and restocking for small Kirana stores in India.

Instead of manually checking every product and writing orders by hand, Sahayak AI streamlines inventory management through visual 3D shelf tracking, AI-assisted shelf photo scanning, explainable restock calculations, and WhatsApp-based distributor order preparation.

> 🚀 **Built as a prototype for participation in the IQ Hackathon.**

---
Protype url :https://sahayak-ai-iq-y9i7.onrender.com/app

## 📌 Table of Contents

- [About the Project](#-about-the-project)
- [IQ Hackathon Participation](#-iq-hackathon-participation)
- [Problem Statement](#-problem-statement)
- [Our Solution](#-our-solution)
- [Key Features](#-key-features)
- [How It Works](#️-how-it-works)
- [Technology Stack](#-technology-stack)
- [Screenshots](#️-screenshots)
- [Positive Points (+)](#-positive-points-)
- [Current Limitations (−)](#️-current-limitations-)
- [Future Improvements](#-future-improvements)
- [Project Structure](#-project-structure)
- [Getting Started](#-getting-started)
- [Demo Login](#-demo-login)
- [Deployment](#-deployment)
- [Team Members](#-team-members)
- [Acknowledgements](#-acknowledgements)
- [Project Status](#-project-status)

---

## 💡 About the Project

Small Kirana shop owners often manage their inventory manually. Checking shelf stock, spotting hidden back-row shortages or expiring batches, and preparing separate orders for multiple distributors can take considerable time every week.

**Sahayak AI** aims to make this process simpler by turning a shop's shelves into a visual inventory management system.

The project demonstrates an end-to-end workflow where shopkeepers can inspect a 3D interactive shelf twin, scan or upload shelf photos, review detected stock changes and empty gaps, manage their product catalogue, and prepare distributor-split restocking orders through WhatsApp.

Our vision is to make smart inventory management accessible to neighbourhood stores without requiring expensive POS hardware.

---

## 🏆 IQ Hackathon Participation

We developed Sahayak AI as our prototype project for participation in the **IQ Hackathon**.

Our goal was to explore how computer vision, modern web technologies, and explainable restocking logic could solve a practical problem faced by small retail business owners in India.

Through this project, we focused on:

- Identifying a real-world inventory challenge in Indian Kirana stores.
- Exploring AI-based shelf intelligence (OpenCV image quality & gap checks + multimodal Gemini Vision).
- Designing an intuitive visual inventory experience (3D Shelf Depth Twin, English + हिन्दी UI, and voice order readout).
- Making distributor restocking effortless through formatted WhatsApp messages.
- Building a working full-stack prototype ready for cloud deployment.

This project represents our idea, implementation, and learning experience during the hackathon.

---

## 🎯 Problem Statement

Small retail shop owners face several everyday inventory challenges:

- Manual stock counting across crowded shelves takes time.
- Products running out of stock or expiring in back rows may go unnoticed.
- Tracking multiple brands, pack sizes, and trade schemes across different suppliers is tedious.
- Preparing separate distributor orders manually is error-prone and inconvenient.
- Small businesses rarely have access to affordable, easy-to-use inventory software.

These challenges directly affect daily shop operations, working capital, and product availability.

---

## 🚀 Our Solution

Sahayak AI implements a simple five-step shelf-to-order workflow:

1. **Scan:** Capture shelf rows using a phone/laptop camera, upload shelf photos, or test with the built-in sample shelf generator.
2. **Review:** Review product counts (`boxes × depth`), confidence scores, sanity-check alerts, and empty shelf gaps before confirming.
3. **Visualise & Manage:** Inspect shelf capacity, FEFO expiry batches, and back-store overflow on the **3D Interactive Depth Twin** and product catalogue.
4. **Prepare:** Automatically calculate explainable restock quantities and split draft orders by distributor (with trade schemes and godown overrides).
5. **Order:** Preview, listen to (English/Hindi speech), copy, or open the formatted order directly in WhatsApp (`wa.me`).

Our goal is to reduce manual inventory effort while keeping the shopkeeper in full control of every restock decision.

---

## ✨ Key Features

### 1. Smart Dashboard & 3D Interactive Depth Twin
- Real-time KPI summary (Total Products, Running Low, Out of Stock, Pending Orders, Inventory Value).
- Interactive **3D Shelf Depth Twin** (React Three Fiber) with **X-Ray Depth View** toggle switch, **FEFO Freshness / Expiry Heatmap**, hover/pin product detail cards, and animated pack drop-ins.
- Built-in **Simulated Photo Detection View** synced to the exact same product data, plus 14-day consumption & delivery charts.

### 2. AI Shelf Scanning & Review Workbench
- Live camera capture (`getUserMedia`), multi-row photo upload (up to 8 images), and one-click bundled sample shelf testing.
- OpenCV image quality validation (sharpness, brightness, resolution, and empty-shelf checks) and optional panorama stitching (`cv2.Stitcher_SCANS`).
- Live multimodal recognition when `GEMINI_API_KEY` is configured, or honest **Demo — simulated detection** mode for testing without API keys.
- Exact SKU matching, `< 65%` confidence **"Needs review"** gating, **"Unusual change, recount?"** sanity checks, editable depth multipliers, and IndexedDB offline scan queueing.

### 3. Product Catalogue & Barcode Lookup
- Full SKU CRUD (create, edit, delete), product photo uploads, and CSV catalogue export.
- Search by name, brand, or SKU/barcode, plus live `BarcodeDetector` camera scanning.
- Stock clamping (`0..capacity`), back-store overflow alerts, quick stock adjustments, and audited movement history.

### 4. Explainable Inventory & Auto-Split Order Engine
- 14-day rolling daily sales calculation (skipping flagged movements) with configurable **Lead Time**, **Review Cycle**, and **Safety Days**.
- Accounts for units expiring within lead time, open in-transit orders, shelf + back-store space limits, shelf-life caps, and distributor case rounding.
- Plain-English explanation on every order line (e.g., *"Sells ~1.4/day, 3 left, covers 6 days"*).
- Auto-splits draft orders by distributor with trade-scheme bonus calculation (`+FREE` units) and godown stock overrides.

### 5. WhatsApp Integration & Bilingual Accessibility
- Live formatted WhatsApp order preview with itemized rates, scheme bonuses, GST breakdown, and grand total.
- One-click message copy and WhatsApp Click-to-Chat (`wa.me`) handoff (plus optional WhatsApp Business Cloud API support).
- **English + हिन्दी** interface toggle and Web Speech voice readout of draft orders.

*Note: WhatsApp Click-to-Chat opens a prepared message in WhatsApp; the shopkeeper reviews and taps send.*

### 6. Multi-Shop, Team Roles & Settings
- Create or switch between multiple stores, or seed a realistic demo store (**Sharma General Store**) in one click.
- Owner vs. Staff role-based access control, distributor management, editable restock formula settings, and daily/audit CSV reports.

---

## ⚙️ How It Works

Our workflow follows four transparent stages:

| Stage | Description |
|---|---|
| **1. Detect** | Validate photo quality with OpenCV, stitch overlapping shelf shots, and locate product groups and empty shelf gaps. |
| **2. Identify** | Match detected packages against the shop's exact SKU catalogue (via Gemini Vision / local detectors, or clearly-labelled Demo simulation) and flag uncertain items (`< 65%` confidence or unusual stock jumps) for human review. |
| **3. Forecast** | Compute 14-day rolling daily sales from stock movement history, subtract expiring stock and open in-transit orders, and cap to case size, storage space, and shelf life. |
| **4. Explain** | Show the exact reason behind every recommended quantity and split the approved items into ready-to-share distributor WhatsApp orders. |

---

## 🧰 Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Frontend** | React 19, Vite 8, Tailwind CSS 4 | Responsive dark UI, routing, bilingual (`EN`/`हिं`) views |
| **3D Visualization** | Three.js, React Three Fiber, Drei | Interactive 3D Shelf Depth Twin, X-Ray & FEFO views |
| **Offline Storage** | IndexedDB + Safe Local Storage | Offline scan queue with auto-sync & session persistence |
| **Backend API** | Node.js, Express 4, Zod, Helmet | REST API, input validation, RBAC, rate limiting, CSV exports |
| **Authentication** | JWT + bcryptjs + Twilio Verify / Demo OTP | `+91` mobile OTP sign-in, optional password login, token revocation |
| **Database** | PostgreSQL 16 (`pg`) + PGlite fallback | Production relational storage (embedded PGlite for zero-setup local dev) |
| **AI Vision Service** | Python 3.12, FastAPI, OpenCV, Google GenAI | Image quality checks, panorama stitching, gap analysis, Gemini Vision |
| **Deployment** | Render.com (`render.yaml`), Docker Compose | Cloud Blueprint deployment & containerized local/prod setup |

---

## 🖼️ Screenshots

Add screenshots of the working prototype here:

| Page | Screenshot |
|---|---|
| Landing Page | *Add landing page screenshot* |
| Dashboard & 3D Shelf Twin | *Add dashboard & 3D twin screenshot* |
| AI Shelf Scanner | *Add scanner & photo detection screenshot* |
| Products Catalogue | *Add products page screenshot* |
| Split Draft Orders & WhatsApp Preview | *Add orders & WhatsApp preview screenshot* |
| Shop & Restock Settings | *Add settings page screenshot* |

---

## 👍 Positive Points (+)

- Addresses a real, everyday problem faced by Indian Kirana shop owners.
- Combines 3D visual shelf depth inspection, photo scanning, inventory tracking, and WhatsApp ordering in one cohesive flow.
- Single source of truth across 3D shelf twin, product cards, photo detection view, summary strip, and split draft orders.
- Honest AI UX: flags low-confidence (`< 65%`) and unusual stock changes for human confirmation instead of silently overwriting stock.
- Explainable restock math: every recommended order line explains *why* that quantity was suggested.
- Works offline-first for queued scans (IndexedDB) and supports English + हिन्दी with voice order readout.
- Zero-setup local development (embedded PGlite + Demo OTP + Sample Shelf) while ready for cloud deployment on Render PostgreSQL.

---

## ⚠️ Current Limitations (−)

Since Sahayak AI is an early-stage hackathon prototype, important limitations remain:

- **AI Vision Dependency:** Live multimodal product recognition on real uploaded shelf photos requires configuring a `GEMINI_API_KEY` (or installing optional local YOLO/OCR models). Without it, the scanner runs in clearly-labelled **Demo — simulated detection** mode on the bundled sample shelf and requires manual count entry on custom photos.
- **Demo OTP by Default:** Unless paid Twilio Verify SMS credentials are configured, login uses an on-screen **Demo OTP** rather than real SMS delivery.
- **Ephemeral Image Uploads on Free Cloud Tiers:** While all products, stock counts, scans, and orders persist in PostgreSQL, uploaded image files on Render's Free tier reset on container redeploy unless a paid Render Persistent Disk (or S3/object storage) is attached.
- **Real-World Store Validation:** Recognition accuracy across dense, dimly-lit kirana shelves, loose unpackaged staples, and varied regional packaging still requires field testing with real shopkeepers.
- **Manual WhatsApp Send:** By default, WhatsApp Click-to-Chat (`wa.me`) prepares and opens the message for the shopkeeper to send manually unless Meta WhatsApp Business Cloud API credentials are provided.

---

## 🔮 Future Improvements

We plan to develop Sahayak AI further by introducing:

- Fine-tuned Indian FMCG object-detection & packet-recognition models trained on real kirana shelf datasets.
- Cloud object storage (S3 / Cloudflare R2) for permanent shelf scan & product photo archiving on any hosting tier.
- Expanded regional language support (Telugu, Tamil, Kannada, Marathi, Bengali) alongside Hindi and English.
- Two-way WhatsApp chatbot updates so distributors can confirm deliveries or price changes directly via WhatsApp replies.
- Supplier invoice / bill OCR scanning to auto-log incoming deliveries and batch expiry dates.
- Dedicated lightweight Android PWA / mobile app with continuous video shelf panning.

---

## 📂 Project Structure

```text
sahayak-ai/
├── client/                  # React 19 + Vite + Tailwind + Three.js frontend
│   ├── src/
│   │   ├── components/      # ShelfTwin3D, ShelfPhotoDetectionView, SplitDraftOrderPanel, AppShell
│   │   ├── context/         # AppContext (auth, shops, offline sync, restock settings, i18n)
│   │   ├── lib/             # shelfCatalog (single source of truth), sampleShelf, api, offlineQueue
│   │   └── pages/           # Landing, Login, Onboarding, Dashboard, Scanner, Products, Orders, Reports, Settings
│   └── vite.config.js
├── server/                  # Node.js + Express REST API + PostgreSQL / PGlite
│   ├── src/
│   │   ├── db/              # schema.sql, PostgreSQL/PGlite adapter, migration script
│   │   ├── middleware/      # JWT auth & shop RBAC
│   │   ├── routes/          # auth, shops, products, scans, orders, dashboard
│   │   └── services/        # 14-day restock engine, exact SKU vision matcher, OTP, WhatsApp
│   └── tests/               # End-to-end Vitest + Supertest integration suite
├── ai-service/              # Python FastAPI + OpenCV + Gemini Vision microservice
│   ├── main.py
│   ├── detectors.py
│   └── test_service.py
├── render.yaml              # Render.com Blueprint (PostgreSQL 16 + AI Service + Web Service)
├── docker-compose.yml       # Full-stack Docker Compose configuration
├── package.json             # Root monorepo build, start, migrate, and test scripts
└── README.md
```

---

## 💻 Getting Started

### Prerequisites
- **Node.js** `>= 20`
- **Python** `>= 3.10`
- *(PostgreSQL is optional locally — the server uses embedded PGlite automatically when `DATABASE_URL` is left empty)*

### Installation & Running Locally

**1. Clone the repository**
```bash
git clone YOUR_GITHUB_REPOSITORY_URL
cd sahayak-ai
```

**2. Create local environment files**
```bash
cp server/.env.example server/.env
cp ai-service/.env.example ai-service/.env
```
*(Optional: add `GEMINI_API_KEY` in `ai-service/.env` to enable live Gemini Vision recognition on uploaded photos.)*

**3. Install dependencies & build**
```bash
npm run build

# Set up Python virtual environment for the AI Vision service (Windows PowerShell):
python -m venv ai-service/.venv
.\ai-service\.venv\Scripts\python.exe -m pip install -r ai-service/requirements.txt

# macOS / Linux:
# python3 -m venv ai-service/.venv && ./ai-service/.venv/bin/pip install -r ai-service/requirements.txt
```

**4. Start the services**
```bash
# Terminal 1 — FastAPI AI Vision Service (http://127.0.0.1:8000)
.\ai-service\.venv\Scripts\uvicorn.exe main:app --app-dir ai-service --host 127.0.0.1 --port 8000

# Terminal 2 — Express API + Built Web App (http://localhost:4000)
npm start

# Optional Terminal 3 — Vite Hot-Reload Dev Server (http://localhost:5173)
npm run dev:client
```

**5. Run automated tests**
```bash
npm test
.\ai-service\.venv\Scripts\python.exe .\ai-service\test_service.py
```

---

## 🔐 Demo Login

When `DEMO_OTP_MODE=true` is enabled (the default for local & hackathon demo deployments), sign in without SMS credentials:

| Field | Demo Value |
|---|---|
| **Mobile Number** | `9999999999` *(or any valid 10-digit Indian mobile starting with 6–9)* |
| **OTP** | **6-digit Demo OTP displayed directly on screen** after clicking *Send OTP* |

After logging in, click **Load Demo Shop Now** to populate **Sharma General Store** with sample Kirana products, distributors, stock history, and trade schemes.

**Note:** Demo OTP mode is clearly labelled in the UI and does not send real SMS messages unless Twilio Verify credentials are configured.

---

## 🌐 Deployment

### Live Links
- **Live Website (Render):** *Add your Render deployment URL here*
- **GitHub Repository:** *Add your GitHub repository URL here*

### Deploying on Render.com (Blueprint)
1. Push this repository to GitHub (`.gitignore` excludes `.env` files and local database/upload folders automatically).
2. Open the [Render Dashboard](https://dashboard.render.com/) → click **New +** → **Blueprint**.
3. Connect your GitHub repository. Render automatically detects [`render.yaml`](./render.yaml) and provisions:
   - **`sahayak-db`**: Managed PostgreSQL 16 database.
   - **`sahayak-ai-vision`**: Python FastAPI + OpenCV + Gemini Vision service.
   - **`sahayak-web`**: Node/Express API + compiled React frontend served from a single HTTPS domain.
4. Paste your **`GEMINI_API_KEY`** when prompted (optional for Demo mode; required for live AI recognition on custom photos) and click **Apply**.
5. Once `sahayak-web` reports **Live**, open its `.onrender.com` URL — PostgreSQL tables are initialized automatically on boot via `server/src/db/schema.sql`.

---

## 👥 Team Members

| Name | Role |
|---|---|
| *Add team member name* | *Add contribution* |
| *Add team member name* | *Add contribution* |
| *Add team member name* | *Add contribution* |

---

## 🙏 Acknowledgements

We would like to acknowledge the **IQ Hackathon** organizers, mentors, and judges for providing an opportunity to explore practical ideas, build solutions for small businesses, and learn through hands-on product development.

We also thank everyone who supported and gave feedback on this prototype.

---

## 📜 Project Status

**Current Status: Full-Stack Hackathon Prototype**

Sahayak AI is an early-stage full-stack prototype created for participation in the **IQ Hackathon**. It demonstrates our shelf-to-order workflow, 3D visual inventory twin, explainable restocking formula, and Render cloud architecture. Further real-world kirana testing, production SMS/storage integrations, and model validation are planned before commercial rollout.

---

**Made with ❤️ for small businesses in India.**

### Sahayak AI – Your shelf is the inventory system.
