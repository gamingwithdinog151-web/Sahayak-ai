import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, PlayCircle, RotateCcw } from 'lucide-react';
import Modal from '../components/Modal.jsx';
import { useApp } from '../context/AppContext.jsx';
import { SHELF_PRODUCTS } from '../lib/shelfCatalog.js';

const SHELF_PACKS = [
  [
    { color: '#e33f3a', h: 'h-14' },
    { color: '#e33f3a', h: 'h-14' },
    { color: '#f2c22d', h: 'h-14' },
    { gap: true },
    { color: '#3878cc', h: 'h-14' },
  ],
  [
    { color: '#e96b25', h: 'h-12' },
    { color: '#e96b25', h: 'h-12' },
    { color: '#1fa65f', h: 'h-10' },
    { color: '#d63242', h: 'h-12' },
    { gap: true },
  ],
  [
    { color: '#eec738', h: 'h-11' },
    { color: '#4d73bb', h: 'h-12' },
    { color: '#4d73bb', h: 'h-12' },
    { color: '#e55530', h: 'h-12' },
    { color: '#e55530', h: 'h-12' },
  ],
];

const DEMO_RESULTS = [
  SHELF_PRODUCTS[0],
  SHELF_PRODUCTS[1],
  SHELF_PRODUCTS[3],
].map((p) => ({
  name: p.name,
  note: `${p.distributor} · ${p.caseSize} × ₹${p.rate.toFixed(2)} = ₹${Math.round(p.caseSize * p.rate)}`,
  delta: `${p.capacity} → ${p.stock}`,
  order: `Order ${p.caseSize}`,
}));

export default function LandingPage() {
  const { user } = useApp();
  const navigate = useNavigate();
  const [demoOpen, setDemoOpen] = useState(false);
  const [demoProgress, setDemoProgress] = useState(0);
  const [demoStatus, setDemoStatus] = useState('Starting shelf capture…');
  const [demoRunning, setDemoRunning] = useState(false);
  const [shownResults, setShownResults] = useState(0);
  const timersRef = useRef([]);

  const clearTimers = () => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  };

  const runDemo = () => {
    clearTimers();
    setDemoProgress(0);
    setShownResults(0);
    setDemoRunning(true);
    setDemoStatus('Capturing sharp shelf frames…');

    const schedule = (fn, ms) => {
      const id = window.setTimeout(fn, ms);
      timersRef.current.push(id);
    };

    schedule(() => {
      setDemoProgress(28);
      setDemoStatus('Stitching shelf rows with OpenCV…');
    }, 550);
    schedule(() => {
      setDemoProgress(56);
      setDemoStatus('Detecting products and empty shelf gaps…');
    }, 1350);
    schedule(() => {
      setDemoProgress(80);
      setDemoStatus('Comparing counts against previous inventory…');
    }, 2200);
    schedule(() => {
      setDemoProgress(100);
      setDemoRunning(false);
      setDemoStatus('Explainable WhatsApp draft order ready in 4.1 seconds.');
      DEMO_RESULTS.forEach((_, idx) => {
        schedule(() => setShownResults(idx + 1), idx * 240);
      });
    }, 3100);
  };

  useEffect(() => () => clearTimers(), []);

  const primaryCta = () => navigate(user ? '/app' : '/login');

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f5f1e8]">
      {/* Top Navbar */}
      <nav className="fixed inset-x-0 top-0 z-40 h-[70px] border-b border-white/10 bg-[#09090b]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-6 px-5">
          <a href="#hero" className="font-display flex items-center gap-2.5 text-xl font-bold tracking-tight">
            <span className="font-devanagari grid h-9 w-9 place-items-center rounded-xl border border-[#ff8a1e]/35 bg-[#ff8a1e]/10 text-xl text-[#ff8a1e]">
              स
            </span>
            Sahayak
          </a>

          <div className="hidden items-center gap-7 text-xs font-semibold text-[#99959f] md:flex">
            <a href="#features" className="hover:text-[#f5f1e8]">Features</a>
            <a href="#how" className="hover:text-[#f5f1e8]">How it works</a>
            <a href="#technology" className="hover:text-[#f5f1e8]">Technology</a>
          </div>

          <div className="flex items-center gap-2.5">
            {user ? (
              <Link
                to="/app"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#ff8a1e] px-4 text-xs font-bold text-[#1b0e02] transition hover:bg-[#ff9c3c]"
              >
                Open Workspace
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="hidden h-10 items-center rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold text-[#f5f1e8] transition hover:bg-white/10 sm:inline-flex"
                >
                  Log in
                </Link>
                <button
                  type="button"
                  onClick={primaryCta}
                  className="inline-flex h-10 items-center rounded-xl bg-[#ff8a1e] px-4 text-xs font-bold text-[#1b0e02] shadow-[0_12px_32px_rgba(255,138,30,0.22)] transition hover:bg-[#ff9c3c]"
                >
                  Try Sahayak
                </button>
              </>
            )}
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <header id="hero" className="flex min-h-screen items-center overflow-hidden pt-28 pb-16">
        <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 lg:grid-cols-[minmax(0,1fr)_440px]">
          <div className="text-center lg:text-left">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#00d47e]/25 bg-[#00d47e]/5 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#00d47e]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#00d47e] shadow-[0_0_10px_#00d47e]" />
              Shelf intelligence for Indian kirana shops
            </div>

            <h1 className="font-display mb-6 text-5xl leading-[0.98] font-bold tracking-[-0.055em] sm:text-6xl lg:text-7xl">
              Your shelf is the <span className="text-[#ff8a1e]">inventory system.</span>
            </h1>

            <p className="mx-auto mb-8 max-w-xl text-base leading-relaxed text-[#99959f] sm:text-lg lg:mx-0">
              Pan your phone across the shelf. Sahayak detects products, counts what changed and prepares an explainable WhatsApp order in seconds.
            </p>

            <div className="mb-6 flex flex-wrap justify-center gap-3 lg:justify-start">
              <button
                type="button"
                onClick={primaryCta}
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-[#ff8a1e] px-5 text-sm font-bold text-[#1b0e02] shadow-[0_12px_35px_rgba(255,138,30,0.25)] transition hover:-translate-y-0.5 hover:bg-[#ff9c3c]"
              >
                Start scanning
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setDemoOpen(true);
                  runDemo();
                }}
                className="inline-flex h-12 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 text-sm font-bold text-[#f5f1e8] transition hover:-translate-y-0.5 hover:bg-white/10"
              >
                <PlayCircle className="h-4 w-4" />
                Watch demo
              </button>
            </div>

            <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs font-semibold text-[#99959f] lg:justify-start">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-[#00d47e]" />
                Works on Android & iPhone browsers
              </span>
              <span>Offline scan queue</span>
              <span>English + हिन्दी</span>
            </div>
          </div>

          {/* Animated Smartphone Shelf Scanner Mockup */}
          <div className="relative mx-auto grid min-h-[540px] w-full max-w-[420px] place-items-center">
            <div className="pointer-events-none absolute h-[460px] w-[460px] rounded-full border border-[#ff8a1e]/15">
              <div className="absolute inset-12 rounded-full border border-dashed border-white/10" />
              <div className="absolute inset-28 rounded-full border border-[#00d47e]/15" />
            </div>

            <div className="animate-phone-float relative z-10 h-[510px] w-[256px] rounded-[38px] border border-[#37373f] bg-[#050507] p-2 shadow-[0_30px_90px_rgba(0,0,0,0.65)]">
              <div className="absolute left-1/2 top-4 z-20 h-5 w-20 -translate-x-1/2 rounded-full bg-[#050507]" />
              <div className="relative h-full overflow-hidden rounded-[30px] bg-gradient-to-br from-[#273229] to-[#121814]">
                <div className="absolute inset-x-3 top-11 z-10 flex items-center justify-between text-[9px] font-bold">
                  <span>Sharma General Store</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#00d47e]" />
                    Scanning
                  </span>
                </div>

                <div className="absolute inset-x-3 top-20 bottom-24 grid grid-rows-3 gap-2.5 rounded-lg bg-white/[0.03] p-2.5">
                  {SHELF_PACKS.map((row, rIdx) => (
                    <div key={rIdx} className="flex items-end gap-1 border-b-[5px] border-[#5f503b] px-1 pb-1.5">
                      {row.map((cell, cIdx) =>
                        cell.gap ? (
                          <div
                            key={cIdx}
                            className="grid h-12 w-7 shrink-0 place-items-center rounded border border-dashed border-[#ff5f57] bg-[#ff5f57]/10 text-[6px] font-black text-[#ff5f57]"
                          >
                            GAP
                          </div>
                        ) : (
                          <div
                            key={cIdx}
                            style={{ backgroundColor: cell.color }}
                            className={`relative flex-1 overflow-hidden rounded-t ${cell.h} shadow-[inset_0_-10px_rgba(0,0,0,0.14)]`}
                          >
                            <span className="absolute left-[15%] top-1.5 h-1.5 w-[70%] rounded-sm bg-white/60" />
                          </div>
                        )
                      )}
                    </div>
                  ))}
                </div>

                <div className="animate-scan-beam absolute inset-x-2 z-20 h-0.5 bg-[#ff8a1e] shadow-[0_0_16px_4px_rgba(255,138,30,0.65)]" />

                <div className="absolute inset-x-3 bottom-16 text-center text-[9px] font-bold text-white">
                  Hold steady & move slowly
                  <span className="font-devanagari block text-[8px] font-medium text-white/60">
                    बटन दबाकर धीरे-धीरे चलें
                  </span>
                </div>
                <div className="absolute bottom-3.5 left-1/2 h-10 w-10 -translate-x-1/2 rounded-full border-4 border-white bg-[#ff8a1e]" />
              </div>
            </div>

            <div className="absolute right-0 top-14 z-20 rounded-2xl border border-white/15 bg-[#141419]/90 px-3.5 py-2.5 shadow-xl backdrop-blur-md">
              <strong className="font-display block text-lg leading-tight text-[#00d47e]">34 items</strong>
              <span className="text-[9px] font-bold uppercase tracking-wider text-[#99959f]">Detected</span>
            </div>

            <div className="absolute bottom-16 left-0 z-20 rounded-2xl border border-white/15 bg-[#141419]/90 px-3.5 py-2.5 shadow-xl backdrop-blur-md sm:-left-4">
              <strong className="font-display block text-lg leading-tight text-[#ff8a1e]">₹1,486</strong>
              <span className="text-[9px] font-bold uppercase tracking-wider text-[#99959f]">Draft order</span>
            </div>
          </div>
        </div>
      </header>

      {/* Metrics Strip */}
      <div className="border-y border-white/10 bg-[#111115]/75">
        <div className="mx-auto grid max-w-6xl grid-cols-2 divide-y divide-white/10 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          {[
            ['30 sec', 'Shelf photo to draft order'],
            ['30 days', 'Sales rate movement history'],
            ['Offline', 'IndexedDB queue, auto-sync later'],
            ['Explainable', 'Every reorder quantity shows why'],
          ].map(([big, label]) => (
            <div key={big} className="flex items-center gap-3 p-6">
              <strong className="font-display text-2xl font-bold text-[#ff8a1e]">{big}</strong>
              <span className="text-xs leading-snug text-[#99959f]">{label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Features */}
      <section id="features" className="py-24">
        <div className="mx-auto max-w-6xl px-5">
          <div className="mb-12 max-w-2xl">
            <div className="mb-3 text-xs font-extrabold uppercase tracking-[0.12em] text-[#ff8a1e]">
              Built for the kirana counter
            </div>
            <h2 className="font-display mb-4 text-4xl font-bold tracking-tight sm:text-5xl">
              Inventory work without inventory software.
            </h2>
            <p className="text-base text-[#99959f]">
              Sahayak fits the way a neighbourhood store already runs: inspect the shelf visually, compare what sold, and place the next order on WhatsApp.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['01', 'Pan instead of count', 'Capture live camera photos or upload multi-row shelf shots. Review counts before saving.'],
              ['02', 'Detect shelf changes', 'Compare current counts against previous scans and highlight empty shelf gaps immediately.'],
              ['03', 'Offline scan queue', 'Queue shelf photos safely in IndexedDB when network drops and auto-sync when online.'],
              ['04', 'WhatsApp order ready', 'Edit quantities by pack size and open a pre-filled WhatsApp order for your distributor.'],
            ].map(([num, title, desc]) => (
              <article
                key={num}
                className="rounded-2xl border border-white/10 bg-[#111115] p-6 transition hover:-translate-y-1 hover:border-[#ff8a1e]/30"
              >
                <div className="mb-10 grid h-11 w-11 place-items-center rounded-xl border border-[#ff8a1e]/25 bg-[#ff8a1e]/10 text-xs font-extrabold text-[#ff8a1e]">
                  {num}
                </div>
                <h3 className="mb-2 text-lg font-bold">{title}</h3>
                <p className="text-xs leading-relaxed text-[#99959f]">{desc}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="border-y border-white/10 bg-[#0e0e12]/80 py-24">
        <div className="mx-auto max-w-6xl px-5">
          <div className="mb-12 max-w-xl">
            <div className="mb-3 text-xs font-extrabold uppercase tracking-[0.12em] text-[#ff8a1e]">
              The shopkeeper flow
            </div>
            <h2 className="font-display text-4xl font-bold tracking-tight sm:text-5xl">
              From shelf to order in three steps.
            </h2>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            {[
              ['1', 'Scan the shelf', 'Open your mobile or laptop camera, capture shelf rows, and let OpenCV verify sharpness & stitch overlaps.'],
              ['2', 'Verify & update stock', 'Review AI counts, fix any uncertain labels, and confirm to update PostgreSQL inventory with full audit history.'],
              ['3', 'Send on WhatsApp', 'Adjust pack-rounded quantities, preview the message with estimated total, and launch WhatsApp to the distributor.'],
            ].map(([n, title, desc]) => (
              <article key={n} className="rounded-2xl border border-white/10 bg-[#111115] p-7">
                <div className="font-display mb-5 grid h-12 w-12 place-items-center rounded-2xl bg-[#ff8a1e] text-xl font-bold text-[#1b0e02]">
                  {n}
                </div>
                <h3 className="mb-2 text-lg font-bold">{title}</h3>
                <p className="text-sm text-[#99959f]">{desc}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Technology */}
      <section id="technology" className="py-24">
        <div className="mx-auto max-w-6xl px-5">
          <div className="mb-12 max-w-2xl">
            <div className="mb-3 text-xs font-extrabold uppercase tracking-[0.12em] text-[#ff8a1e]">
              Beyond the model
            </div>
            <h2 className="font-display mb-4 text-4xl font-bold tracking-tight sm:text-5xl">
              The model observes. Sahayak decides.
            </h2>
            <p className="text-base text-[#99959f]">
              FastAPI + OpenCV handles image validation, stitching, and gap texture detection; Gemini Vision, RapidOCR, and YOLO identify products; PostgreSQL computes reorder math.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['1', 'Validate & Stitch', 'OpenCV checks blur & brightness and stitches overlapping shelf photos into one panorama.'],
              ['2', 'Detect & OCR', 'YOLO product proposals, RapidOCR label reading, and OpenCV empty-shelf gap detection.'],
              ['3', 'Gemini Vision', 'Multimodal product naming, facing counts, confidence scores, and catalogue matching.'],
              ['4', 'Explainable Forecast', 'Real stock consumption rate + lead days + pack rounding produces transparent order advice.'],
            ].map(([n, title, desc]) => (
              <article key={n} className="rounded-2xl border border-white/10 bg-[#111115] p-6">
                <div className="mb-8 grid h-11 w-11 place-items-center rounded-xl border border-[#00d47e]/25 bg-[#00d47e]/10 text-sm font-extrabold text-[#00d47e]">
                  {n}
                </div>
                <h3 className="mb-2 text-lg font-bold">{title}</h3>
                <p className="text-xs leading-relaxed text-[#99959f]">{desc}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* CTA Band */}
      <div className="px-5 pb-24">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 rounded-3xl bg-[#ff8a1e] p-10 text-[#1b0e02] sm:flex-row sm:items-center sm:p-12">
          <div>
            <h2 className="font-display mb-2 text-3xl font-bold tracking-tight sm:text-4xl">
              Walk the shelf. Send the order.
            </h2>
            <p className="font-semibold text-[#1b0e02]/75">
              Sign in with Demo OTP mode and load Sharma General Store in one click.
            </p>
          </div>
          <button
            type="button"
            onClick={primaryCta}
            className="shrink-0 rounded-xl bg-[#09090b] px-6 py-3.5 text-sm font-bold text-[#f5f1e8] transition hover:bg-[#18181e]"
          >
            Open Sahayak
          </button>
        </div>
      </div>

      {/* Footer */}
      <footer className="border-t border-white/10 bg-[#070709] py-10 text-xs text-[#99959f]">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-5 sm:flex-row sm:items-center">
          <div className="font-display flex items-center gap-2 text-base font-bold text-[#f5f1e8]">
            <span className="font-devanagari grid h-8 w-8 place-items-center rounded-lg border border-[#ff8a1e]/35 bg-[#ff8a1e]/10 text-[#ff8a1e]">
              स
            </span>
            Sahayak AI
          </div>
          <span>© 2026 Sahayak AI · Your shelf is the inventory system.</span>
        </div>
      </footer>

      {/* Interactive Watch Demo Modal */}
      <Modal
        open={demoOpen}
        onClose={() => {
          clearTimers();
          setDemoOpen(false);
        }}
        title="Live shelf-to-order walkthrough"
        subtitle={demoStatus}
      >
        <div className="relative mb-4 min-h-[210px] overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#212b23] to-[#121712] p-4">
          <div className="grid grid-rows-2 gap-3">
            {SHELF_PACKS.slice(0, 2).map((row, rIdx) => (
              <div key={rIdx} className="flex items-end gap-2 border-b-[5px] border-[#5f503b] px-2 pb-2">
                {row.map((cell, cIdx) =>
                  cell.gap ? (
                    <div
                      key={cIdx}
                      className="grid h-14 w-12 shrink-0 place-items-center rounded border border-dashed border-[#ff5f57] bg-[#ff5f57]/10 text-[9px] font-black text-[#ff5f57]"
                    >
                      GAP
                    </div>
                  ) : (
                    <div key={cIdx} style={{ backgroundColor: cell.color }} className="h-16 flex-1 rounded-t" />
                  )
                )}
              </div>
            ))}
          </div>
          {demoRunning && (
            <div className="animate-scan-beam absolute inset-x-3 h-0.5 bg-[#ff8a1e] shadow-[0_0_16px_4px_rgba(255,138,30,0.65)]" />
          )}
        </div>

        <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-[#202027]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#ff8a1e] to-[#00d47e] transition-all duration-300"
            style={{ width: `${demoProgress}%` }}
          />
        </div>

        <div className="space-y-2">
          {DEMO_RESULTS.map((r, idx) => (
            <div
              key={r.name}
              className={`grid grid-cols-[1fr_auto_auto] items-center gap-3 rounded-xl border border-white/10 bg-[#18181e] p-3 transition-all duration-300 ${
                idx < shownResults ? 'translate-x-0 opacity-100' : '-translate-x-2 opacity-0'
              }`}
            >
              <div>
                <div className="text-xs font-bold text-[#f5f1e8]">{r.name}</div>
                <div className="text-[11px] text-[#99959f]">{r.note}</div>
              </div>
              <span className="text-xs font-extrabold text-[#ff5f57]">{r.delta}</span>
              <span className="rounded-lg bg-[#ff8a1e]/15 px-2.5 py-1 text-[11px] font-extrabold text-[#ff8a1e]">
                {r.order}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={runDemo}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold hover:bg-white/10"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Replay
          </button>
          <button
            type="button"
            onClick={() => {
              clearTimers();
              setDemoOpen(false);
              primaryCta();
            }}
            className="inline-flex h-10 items-center rounded-xl bg-[#ff8a1e] px-4 text-xs font-bold text-[#1b0e02] hover:bg-[#ff9c3c]"
          >
            Try live dashboard
          </button>
        </div>
      </Modal>
    </div>
  );
}
