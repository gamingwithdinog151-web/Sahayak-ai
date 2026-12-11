import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FlipHorizontal2,
  ImagePlus,
  Layers,
  Plus,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  Trash2,
  Upload,
  VideoOff,
  WifiOff,
  XCircle,
} from 'lucide-react';
import AuthImage from '../components/AuthImage.jsx';
import { useApp } from '../context/AppContext.jsx';
import { apiFetch } from '../lib/api.js';
import { formatShortDate } from '../lib/format.js';
import { enqueueOfflineScan, listOfflineScans, syncOfflineScans } from '../lib/offlineQueue.js';
import { generateSampleShelfFile } from '../lib/sampleShelf.js';
import { SHELF_PRODUCTS, boxesOverlap, clampShelfStock } from '../lib/shelfCatalog.js';

const STAGES = [
  'Validating photo quality (OpenCV)',
  'Stitching overlapping shelf rows',
  'Detecting packaged products & gaps',
  'Matching against shop catalogue',
  'Building stock deltas & order preview',
];

export default function ScannerPage() {
  const { activeShopId, aiStatus, online, refreshShopData, refreshQueueCount, toast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);

  const [cameraOn, setCameraOn] = useState(false);
  const [facingMode, setFacingMode] = useState('environment');
  const [photos, setPhotos] = useState([]); // { file, previewUrl }
  const [stitch, setStitch] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [stageIdx, setStageIdx] = useState(-1);

  const [scanData, setScanData] = useState(null); // { scan, items }
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [products, setProducts] = useState([]);
  const [pastScans, setPastScans] = useState([]);
  const [offlineQueue, setOfflineQueue] = useState([]);
  const [postConfirmRecs, setPostConfirmRecs] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [manualItem, setManualItem] = useState({ label: '', brand: '', count: 1, productId: '' });

  // Automatically default Demo Vision Mode to ON if Gemini/OCR/YOLO are absent
  useEffect(() => {
    if (aiStatus && aiStatus.reachable && !aiStatus.gemini && !aiStatus.ocr && !aiStatus.yolo) {
      setDemoMode(true);
    }
  }, [aiStatus]);

  const loadMetadata = useCallback(async () => {
    if (!activeShopId) return;
    try {
      const [prodRes, scansRes, queued] = await Promise.all([
        apiFetch('/api/products'),
        apiFetch('/api/scans'),
        listOfflineScans(activeShopId).catch(() => []),
      ]);
      setProducts(prodRes.products || []);
      setPastScans(scansRes.scans || []);
      setOfflineQueue(queued);
    } catch {
      // Ignore when offline
    }
  }, [activeShopId]);

  const loadScanById = useCallback(async (id) => {
    if (!id) return;
    try {
      const data = await apiFetch(`/api/scans/${id}`);
      setScanData(data);
      setActiveImgIdx(0);
      setPostConfirmRecs(null);
    } catch (err) {
      toast(err.message, 'error');
    }
  }, [toast]);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    const id = searchParams.get('id');
    if (id && activeShopId) loadScanById(id);
  }, [searchParams, activeShopId, loadScanById]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOn(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startCamera = async (mode = facingMode) => {
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      setCameraOn(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 40);
    } catch {
      toast('Could not open camera. You can upload photos or use the sample shelf image.', 'error');
    }
  };

  const captureFrame = () => {
    const v = videoRef.current;
    if (!v || v.readyState < 2) return;
    if (photos.length >= 8) {
      toast('Maximum 8 shelf photos per scan.', 'warning');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth || 1280;
    canvas.height = v.videoHeight || 720;
    canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const file = new File([blob], `camera-row-${photos.length + 1}.jpg`, { type: 'image/jpeg' });
      setPhotos((prev) => [...prev, { file, previewUrl: URL.createObjectURL(file), isSample: false }]);
    }, 'image/jpeg', 0.92);
  };

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || []).slice(0, 8 - photos.length);
    if (!incoming.length) return;
    setPhotos((prev) => [
      ...prev,
      ...incoming.map((file) => ({ file, previewUrl: URL.createObjectURL(file), isSample: false })),
    ]);
  };

  const loadSamplePhoto = async () => {
    const file = await generateSampleShelfFile(SHELF_PRODUCTS);
    setPhotos([{ file, previewUrl: URL.createObjectURL(file), isSample: true }]);
    toast('Bundled sample shelf image loaded. Click "Analyze Shelf Now" to run demo.');
  };

  const removePhoto = (idx) => {
    setPhotos((prev) => {
      const target = prev[idx];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const analyzePhotos = async () => {
    if (!photos.length) {
      toast('Capture or upload at least one shelf photo first.', 'warning');
      return;
    }
    const rawFiles = photos.map((p) => p.file);

    if (!navigator.onLine) {
      await enqueueOfflineScan({ shopId: activeShopId, stitch, demoMode, files: rawFiles });
      await refreshQueueCount(activeShopId);
      setOfflineQueue(await listOfflineScans(activeShopId));
      setPhotos([]);
      toast('You are offline — scan saved to offline queue and will auto-sync.', 'warning');
      return;
    }

    setAnalyzing(true);
    setStageIdx(0);
    setPostConfirmRecs(null);
    const stageTimer = window.setInterval(() => {
      setStageIdx((s) => (s < STAGES.length - 1 ? s + 1 : s));
    }, 650);

    try {
      const form = new FormData();
      const hasUserPhoto = photos.some((p) => !p.isSample);
      rawFiles.forEach((f) => form.append('images', f));
      form.append('stitch', stitch ? 'true' : 'false');
      form.append('demoMode', demoMode ? 'true' : 'false');
      form.append('userPhoto', hasUserPhoto ? 'true' : 'false');

      const data = await apiFetch('/api/scans', { method: 'POST', body: form });
      setStageIdx(STAGES.length - 1);
      setScanData(data);
      setActiveImgIdx(0);
      setSearchParams({ id: String(data.scan.id) });
      await loadMetadata();
      toast('Shelf scan processed. Review detections below.');
    } catch (err) {
      if (err instanceof TypeError) {
        await enqueueOfflineScan({ shopId: activeShopId, stitch, demoMode, files: rawFiles });
        await refreshQueueCount(activeShopId);
        setOfflineQueue(await listOfflineScans(activeShopId));
        toast('Network lost — scan saved to offline queue.', 'warning');
      } else {
        if (err.data?.scan) setScanData(err.data);
        toast(err.message, 'error');
      }
    } finally {
      window.clearInterval(stageTimer);
      setAnalyzing(false);
    }
  };

  const patchItem = async (itemId, patch) => {
    if (!scanData) return;
    try {
      const updated = await apiFetch(`/api/scans/${scanData.scan.id}/items/${itemId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setScanData(updated);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const addManualToScan = async (e) => {
    e.preventDefault();
    if (!scanData || !manualItem.label.trim()) return;
    try {
      const updated = await apiFetch(`/api/scans/${scanData.scan.id}/items`, {
        method: 'POST',
        body: JSON.stringify({
          label: manualItem.label.trim(),
          brand: manualItem.brand.trim(),
          count: Number(manualItem.count || 0),
          productId: manualItem.productId ? Number(manualItem.productId) : null,
        }),
      });
      setScanData(updated);
      setManualItem({ label: '', brand: '', count: 1, productId: '' });
      toast('Added item to scan review.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const confirmScan = async () => {
    if (!scanData) return;
    setConfirming(true);
    try {
      const res = await apiFetch(`/api/scans/${scanData.scan.id}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ createMissingProducts: true }),
      });
      setPostConfirmRecs(res.recommendations || []);
      await loadScanById(scanData.scan.id);
      await loadMetadata();
      await refreshShopData();
      toast(`Inventory updated for ${res.updates?.length || 0} products!`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setConfirming(false);
    }
  };

  const generateOrdersAfterScan = async () => {
    try {
      const res = await apiFetch('/api/orders/generate', { method: 'POST', body: JSON.stringify({}) });
      toast(`Created ${res.orders.length} draft order(s).`);
      navigate('/app/orders');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const scan = scanData?.scan;
  const items = scanData?.items || [];
  const boxesOnActiveImg = items.filter((it) => it.status !== 'rejected' && Number(it.image_index) === activeImgIdx);
  const allProductBoxes = boxesOnActiveImg.flatMap((it) => it.boxes || []);
  const gapsOnActiveImg = (scan?.empty_spaces || [])
    .filter((g) => Number(g.image_index) === activeImgIdx)
    .filter((g) => !allProductBoxes.some((pb) => boxesOverlap(pb, g.box)));

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">AI Shelf Scanner</h1>
          <p className="text-xs text-[#99959f]">
            Capture multi-row shelf images or upload photos. OpenCV + AI Vision counts visible stock & detects gaps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
              aiStatus.reachable
                ? 'border-[#00d47e]/30 bg-[#00d47e]/10 text-[#00d47e]'
                : 'border-[#ff5f57]/30 bg-[#ff5f57]/10 text-[#ff5f57]'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${aiStatus.reachable ? 'bg-[#00d47e]' : 'bg-[#ff5f57]'}`} />
            {aiStatus.reachable ? `AI Service: ${aiStatus.mode}` : 'AI Service offline'}
          </span>
        </div>
      </div>

      {/* Offline Queue Banner */}
      {offlineQueue.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ffc044]/35 bg-[#ffc044]/10 p-4 text-xs">
          <div className="flex items-center gap-2.5 text-[#ffd77a]">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              <strong>{offlineQueue.length} shelf scan(s) queued offline.</strong> They will upload automatically when connectivity returns.
            </span>
          </div>
          {online && (
            <button
              type="button"
              onClick={async () => {
                const res = await syncOfflineScans(activeShopId);
                await refreshQueueCount(activeShopId);
                await loadMetadata();
                toast(`Synced ${res.synced} scan(s).`);
              }}
              className="rounded-xl bg-[#ffc044] px-3 py-1.5 font-bold text-[#1b0e02]"
            >
              Sync Now
            </button>
          )}
        </div>
      )}

      {/* Capture & Upload Panel */}
      <div className="grid gap-5 lg:grid-cols-[1.3fr_0.9fr]">
        <section className="rounded-2xl border border-white/10 bg-[#111115] p-5 space-y-4">
          {/* Camera viewport */}
          <div className="relative flex min-h-[300px] items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-[#09090b]">
            {cameraOn ? (
              <>
                <video ref={videoRef} playsInline muted className="max-h-[380px] w-full object-cover" />
                {analyzing && (
                  <div className="animate-scan-beam pointer-events-none absolute inset-x-0 h-0.5 bg-[#ff8a1e] shadow-[0_0_20px_4px_rgba(255,138,30,0.7)]" />
                )}
                <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = facingMode === 'environment' ? 'user' : 'environment';
                      setFacingMode(next);
                      startCamera(next);
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-black/70 px-3 text-xs font-bold backdrop-blur"
                  >
                    <FlipHorizontal2 className="h-4 w-4" />
                    Flip Camera
                  </button>
                  <button
                    type="button"
                    onClick={captureFrame}
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-[#ff8a1e] px-5 text-xs font-bold text-[#1b0e02] shadow-xl"
                  >
                    <Camera className="h-4 w-4" />
                    Capture Shelf Row ({photos.length}/8)
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-black/70 px-3 text-xs font-bold text-[#ff5f57] backdrop-blur"
                  >
                    <VideoOff className="h-4 w-4" />
                    Close
                  </button>
                </div>
              </>
            ) : (
              <div className="p-8 text-center">
                <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl border border-[#ff8a1e]/30 bg-[#ff8a1e]/10 text-[#ff8a1e]">
                  <Camera className="h-7 w-7" />
                </div>
                <h2 className="text-lg font-bold">Camera & Shelf Capture</h2>
                <p className="mx-auto mt-1 max-w-sm text-xs text-[#99959f]">
                  Use your phone/laptop camera, upload shelf images, or load our sample kirana shelf image.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => startCamera()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#ff8a1e] px-4 text-xs font-bold text-[#1b0e02] hover:bg-[#ff9c3c]"
                  >
                    <Camera className="h-4 w-4" />
                    Open Camera
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-bold hover:bg-white/10"
                  >
                    <Upload className="h-4 w-4" />
                    Upload Shelf Photos
                  </button>
                  <button
                    type="button"
                    onClick={loadSamplePhoto}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#00d47e]/35 bg-[#00d47e]/10 px-4 text-xs font-bold text-[#00d47e] hover:bg-[#00d47e]/15"
                  >
                    <Sparkles className="h-4 w-4" />
                    Use Sample Shelf Photo
                  </button>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => addFiles(e.target.files)}
                />
              </div>
            )}
          </div>

          {/* Selected Photos Tray */}
          {photos.length > 0 && (
            <div>
              <div className="mb-2 flex items-center justify-between text-xs font-semibold text-[#99959f]">
                <span>{photos.length} shelf photo(s) ready to analyze</span>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-[#ff8a1e] hover:underline"
                >
                  <ImagePlus className="h-3.5 w-3.5" /> Add more rows
                </button>
              </div>
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {photos.map((p, idx) => (
                  <div key={p.previewUrl} className="relative h-24 w-32 shrink-0 overflow-hidden rounded-xl border border-white/15">
                    <img src={p.previewUrl} alt={`Shelf row ${idx + 1}`} className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removePhoto(idx)}
                      aria-label="Remove photo"
                      className="absolute right-1 top-1 rounded-lg bg-black/75 p-1 text-[#ff5f57]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold">
                      {p.isSample ? 'Demo Sample' : `Row ${idx + 1}`}
                    </span>
                  </div>
                ))}
              </div>
              {demoMode && !(aiStatus.gemini || aiStatus.yolo) && photos.some((p) => !p.isSample) && (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ffc044]/35 bg-[#ffc044]/10 px-3 py-2 text-xs text-[#ffd77a]">
                  <span>Demo mode: detection unavailable on uploaded photos — enter counts manually or test on the bundled sample shelf.</span>
                  <button
                    type="button"
                    onClick={loadSamplePhoto}
                    className="rounded-lg bg-[#ffc044] px-2.5 py-1 text-[11px] font-bold text-[#1b0e02]"
                  >
                    Load Bundled Sample Shelf
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Pipeline Controls & Progress */}
        <aside className="rounded-2xl border border-white/10 bg-[#111115] p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <h2 className="text-base font-bold">AI Processing Pipeline</h2>

            <label className="flex items-start gap-3 rounded-xl border border-white/10 bg-[#18181e] p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={stitch}
                onChange={(e) => setStitch(e.target.checked)}
                className="mt-0.5 accent-[#ff8a1e]"
              />
              <div>
                <div className="flex items-center gap-1.5 font-bold text-[#f5f1e8]">
                  <Layers className="h-3.5 w-3.5 text-[#ff8a1e]" />
                  Stitch overlapping shelf photos
                </div>
                <p className="mt-0.5 text-[11px] text-[#99959f]">
                  Uses OpenCV panorama stitching when scanning wide shelves in multiple shots.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 rounded-xl border border-white/10 bg-[#18181e] p-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={demoMode}
                onChange={(e) => setDemoMode(e.target.checked)}
                className="mt-0.5 accent-[#ffc044]"
              />
              <div>
                <div className="font-bold text-[#ffc044]">Demo Vision Mode (Testing Without Gemini Key)</div>
                <p className="mt-0.5 text-[11px] text-[#99959f]">
                  {aiStatus.gemini
                    ? 'Gemini API key detected — real multimodal vision will run.'
                    : 'No GEMINI_API_KEY configured on ai-service. When enabled, maps deterministic sample detections to your shop catalogue.'}
                </p>
              </div>
            </label>

            <div className="space-y-2">
              {STAGES.map((label, idx) => {
                const done = analyzing ? idx < stageIdx : Boolean(scan && scan.status !== 'failed');
                const active = analyzing && idx === stageIdx;
                return (
                  <div
                    key={label}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      active
                        ? 'border-[#ff8a1e]/40 bg-[#ff8a1e]/10 text-[#ff8a1e]'
                        : done
                          ? 'border-[#00d47e]/30 bg-[#00d47e]/10 text-[#00d47e]'
                          : 'border-white/5 bg-[#18181e] text-[#99959f]'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        active ? 'animate-pulse bg-[#ff8a1e]' : done ? 'bg-[#00d47e]' : 'bg-white/25'
                      }`}
                    />
                    {label}
                  </div>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            disabled={analyzing || photos.length === 0}
            onClick={analyzePhotos}
            className="h-12 w-full rounded-xl bg-[#ff8a1e] text-sm font-bold text-[#1b0e02] shadow-lg transition hover:bg-[#ff9c3c] disabled:opacity-45"
          >
            {analyzing ? 'Analyzing Shelf…' : online ? 'Analyze Shelf Now' : 'Queue Scan Offline'}
          </button>
        </aside>
      </div>

      {/* Scan Review Workbench */}
      {scan && (
        <section className="rounded-2xl border border-white/15 bg-[#111115] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-xl font-bold">Scan #{scan.id} Review</h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                    scan.status === 'confirmed'
                      ? 'bg-[#00d47e]/15 text-[#00d47e]'
                      : scan.status === 'failed'
                        ? 'bg-[#ff5f57]/15 text-[#ff5f57]'
                        : 'bg-[#ff8a1e]/15 text-[#ff8a1e]'
                  }`}
                >
                  {scan.status}
                </span>
                {(scan.mode === 'demo' || scan.mode === 'demo-manual' || !(aiStatus?.gemini || aiStatus?.yolo)) && (
                  <span className="rounded-full bg-[#ffc044]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#ffc044]">
                    Demo — simulated detection
                  </span>
                )}
                <span className="rounded-full bg-[#00d47e]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#00d47e]">
                  Auto-Flash + CLAHE Fix
                </span>
              </div>
              <p className="mt-1 text-xs text-[#99959f]">
                Engine: {scan.model || 'opencv'} · {scan.image_count} photo(s) · {formatShortDate(scan.created_at)}
              </p>
            </div>

            {scan.status === 'failed' && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const updated = await apiFetch(`/api/scans/${scan.id}/retry`, {
                      method: 'POST',
                      body: JSON.stringify({ demoMode }),
                    });
                    setScanData(updated);
                    toast('Scan re-analyzed.');
                  } catch (err) {
                    toast(err.message, 'error');
                  }
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#ff8a1e] px-4 text-xs font-bold text-[#1b0e02]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Analysis
              </button>
            )}

            {scan.status === 'review' && (
              <button
                type="button"
                disabled={confirming}
                onClick={confirmScan}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#00d47e] px-5 text-xs font-bold text-[#00180e] hover:opacity-90 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {confirming ? 'Updating Stock…' : 'Confirm Scan & Update Stock'}
              </button>
            )}
          </div>

          {/* Notes & Quality Warnings */}
          {(scan.notes?.length > 0 || scan.quality?.length > 0) && (
            <div className="space-y-2">
              {scan.quality?.map((q) => (
                <div key={q.image_index} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-[#f5f1e8]">Photo {q.image_index + 1}:</span>
                  <span className="rounded-lg bg-[#18181e] px-2 py-0.5 text-[#99959f]">
                    {q.width}×{q.height} · Sharpness {q.sharpness} · Brightness {q.brightness}
                  </span>
                  {q.issues?.length ? (
                    <span className="rounded-lg bg-[#ffc044]/15 px-2 py-0.5 font-semibold text-[#ffc044]">
                      Issues: {q.issues.join(', ')}
                    </span>
                  ) : (
                    <span className="rounded-lg bg-[#00d47e]/15 px-2 py-0.5 font-semibold text-[#00d47e]">
                      Clear quality
                    </span>
                  )}
                </div>
              ))}
              {scan.notes?.map((n, idx) => (
                <div key={idx} className="flex items-start gap-2 rounded-xl border border-white/10 bg-[#18181e] p-3 text-xs text-[#d6d3dc]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ffc044]" />
                  <span>{n}</span>
                </div>
              ))}
            </div>
          )}

          {/* Post-confirm restock suggestions */}
          {postConfirmRecs && (
            <div className="rounded-2xl border border-[#00d47e]/35 bg-[#00d47e]/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#00d47e]">
                    Stock Updated! {postConfirmRecs.length} product(s) need restocking
                  </h3>
                  <p className="text-xs text-[#f5f1e8]/80">
                    {postConfirmRecs.slice(0, 3).map((r) => `${r.product.name} (Order ${r.recommendedQty})`).join(' · ') ||
                      'All scanned items are sufficiently stocked.'}
                  </p>
                </div>
                {postConfirmRecs.length > 0 && (
                  <button
                    type="button"
                    onClick={generateOrdersAfterScan}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#ff8a1e] px-4 text-xs font-bold text-[#1b0e02]"
                  >
                    <ShoppingCart className="h-4 w-4" />
                    Generate Draft WhatsApp Order
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Image Overlay + Item List */}
          <div className="grid gap-5 lg:grid-cols-[1fr_1.25fr]">
            <div className="space-y-3">
              {scan.image_count > 1 && (
                <div className="flex gap-1.5">
                  {Array.from({ length: scan.image_count }).map((_, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setActiveImgIdx(i)}
                      className={`rounded-lg px-3 py-1 text-xs font-bold ${
                        activeImgIdx === i ? 'bg-[#ff8a1e] text-[#1b0e02]' : 'bg-[#18181e] text-[#99959f]'
                      }`}
                    >
                      Row {i + 1}
                    </button>
                  ))}
                </div>
              )}

              <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-black">
                <AuthImage
                  src={`/api/scans/${scan.id}/images/${activeImgIdx}`}
                  alt={`Shelf scan ${scan.id}`}
                  className="block w-full object-contain"
                />
                {/* Bounding boxes for detected items */}
                {boxesOnActiveImg.flatMap((it) => {
                  const confPct = Math.round((it.confidence || 0) * 100);
                  const fullLabel = `${it.label} · ${confPct}%`;
                  return (it.boxes || []).map((b, bIdx) => (
                    <div
                      key={`${it.id}-${bIdx}`}
                      style={{
                        left: `${b.x * 100}%`,
                        top: `${b.y * 100}%`,
                        width: `${b.w * 100}%`,
                        height: `${b.h * 100}%`,
                      }}
                      className="absolute border-2 border-[#00d47e] bg-[#00d47e]/10"
                    >
                      <span
                        title={fullLabel}
                        className="absolute -top-5 left-0 max-w-full overflow-hidden text-ellipsis whitespace-nowrap rounded bg-[#00d47e] px-1.5 py-0.5 text-[10px] font-bold text-[#00180e]"
                      >
                        {fullLabel}
                      </span>
                    </div>
                  ));
                })}
                {/* Empty shelf gap boxes */}
                {gapsOnActiveImg.map((g, gIdx) => (
                  <div
                    key={`gap-${gIdx}`}
                    style={{
                      left: `${g.box.x * 100}%`,
                      top: `${g.box.y * 100}%`,
                      width: `${g.box.w * 100}%`,
                      height: `${g.box.h * 100}%`,
                    }}
                    className="absolute border-2 border-dashed border-[#ff5f57] bg-[#ff5f57]/15"
                  >
                    <span
                      title={g.description || 'Empty shelf gap'}
                      className="absolute -top-5 left-0 max-w-full overflow-hidden text-ellipsis whitespace-nowrap rounded bg-[#ff5f57] px-1.5 py-0.5 text-[9px] font-bold text-white"
                    >
                      GAP
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-[#99959f]">
                Green boxes: detected products · Red dashed boxes: empty shelf gaps ({gapsOnActiveImg.length} found).
              </p>
            </div>

            {/* Detected items editor */}
            <div className="space-y-3">
              {items.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-[#18181e] p-6 text-center text-xs text-[#99959f]">
                  {scan.mode === 'demo-manual'
                    ? 'Demo mode: detection unavailable, enter counts manually below or load the bundled sample shelf.'
                    : 'No products visible. Add items manually below or load the bundled sample shelf.'}
                </div>
              ) : (
                items.map((it) => {
                  const confPct = Math.round((it.confidence || 0) * 100);
                  const lowConf = it.confidence < 0.65;
                  const boxCount = it.box_count ?? (it.boxes || []).length;
                  const depth = Math.max(1, Number(it.depth || 1));
                  const clampedCount =
                    it.capacity !== null && it.capacity !== undefined
                      ? clampShelfStock(it.final_count, it.capacity).stock
                      : it.final_count;
                  const needsExplicitConfirm = it.status === 'pending' && (lowConf || it.unusual_change || !it.product_id);
                  return (
                    <div
                      key={it.id}
                      className={`rounded-2xl border p-3.5 ${
                        it.status === 'rejected'
                          ? 'border-white/5 bg-[#18181e]/40 opacity-55'
                          : it.unusual_change || lowConf
                            ? 'border-[#ffc044]/40 bg-[#18181e]'
                            : 'border-white/10 bg-[#18181e]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              title={it.label}
                              className="max-w-[220px] overflow-hidden text-ellipsis whitespace-nowrap text-sm font-bold text-[#f5f1e8]"
                            >
                              {it.label}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                lowConf ? 'bg-[#ffc044]/15 text-[#ffc044]' : 'bg-[#00d47e]/15 text-[#00d47e]'
                              }`}
                            >
                              {confPct}% conf
                            </span>
                            {lowConf && (
                              <span
                                title="Confidence below 65% — excluded from order until confirmed"
                                className="rounded-full border border-[#ffc044]/40 bg-[#ffc044]/15 px-2 py-0.5 text-[10px] font-bold text-[#ffc044]"
                              >
                                Needs review
                              </span>
                            )}
                            {it.unusual_change && (
                              <span
                                title={it.unusual_reason || 'Unusual stock change detected'}
                                className="rounded-full border border-[#ff5f57]/45 bg-[#ff5f57]/15 px-2 py-0.5 text-[10px] font-bold text-[#ff5f57]"
                              >
                                Unusual change, recount?
                              </span>
                            )}
                            {it.source && (
                              <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-[#99959f]">
                                {it.source}
                              </span>
                            )}
                          </div>
                          {boxCount > 0 && (
                            <p className="mt-0.5 text-[11px] text-[#99959f]">
                              Boxes × Depth: {boxCount} box{boxCount === 1 ? '' : 'es'} × {depth} = {boxCount * depth}
                              {it.capacity ? ` (shelf cap ${it.capacity})` : ''}
                            </p>
                          )}
                          {it.previous_stock !== null && it.previous_stock !== undefined && (
                            <p className="mt-0.5 text-[11px] text-[#99959f]">
                              Previous stock: {it.previous_stock} → Detected: {clampedCount}{' '}
                              <span className={it.change < 0 ? 'font-bold text-[#ff5f57]' : 'font-bold text-[#00d47e]'}>
                                ({it.change >= 0 ? `+${it.change}` : it.change})
                              </span>
                              {needsExplicitConfirm && (
                                <span className="ml-1.5 text-[#ffc044]">· Excluded until confirmed</span>
                              )}
                            </p>
                          )}
                        </div>

                        {scan.status !== 'confirmed' && (
                          <div className="flex items-center gap-1.5">
                            {needsExplicitConfirm && (
                              <button
                                type="button"
                                onClick={() => patchItem(it.id, { status: 'accepted' })}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#00d47e]/15 px-2.5 py-1 text-[11px] font-bold text-[#00d47e] hover:bg-[#00d47e]/25"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Confirm
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                patchItem(it.id, { status: it.status === 'rejected' ? 'accepted' : 'rejected' })
                              }
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                                it.status === 'rejected'
                                  ? 'bg-[#00d47e]/15 text-[#00d47e]'
                                  : 'bg-[#ff5f57]/15 text-[#ff5f57]'
                              }`}
                            >
                              {it.status === 'rejected' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                              {it.status === 'rejected' ? 'Include' : 'Ignore'}
                            </button>
                          </div>
                        )}
                      </div>

                      <div className={`mt-3 grid gap-2.5 ${boxCount > 0 ? 'sm:grid-cols-[1fr_92px_132px]' : 'sm:grid-cols-[1fr_140px]'}`}>
                        <select
                          disabled={scan.status === 'confirmed'}
                          aria-label={`Matched catalogue product for ${it.label}`}
                          value={it.product_id || ''}
                          onChange={(e) =>
                            patchItem(it.id, { productId: e.target.value ? Number(e.target.value) : null })
                          }
                          className="h-10 rounded-xl border border-white/10 bg-[#111115] px-3 text-xs text-[#f5f1e8] outline-none"
                        >
                          <option value="">No match, pick product</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} (Stock: {p.current_stock})
                            </option>
                          ))}
                        </select>

                        {boxCount > 0 && (
                          <div className="flex items-center rounded-xl border border-white/10 bg-[#111115] px-2">
                            <span className="text-[10px] font-semibold text-[#99959f]">Depth</span>
                            <input
                              type="number"
                              min={1}
                              max={20}
                              disabled={scan.status === 'confirmed'}
                              aria-label={`Estimated depth for ${it.label}`}
                              value={depth}
                              onChange={(e) => {
                                const nextDepth = Math.max(1, Math.min(20, Number(e.target.value || 1)));
                                const nextRaw = boxCount * nextDepth;
                                const nextCount =
                                  it.capacity !== null && it.capacity !== undefined
                                    ? clampShelfStock(nextRaw, it.capacity).stock
                                    : nextRaw;
                                patchItem(it.id, { depth: nextDepth, correctedCount: nextCount });
                              }}
                              className="h-10 w-full bg-transparent text-center text-xs font-bold outline-none"
                            />
                          </div>
                        )}

                        <div className="flex items-center rounded-xl border border-white/10 bg-[#111115]">
                          <button
                            type="button"
                            disabled={scan.status === 'confirmed' || clampedCount <= 0}
                            onClick={() => patchItem(it.id, { correctedCount: Math.max(0, clampedCount - 1) })}
                            className="h-10 w-10 text-sm font-bold hover:text-[#ff8a1e] disabled:opacity-40"
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={0}
                            max={it.capacity ?? undefined}
                            disabled={scan.status === 'confirmed'}
                            value={clampedCount}
                            onChange={(e) => {
                              const raw = Math.max(0, Number(e.target.value || 0));
                              const clamped =
                                it.capacity !== null && it.capacity !== undefined
                                  ? clampShelfStock(raw, it.capacity).stock
                                  : raw;
                              patchItem(it.id, { correctedCount: clamped });
                            }}
                            aria-label={`Count for ${it.label}`}
                            className="h-10 w-full bg-transparent text-center text-xs font-bold outline-none"
                          />
                          <button
                            type="button"
                            disabled={scan.status === 'confirmed' || (it.capacity !== null && it.capacity !== undefined && clampedCount >= it.capacity)}
                            onClick={() => {
                              const raw = clampedCount + 1;
                              const clamped =
                                it.capacity !== null && it.capacity !== undefined
                                  ? clampShelfStock(raw, it.capacity).stock
                                  : raw;
                              patchItem(it.id, { correctedCount: clamped });
                            }}
                            className="h-10 w-10 text-sm font-bold hover:text-[#ff8a1e] disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}

              {/* Add missing item manually */}
              {scan.status !== 'confirmed' && (
                <form onSubmit={addManualToScan} className="rounded-2xl border border-dashed border-white/15 bg-[#18181e]/60 p-3.5 space-y-2.5">
                  <div className="text-xs font-bold text-[#f5f1e8]">Add missed product manually</div>
                  <div className="grid gap-2 sm:grid-cols-[1fr_1fr_84px_auto]">
                    <select
                      value={manualItem.productId}
                      onChange={(e) => {
                        const prod = products.find((p) => String(p.id) === e.target.value);
                        setManualItem((m) => ({
                          ...m,
                          productId: e.target.value,
                          label: prod ? prod.name : m.label,
                          brand: prod ? prod.brand : m.brand,
                        }));
                      }}
                      className="h-9 rounded-xl border border-white/10 bg-[#111115] px-2.5 text-xs outline-none"
                    >
                      <option value="">Custom item…</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <input
                      value={manualItem.label}
                      onChange={(e) => setManualItem((m) => ({ ...m, label: e.target.value }))}
                      placeholder="Product name"
                      className="h-9 rounded-xl border border-white/10 bg-[#111115] px-3 text-xs outline-none"
                    />
                    <input
                      type="number"
                      min={0}
                      value={manualItem.count}
                      onChange={(e) => setManualItem((m) => ({ ...m, count: e.target.value }))}
                      className="h-9 rounded-xl border border-white/10 bg-[#111115] px-2 text-center text-xs outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex h-9 items-center justify-center gap-1 rounded-xl bg-[#ff8a1e] px-3 text-xs font-bold text-[#1b0e02]"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Past Scans History */}
      <section className="rounded-2xl border border-white/10 bg-[#111115] p-5">
        <h2 className="mb-3 text-sm font-bold">Scan History</h2>
        {pastScans.length === 0 ? (
          <p className="text-xs text-[#99959f]">No previous shelf scans recorded for this shop.</p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {pastScans.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSearchParams({ id: String(s.id) });
                  loadScanById(s.id);
                }}
                className={`rounded-xl border p-3 text-left transition ${
                  String(scan?.id) === String(s.id)
                    ? 'border-[#ff8a1e]/50 bg-[#ff8a1e]/10'
                    : 'border-white/10 bg-[#18181e] hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>Scan #{s.id}</span>
                  <span className="uppercase text-[10px] text-[#00d47e]">{s.status}</span>
                </div>
                <div className="mt-1 text-[11px] text-[#99959f]">
                  {s.item_count} SKUs · {s.units} units · {s.empty_count || 0} gaps
                </div>
                <div className="mt-0.5 text-[10px] text-[#99959f]">{formatShortDate(s.created_at)}</div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
