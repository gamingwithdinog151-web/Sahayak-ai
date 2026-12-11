import React, { useEffect, useRef, useState } from 'react';
import { Barcode, Camera } from 'lucide-react';
import Modal from './Modal.jsx';

export default function BarcodeModal({ open, onClose, onDetected }) {
  const videoRef = useRef(null);
  const [manual, setManual] = useState('');
  const [supported] = useState(() => typeof window !== 'undefined' && 'BarcodeDetector' in window);
  const [cameraError, setCameraError] = useState('');

  useEffect(() => {
    if (!open || !supported) return undefined;
    let stream = null;
    let timer = null;
    let stopped = false;

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const detector = new window.BarcodeDetector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
        });
        timer = window.setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length && codes[0].rawValue) {
              onDetected(codes[0].rawValue);
              onClose();
            }
          } catch {
            // Keep scanning
          }
        }, 450);
      } catch {
        if (!stopped) setCameraError('Camera access unavailable. Enter the barcode below.');
      }
    }

    start();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [open, supported, onClose, onDetected]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Scan Product Barcode"
      subtitle="Point the rear camera at an EAN-13 / UPC barcode or type the digits manually."
      maxWidth="max-w-md"
    >
      {supported && !cameraError ? (
        <div className="relative mb-4 overflow-hidden rounded-xl border border-white/10 bg-black">
          <video ref={videoRef} playsInline muted className="h-56 w-full object-cover" />
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-[#ff8a1e] shadow-[0_0_12px_#ff8a1e]" />
        </div>
      ) : (
        <div className="mb-4 flex items-center gap-3 rounded-xl border border-white/10 bg-[#18181e] p-3 text-xs text-[#99959f]">
          <Camera className="h-4 w-4 shrink-0 text-[#ff8a1e]" />
          <span>{cameraError || 'Live BarcodeDetector is not supported in this browser. Type or paste a barcode below.'}</span>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!manual.trim()) return;
          onDetected(manual.trim());
          setManual('');
          onClose();
        }}
        className="space-y-3"
      >
        <label className="block text-xs font-bold uppercase tracking-wider text-[#99959f]">
          SKU / Barcode Digits
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Barcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#99959f]" />
            <input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder="e.g. 8901058851298"
              className="h-11 w-full rounded-xl border border-white/15 bg-[#18181e] pl-10 pr-3 text-sm text-[#f5f1e8] outline-none focus:border-[#ff8a1e]"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl bg-[#ff8a1e] px-4 text-sm font-bold text-[#1b0e02] transition hover:bg-[#ff9c3c]"
          >
            Lookup
          </button>
        </div>
      </form>
    </Modal>
  );
}
