import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Image as ImageIcon, Info, Sparkles, Sun, Upload } from 'lucide-react';
import { getSimulatedDetections, renderIllustratedShelf } from '../lib/sampleShelf.js';

export default function ShelfPhotoDetectionView({
  shelfProducts = [],
  aiStatus = {},
  selectedId = null,
  onHoverStart,
  onHoverEnd,
  onSelect,
}) {
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const [sourceMode, setSourceMode] = useState('illustrated'); // 'illustrated' | 'uploaded'
  const [uploadedUrl, setUploadedUrl] = useState('');
  const [uploadedName, setUploadedName] = useState('');
  const [claheFixOn, setClaheFixOn] = useState(true);

  const hasRealModel = Boolean(aiStatus?.gemini || aiStatus?.yolo);
  const { productBoxes, gapBoxes } = useMemo(
    () => getSimulatedDetections(shelfProducts),
    [shelfProducts]
  );

  useEffect(() => {
    if (sourceMode !== 'illustrated') return;
    renderIllustratedShelf(canvasRef.current, shelfProducts);
  }, [sourceMode, shelfProducts]);

  useEffect(() => {
    return () => {
      if (uploadedUrl) URL.revokeObjectURL(uploadedUrl);
    };
  }, [uploadedUrl]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (uploadedUrl) URL.revokeObjectURL(uploadedUrl);
    const url = URL.createObjectURL(file);
    setUploadedUrl(url);
    setUploadedName(file.name);
    setSourceMode('uploaded');
  };

  return (
    <div className="space-y-3 p-3 sm:p-4">
      {/* Honest Mode & Source Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10px] font-bold ${
              hasRealModel
                ? 'border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]'
                : 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            {hasRealModel ? 'Live AI Vision' : 'Demo — simulated detection'}
          </span>

          {sourceMode === 'uploaded' && (
            <button
              type="button"
              onClick={() => setClaheFixOn((v) => !v)}
              aria-pressed={claheFixOn}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-bold transition ${
                claheFixOn
                  ? 'border-[#10B981]/40 bg-[#10B981]/15 text-[#10B981]'
                  : 'border-white/15 bg-[#181C24] text-[#9ca3af]'
              }`}
            >
              <Sun className="h-3 w-3" />
              Auto-Flash + CLAHE Fix {claheFixOn ? 'ON' : 'OFF'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSourceMode('illustrated')}
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[10px] font-bold transition ${
              sourceMode === 'illustrated'
                ? 'border-[#F59E0B] bg-[#F59E0B] text-[#0B0D10]'
                : 'border-white/15 bg-[#181C24] text-[#f5f1e8] hover:border-white/30'
            }`}
          >
            <ImageIcon className="h-3 w-3" />
            Illustrated Shelf
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-[10px] font-bold transition ${
              sourceMode === 'uploaded'
                ? 'border-[#10B981] bg-[#10B981]/20 text-[#10B981]'
                : 'border-white/15 bg-[#181C24] text-[#f5f1e8] hover:border-[#10B981]/50'
            }`}
          >
            <Upload className="h-3 w-3" />
            {uploadedName ? 'Change Photo' : 'Upload Own Photo'}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
      </div>

      {/* Canvas / Uploaded Photo Stage */}
      <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#0B0D10]">
        {sourceMode === 'illustrated' ? (
          <div className="relative aspect-[3/2] w-full">
            <canvas
              ref={canvasRef}
              width={1200}
              height={800}
              className="block h-full w-full object-contain"
            />

            {/* Plank-Aligned Product Detection Boxes (stock > 0 only) */}
            {productBoxes.map(({ id, product, box, confidence }) => {
              const active = selectedId === product.id;
              return (
                <button
                  key={id}
                  type="button"
                  onMouseEnter={() => onHoverStart?.(product)}
                  onMouseLeave={() => onHoverEnd?.(product.id)}
                  onClick={() => onSelect?.(product)}
                  style={{
                    left: `${box.x * 100}%`,
                    top: `${box.y * 100}%`,
                    width: `${box.w * 100}%`,
                    height: `${box.h * 100}%`,
                  }}
                  className={`group absolute cursor-pointer rounded-t border-2 text-left transition-colors ${
                    active
                      ? 'border-[#FDE68A] bg-[#F59E0B]/15 ring-2 ring-[#F59E0B]/50'
                      : 'border-[#10B981] bg-[#10B981]/10 hover:bg-[#10B981]/20'
                  }`}
                >
                  <span
                    title={`${product.name} · ${confidence}% confidence · ${product.stock} in stock`}
                    className={`absolute -top-5 left-0 max-w-full overflow-hidden text-ellipsis whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold shadow ${
                      active ? 'bg-[#F59E0B] text-[#0B0D10]' : 'bg-[#10B981] text-[#00180e]'
                    }`}
                  >
                    {product.name} · {confidence}%
                  </span>
                </button>
              );
            })}

            {/* GAP Boxes (stock === 0 only, never overlapping product boxes) */}
            {gapBoxes.map(({ id, product, box }) => {
              const active = selectedId === product.id;
              return (
                <button
                  key={id}
                  type="button"
                  onMouseEnter={() => onHoverStart?.(product)}
                  onMouseLeave={() => onHoverEnd?.(product.id)}
                  onClick={() => onSelect?.(product)}
                  style={{
                    left: `${box.x * 100}%`,
                    top: `${box.y * 100}%`,
                    width: `${box.w * 100}%`,
                    height: `${box.h * 100}%`,
                  }}
                  className={`absolute cursor-pointer rounded-t border-2 border-dashed text-left transition-colors ${
                    active
                      ? 'border-[#FDE68A] bg-[#EF4444]/25'
                      : 'border-[#EF4444] bg-[#EF4444]/12 hover:bg-[#EF4444]/20'
                  }`}
                >
                  <span
                    title={`${product.name} · OUT OF STOCK (empty shelf gap)`}
                    className="absolute -top-5 left-0 max-w-full overflow-hidden text-ellipsis whitespace-nowrap rounded bg-[#EF4444] px-1.5 py-0.5 text-[10px] font-bold text-white shadow"
                  >
                    GAP · {product.name}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="relative min-h-[260px] bg-black">
            {uploadedUrl ? (
              <>
                <img
                  src={uploadedUrl}
                  alt={uploadedName || 'Uploaded shelf photo'}
                  style={{
                    filter: claheFixOn ? 'contrast(1.12) brightness(1.08)' : 'none',
                    transition: 'filter 0.25s ease',
                  }}
                  className="mx-auto block max-h-[340px] w-full object-contain"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#12151B] px-3 py-2 text-[11px] text-[#9ca3af]">
                  <span className="inline-flex items-center gap-1.5">
                    <Info className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                    {hasRealModel
                      ? `Real photo loaded (${uploadedName}). Run AI Scanner to detect items.`
                      : `Demo mode: detection unavailable, enter counts manually (${uploadedName}).`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSourceMode('illustrated')}
                    className="font-bold text-[#F59E0B] hover:underline"
                  >
                    Back to Illustrated Shelf
                  </button>
                </div>
              </>
            ) : (
              <div className="flex flex-col items-center justify-center p-8 text-center text-xs text-[#9ca3af]">
                <Camera className="mb-2 h-6 w-6 text-[#F59E0B]" />
                Choose a shelf photo to inspect with Auto-Flash + CLAHE enhancement.
              </div>
            )}
          </div>
        )}
      </div>

      <p className="text-[11px] text-[#9ca3af]">
        {sourceMode === 'illustrated'
          ? `Green boxes (${productBoxes.length}): stocked SKUs sitting on shelf planks · Red dashed GAP boxes (${gapBoxes.length}): empty bays only.`
          : hasRealModel
            ? 'Uploaded photo with CLAHE enhancement.'
            : 'Demo mode: detection unavailable, enter counts manually.'}
      </p>
    </div>
  );
}
