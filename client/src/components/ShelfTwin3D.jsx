import React, { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Edges, Html, OrbitControls, RoundedBox } from '@react-three/drei';
import {
  AlertTriangle,
  Box,
  Camera,
  Check,
  Clock,
  Eye,
  IndianRupee,
  Layers,
  Minus,
  PackagePlus,
  Plus,
  ScanLine,
  Sparkles,
  Tag,
  Truck,
  X,
} from 'lucide-react';
import AuthImage from './AuthImage.jsx';
import ShelfPhotoDetectionView from './ShelfPhotoDetectionView.jsx';
import { useApp } from '../context/AppContext.jsx';
import { formatInr, formatInrExact } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import {
  SHELF_PRODUCTS,
  clampShelfStock,
  computeMargin,
  getExpiringSoonBatches,
  getProductStatus,
  mergeShelfProducts,
} from '../lib/shelfCatalog.js';

class WebGLErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

function canUseWebGL() {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e) => setReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

const packTextureCache = new Map();

function shadeHex(hex, amount) {
  const clean = (hex || '#F59E0B').replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 255) + amount));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 255) + amount));
  const b = Math.min(255, Math.max(0, (num & 255) + amount));
  return `rgb(${r}, ${g}, ${b})`;
}

function getPackTexture({ title, brand, color, weight }) {
  if (typeof document === 'undefined') return null;
  const key = `${title}|${brand}|${color}|${weight}`;
  if (packTextureCache.has(key)) return packTextureCache.get(key);

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 0, 320);
  grad.addColorStop(0, shadeHex(color, 18));
  grad.addColorStop(1, shadeHex(color, -28));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 320);

  // Subtle diagonal gloss highlight
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.beginPath();
  ctx.moveTo(0, 42);
  ctx.lineTo(256, 0);
  ctx.lineTo(256, 78);
  ctx.lineTo(0, 122);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Top brand ribbon
  ctx.fillStyle = 'rgba(11, 13, 16, 0.72)';
  ctx.fillRect(0, 0, 256, 56);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 20px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((brand || 'SAHAYAK').toUpperCase().slice(0, 14), 128, 29);

  // Center product title (up to 2 wrapped lines)
  const words = String(title || 'Product').split(/\s+/);
  const lines = [];
  let current = '';
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (test.length > 13 && current) {
      lines.push(current);
      current = w;
      if (lines.length === 1) break;
    } else {
      current = test;
    }
  }
  if (current && lines.length < 2) lines.push(current);

  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 8;
  ctx.font = 'bold 28px Inter, system-ui, sans-serif';
  const startY = lines.length === 1 ? 142 : 126;
  lines.forEach((line, i) => {
    ctx.fillText(line.slice(0, 15), 128, startY + i * 34);
  });
  ctx.shadowBlur = 0;

  // Weight / pack badge
  const badgeText = String(weight || 'PACK').slice(0, 12);
  ctx.fillStyle = 'rgba(11, 13, 16, 0.78)';
  ctx.beginPath();
  ctx.roundRect(68, 206, 120, 34, 17);
  ctx.fill();
  ctx.fillStyle = '#FDE68A';
  ctx.font = 'bold 17px Inter, system-ui, sans-serif';
  ctx.fillText(badgeText, 128, 224);

  // Bottom barcode strip
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fillRect(42, 266, 172, 34);
  ctx.fillStyle = '#0B0D10';
  for (let x = 52; x < 204; x += 7) {
    const w = (x * 7) % 3 === 0 ? 4 : 2;
    ctx.fillRect(x, 271, w, 24);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  packTextureCache.set(key, tex);
  return tex;
}

const ADDED_COLORS = ['#F59E0B', '#10B981', '#38BDF8', '#EC4899', '#8B5CF6', '#FB7185'];

function colorFromName(name) {
  let hash = 0;
  const s = String(name || 'item');
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  }
  return ADDED_COLORS[hash % ADDED_COLORS.length];
}

const SEEDED_DEFAULT_MATCHERS = [
  ...SHELF_PRODUCTS.flatMap((p) => p.matchers),
  'good day',
  'fortune',
  'red label',
  'amul',
  'clinic plus',
  'haldiram',
];

const QUICK_ADD_PRESETS = [
  { name: 'Amul Butter 100g', price: 53, mrp: 60, color: '#F59E0B', brand: 'Amul', category: 'Dairy' },
  { name: 'Good Day 72g', price: 8.8, mrp: 10, color: '#F59E0B', brand: 'Britannia', category: 'Biscuits' },
  { name: 'Red Label Tea 250g', price: 124, mrp: 140, color: '#EF4444', brand: 'Brooke Bond', category: 'Beverages' },
  { name: 'Haldiram Bhujia 200g', price: 46, mrp: 55, color: '#EC4899', brand: "Haldiram's", category: 'Snacks' },
  { name: 'Coca-Cola 750ml', price: 36, mrp: 40, color: '#EF4444', brand: 'Coca-Cola', category: 'Beverages' },
];

const STAGING_COORDS = [
  [2.78, 0.72, 1.05],
  [2.78, -0.78, 1.05],
  [2.78, 0.72, 0.42],
  [2.78, -0.78, 0.42],
  [2.78, 0.72, -0.22],
  [2.78, -0.78, -0.22],
];

function buildAddedItems(products, customItems) {
  const list = [];
  const seenNames = new Set();

  for (const item of customItems) {
    const title = item.name || 'Custom Item';
    seenNames.add(title.toLowerCase());
    const rate = Number(item.price || 0);
    const mrp = Number(item.mrp || item.sellingPrice || Math.round(rate * 1.15 * 100) / 100);
    const qty = Math.max(1, Number(item.qty || 1));
    const capacity = 12;
    const { stock, overflow, emptySlots, fillPct } = clampShelfStock(qty, capacity);
    list.push({
      id: item.id,
      name: title,
      title,
      fullName: title,
      brand: item.brand || 'Custom SKU',
      category: item.category || 'Added Item',
      weight: item.unit || 'pack',
      qty: stock,
      stock,
      rawStock: qty,
      overflow,
      emptySlots,
      fillPct,
      capacity,
      minStock: 2,
      caseSize: 1,
      unit: item.unit || 'pack',
      rate,
      mrp,
      price: rate,
      purchasePrice: rate,
      sellingPrice: mrp,
      margin: computeMargin(mrp, rate),
      color: item.color || colorFromName(title),
      colour: item.color || colorFromName(title),
      distributor: item.distributorName || 'Gupta Agencies',
      distributorName: item.distributorName || 'Gupta Agencies',
      expiryBatches: [],
      expiringSoon: [],
      isCustom: true,
      isServerProduct: Boolean(item.isServerProduct),
      imageUrl: item.imageUrl || null,
      productId: item.productId || null,
      conf: 99.0,
      status: { key: 'healthy', label: 'Healthy', tone: 'green' },
    });
  }

  for (const p of products) {
    const lower = (p.name || '').toLowerCase();
    const isSeeded = SEEDED_DEFAULT_MATCHERS.some((m) => lower.includes(m));
    if (isSeeded || seenNames.has(lower)) continue;
    seenNames.add(lower);
    const rate = Number(p.purchase_price || 0);
    const mrp = Number(p.selling_price || 0);
    const capacity = Math.max(1, Number(p.max_stock || 12));
    const { stock, overflow, emptySlots, fillPct } = clampShelfStock(
      Number(p.current_stock ?? 0),
      capacity
    );
    const minStock = Number(p.min_stock ?? 5);
    const item = {
      id: `prod-${p.id}`,
      name: p.name,
      title: p.name,
      fullName: p.name,
      brand: p.brand || 'Shop SKU',
      category: p.category || 'General',
      weight: p.pack_size > 1 ? `${p.pack_size}pk` : '1pc',
      qty: stock,
      stock,
      rawStock: Number(p.current_stock ?? 0),
      overflow,
      emptySlots,
      fillPct,
      capacity,
      minStock,
      caseSize: Number(p.pack_size ?? 1),
      packSize: Number(p.pack_size ?? 1),
      unit: 'pack',
      rate,
      mrp,
      price: rate,
      purchasePrice: rate,
      sellingPrice: mrp,
      margin: computeMargin(mrp, rate),
      color: colorFromName(p.name),
      colour: colorFromName(p.name),
      distributor: p.distributor_name || 'Gupta Agencies',
      distributorName: p.distributor_name || 'Gupta Agencies',
      schemeLabel: p.scheme_label || null,
      expiryBatches: [],
      expiringSoon: [],
      isCustom: true,
      isServerProduct: true,
      imageUrl: p.image_url || null,
      productId: p.id,
      conf: 97.5,
    };
    item.status = getProductStatus(item);
    list.push(item);
  }

  return list.slice(0, 6).map((item, idx) => {
    const coords = STAGING_COORDS[idx] || [2.78, 0.72, 1.05];
    return {
      ...item,
      position: coords,
      focusPosition: [coords[0] - 0.15, coords[1] + 0.05, coords[2]],
    };
  });
}

function CameraRig({ preset, focusTarget, controlsRef, reducedMotion }) {
  const { camera } = useThree();
  const desiredPos = useRef(new THREE.Vector3(2.4, 2.2, 6.0));
  const desiredTarget = useRef(new THREE.Vector3(0, -0.05, 0));
  const transitioningRef = useRef(false);

  useEffect(() => {
    if (focusTarget) {
      const [fx, fy] = focusTarget;
      desiredPos.current.set(fx * 0.55 + 0.6, fy + 1.05, 4.35);
      desiredTarget.current.set(fx * 0.75, fy, 0.6);
    } else if (preset === 'top') {
      desiredPos.current.set(0, 5.8, 2.5);
      desiredTarget.current.set(0, -0.05, 0);
    } else if (preset === 'front') {
      desiredPos.current.set(0, 0.05, 6.4);
      desiredTarget.current.set(0, -0.05, 0);
    } else {
      desiredPos.current.set(2.4, 2.2, 6.0);
      desiredTarget.current.set(0, -0.05, 0);
    }
    transitioningRef.current = true;
  }, [preset, focusTarget]);

  useEffect(() => {
    const ctrl = controlsRef.current;
    if (!ctrl) return undefined;
    const stopTransition = () => {
      transitioningRef.current = false;
    };
    ctrl.addEventListener('start', stopTransition);
    return () => ctrl.removeEventListener('start', stopTransition);
  }, [controlsRef]);

  useFrame((_, delta) => {
    const ctrl = controlsRef.current;
    if (!ctrl || !transitioningRef.current) return;

    if (reducedMotion) {
      camera.position.copy(desiredPos.current);
      ctrl.target.copy(desiredTarget.current);
      ctrl.update();
      transitioningRef.current = false;
      return;
    }

    const dt = Math.min(delta, 0.05);
    camera.position.x = THREE.MathUtils.damp(camera.position.x, desiredPos.current.x, 6.5, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, desiredPos.current.y, 6.5, dt);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, desiredPos.current.z, 6.5, dt);

    ctrl.target.x = THREE.MathUtils.damp(ctrl.target.x, desiredTarget.current.x, 6.5, dt);
    ctrl.target.y = THREE.MathUtils.damp(ctrl.target.y, desiredTarget.current.y, 6.5, dt);
    ctrl.target.z = THREE.MathUtils.damp(ctrl.target.z, desiredTarget.current.z, 6.5, dt);
    ctrl.update();

    if (
      camera.position.distanceTo(desiredPos.current) < 0.015 &&
      ctrl.target.distanceTo(desiredTarget.current) < 0.015
    ) {
      transitioningRef.current = false;
    }
  });

  return null;
}

function ShelfLighting({ hasAddedItems }) {
  const plankWidth = hasAddedItems ? 7.45 : 6.8;
  const plankX = hasAddedItems ? 0.18 : 0;

  return (
    <>
      <ambientLight intensity={1.05} color="#fff8eb" />
      <directionalLight position={[3.5, 5, 5]} intensity={1.55} color="#ffffff" />
      <pointLight position={[-3, 2, 3]} intensity={0.9} color="#10B981" />
      <pointLight position={[2.8, -1.2, 2.6]} intensity={0.7} color="#F59E0B" />

      <mesh position={[plankX, 0.4, -0.05]}>
        <boxGeometry args={[plankWidth, 0.09, 2.85]} />
        <meshStandardMaterial color="#4b3b29" roughness={0.8} />
      </mesh>
      <mesh position={[plankX, -1.1, -0.05]}>
        <boxGeometry args={[plankWidth, 0.09, 2.85]} />
        <meshStandardMaterial color="#4b3b29" roughness={0.8} />
      </mesh>
      <mesh position={[plankX, -0.1, -1.48]}>
        <boxGeometry args={[plankWidth, 3.1, 0.06]} />
        <meshStandardMaterial color="#12151B" roughness={0.9} />
      </mesh>
    </>
  );
}

/**
 * Projects each product's 3D group anchor above its boxes into 2D viewport coordinates
 * and applies AABB collision avoidance so labels never overlap boxes or one another.
 * Pre-allocates all vectors and layout records outside useFrame for 60fps performance.
 */
function LabelProjector({ lanes, labelRefs }) {
  const { camera, size } = useThree();
  const anchorVec = useRef(new THREE.Vector3());
  const topVec = useRef(new THREE.Vector3());
  const boxesRef = useRef([]);

  useFrame(() => {
    const boxes = boxesRef.current;
    boxes.length = 0;

    for (let i = 0; i < lanes.length; i += 1) {
      const lane = lanes[i];
      const el = labelRefs.current[lane.id];
      if (!el) continue;

      const anchorY = lane.shelfY + lane.size[1] / 2 + 0.36;
      const boxTopY = lane.shelfY + lane.size[1] / 2 + 0.06;

      anchorVec.current.set(lane.centerX, anchorY, 1.08);
      anchorVec.current.project(camera);

      topVec.current.set(lane.centerX, boxTopY, 1.08);
      topVec.current.project(camera);

      if (anchorVec.current.z > 1) {
        el.style.opacity = '0';
        continue;
      }

      const w = el.offsetWidth || 136;
      const h = el.offsetHeight || 22;

      const screenX = (anchorVec.current.x * 0.5 + 0.5) * size.width;
      const rawY = (-anchorVec.current.y * 0.5 + 0.5) * size.height;
      const boxScreenTopY = (-topVec.current.y * 0.5 + 0.5) * size.height;

      const safeY = Math.min(rawY, boxScreenTopY - h - 8);
      const x = Math.max(8, Math.min(size.width - w - 8, screenX - w / 2));
      const y = Math.max(38, Math.min(size.height - h - 46, safeY));

      boxes.push({ id: lane.id, el, x, y, w, h });
    }

    // 4-pass AABB collision avoidance
    for (let pass = 0; pass < 4; pass += 1) {
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          const overlapX = Math.min(a.x + a.w + 6, b.x + b.w + 6) - Math.max(a.x, b.x);
          const overlapY = Math.min(a.y + a.h + 4, b.y + b.h + 4) - Math.max(a.y, b.y);
          if (overlapX > 0 && overlapY > 0) {
            if (a.y <= b.y) {
              a.y -= overlapY * 0.55;
              b.y += overlapY * 0.45;
            } else {
              b.y -= overlapY * 0.55;
              a.y += overlapY * 0.45;
            }
            a.y = Math.max(38, Math.min(size.height - a.h - 46, a.y));
            b.y = Math.max(38, Math.min(size.height - b.h - 46, b.y));
          }
        }
      }
    }

    for (let i = 0; i < boxes.length; i += 1) {
      const b = boxes[i];
      b.el.style.opacity = '1';
      b.el.style.transform = `translate3d(${Math.round(b.x)}px, ${Math.round(b.y)}px, 0)`;
    }
  });

  return null;
}

function ScanLaser({ scanning, laserZRef }) {
  const ref = useRef();
  useFrame(({ clock }) => {
    if (!scanning) {
      laserZRef.current = null;
      return;
    }
    const z = Math.sin(clock.getElapsedTime() * 4.2) * 1.3;
    laserZRef.current = z;
    if (ref.current) ref.current.position.z = z;
  });

  if (!scanning) return null;
  return (
    <group ref={ref} position={[0, 0, 0]}>
      <mesh>
        <boxGeometry args={[7.2, 2.8, 0.035]} />
        <meshBasicMaterial color="#F59E0B" transparent opacity={0.24} depthWrite={false} />
      </mesh>
      <mesh position={[0, 1.38, 0]}>
        <boxGeometry args={[7.2, 0.04, 0.06]} />
        <meshBasicMaterial color="#FDE68A" transparent opacity={0.85} />
      </mesh>
      <mesh position={[0, -1.38, 0]}>
        <boxGeometry args={[7.2, 0.04, 0.06]} />
        <meshBasicMaterial color="#FDE68A" transparent opacity={0.85} />
      </mesh>
    </group>
  );
}

function LandingRipple({ position, color }) {
  const ringRef = useRef();
  const matRef = useRef();
  const elapsedRef = useRef(0);

  useFrame((_, delta) => {
    if (!ringRef.current || !matRef.current) return;
    elapsedRef.current += Math.min(delta, 0.05);
    const progress = Math.min(1, elapsedRef.current / 0.75);
    const scale = 0.25 + progress * 1.45;
    ringRef.current.scale.set(scale, scale, 1);
    matRef.current.opacity = Math.max(0, 0.92 * (1 - progress));
  });

  return (
    <mesh ref={ringRef} position={position} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[0.18, 0.28, 24]} />
      <meshBasicMaterial ref={matRef} color={color || '#10B981'} transparent opacity={0.92} depthWrite={false} />
    </mesh>
  );
}

function AnimatedPack({
  slot,
  lane,
  isNew,
  entryDelay,
  isHoveredLane,
  isDirectHover,
  anyHovered,
  xray,
  freshnessMode,
  laserZRef,
  labelTexture,
  reducedMotion,
  onHoverStart,
  onHoverEnd,
  onSelect,
}) {
  const groupRef = useRef();
  const matRef = useRef();
  const labelMatRef = useRef();
  const animRef = useRef({ elapsed: 0, glow: isNew ? 1 : 0 });
  const targetColorRef = useRef(new THREE.Color());
  const emissiveColorRef = useRef(new THREE.Color(lane.colour));

  useEffect(() => {
    if (isNew) {
      animRef.current.elapsed = 0;
      animRef.current.glow = 1;
    }
  }, [isNew]);

  useFrame(({ clock }, delta) => {
    const g = groupRef.current;
    const mat = matRef.current;
    if (!g || !mat) return;

    const dt = Math.min(delta, 0.05);
    animRef.current.elapsed += dt;
    const t = clock.getElapsedTime();

    let offsetY = 0;
    let rotZ = 0;
    let baseScale = 1;

    if (!reducedMotion) {
      if (isNew) {
        const dropT = Math.min(1, animRef.current.elapsed / 0.68);
        const spring = 1 - Math.exp(-7 * dropT) * Math.cos(12 * dropT);
        offsetY = (1 - spring) * 1.15;
        baseScale = THREE.MathUtils.clamp(0.18 + spring * 0.82, 0.15, 1.12);
        rotZ = (1 - dropT) * 0.18 * Math.sin(dropT * 10);
      } else {
        const localT = Math.max(0, animRef.current.elapsed - entryDelay);
        const intro = Math.min(1, localT / 0.38);
        const eased = 1 - (1 - intro) * (1 - intro);
        offsetY = (1 - eased) * 0.25;
        baseScale = 0.72 + eased * 0.28;
      }
    }

    const activeHover = isDirectHover || (isHoveredLane && slot.d === 0);
    const hoverLift = activeHover
      ? 0.17 + (reducedMotion ? 0 : Math.sin(t * 3) * 0.025)
      : isHoveredLane
        ? 0.045
        : 0;
    const hoverZ = activeHover ? 0.22 : isHoveredLane ? 0.05 : 0;
    const hoverRotY = activeHover && !reducedMotion ? Math.sin(t * 2.2) * 0.16 : 0;
    const hoverScale = activeHover ? 1.08 : isHoveredLane ? 1.02 : 1;

    const k = reducedMotion ? 60 : 12;
    g.position.x = slot.x;
    g.position.y = THREE.MathUtils.damp(g.position.y, slot.y + offsetY + hoverLift, k, dt);
    g.position.z = THREE.MathUtils.damp(g.position.z, slot.z + hoverZ, k, dt);
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, hoverRotY, k, dt);
    g.rotation.z = THREE.MathUtils.damp(g.rotation.z, rotZ, k, dt);

    const targetScale = baseScale * hoverScale;
    const sNext = THREE.MathUtils.damp(g.scale.x, targetScale, k, dt);
    g.scale.setScalar(sNext);

    let hex = lane.colour;
    if (freshnessMode) {
      hex = slot.d >= 2 ? '#EF4444' : slot.d === 1 ? '#F59E0B' : '#10B981';
    }
    targetColorRef.current.set(hex);
    mat.color.lerp(targetColorRef.current, reducedMotion ? 1 : Math.min(1, dt * 8));

    const targetOpacity = xray ? 0.24 : freshnessMode && slot.d === 0 ? 0.45 : 1;
    mat.opacity = THREE.MathUtils.damp(mat.opacity, targetOpacity, 10, dt);
    mat.transparent = mat.opacity < 0.99;

    if (labelMatRef.current) {
      const labelOpacity = xray ? 0.16 : freshnessMode && slot.d === 0 ? 0.35 : 0.96;
      labelMatRef.current.opacity = THREE.MathUtils.damp(labelMatRef.current.opacity, labelOpacity, 10, dt);
    }

    if (animRef.current.glow > 0) {
      animRef.current.glow = Math.max(0, animRef.current.glow - dt * 1.15);
    }
    const laserHit =
      laserZRef.current !== null && Math.abs(laserZRef.current - slot.z) < 0.28 ? 0.55 : 0;
    const hoverGlow = activeHover ? 0.38 : isHoveredLane ? 0.16 : anyHovered ? 0 : 0.02;
    const targetEmissive = Math.max(animRef.current.glow * 0.75, laserHit, hoverGlow);

    emissiveColorRef.current.set(animRef.current.glow > 0.2 ? '#10B981' : hex);
    mat.emissive.copy(emissiveColorRef.current);
    mat.emissiveIntensity = THREE.MathUtils.damp(mat.emissiveIntensity, targetEmissive, 10, dt);
  });

  const shelfSurfaceY = lane.shelfY - 0.28;

  return (
    <>
      <group
        ref={groupRef}
        position={[slot.x, slot.y + (isNew && !reducedMotion ? 1.15 : 0), slot.z]}
        scale={isNew && !reducedMotion ? 0.18 : 1}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHoverStart(lane, slot.key);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverEnd(lane.id);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(lane);
        }}
      >
        <RoundedBox args={lane.size} radius={0.04} smoothness={2}>
          <meshStandardMaterial
            ref={matRef}
            color={lane.colour}
            roughness={0.42}
            transparent={xray || (freshnessMode && slot.d === 0)}
            opacity={xray ? 0.24 : freshnessMode && slot.d === 0 ? 0.45 : 1}
          />
          {(xray || isHoveredLane || (freshnessMode && slot.d >= 1)) && (
            <Edges
              color={
                isHoveredLane
                  ? '#FDE68A'
                  : freshnessMode && slot.d >= 2
                    ? '#EF4444'
                    : '#F59E0B'
              }
              threshold={15}
            />
          )}
        </RoundedBox>

        {labelTexture && (
          <mesh position={[0, 0, lane.size[2] / 2 + 0.004]}>
            <planeGeometry args={[lane.size[0] * 0.84, lane.size[1] * 0.82]} />
            <meshBasicMaterial
              ref={labelMatRef}
              map={labelTexture}
              transparent
              opacity={xray ? 0.16 : freshnessMode && slot.d === 0 ? 0.35 : 0.96}
            />
          </mesh>
        )}
      </group>

      {isNew && !reducedMotion && (
        <LandingRipple position={[slot.x, shelfSurfaceY, slot.z]} color="#10B981" />
      )}
    </>
  );
}

function AnimatedTransitPack({ slot, lane, phase, reducedMotion, onHoverStart, onHoverEnd, onSelect }) {
  const ref = useRef();
  const matRef = useRef();

  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const t = clock.getElapsedTime();
    if (ref.current) {
      ref.current.position.y = slot.y + Math.sin(t * 2.5 + phase) * 0.035;
    }
    if (matRef.current) {
      matRef.current.opacity = 0.22 + (Math.sin(t * 2.5 + phase) + 1) * 0.08;
    }
  });

  return (
    <mesh
      ref={ref}
      position={[slot.x, slot.y, slot.z]}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHoverStart(lane, slot.key);
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        onHoverEnd(lane.id);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(lane);
      }}
    >
      <boxGeometry args={[lane.size[0] * 0.92, lane.size[1] * 0.92, lane.size[2] * 0.92]} />
      <meshBasicMaterial ref={matRef} color="#38BDF8" transparent opacity={0.28} depthWrite={false} />
      <Edges color="#38BDF8" />
    </mesh>
  );
}

function AnimatedEmptySlot({
  slot,
  lane,
  xray,
  isHoveredLane,
  reducedMotion,
  onHoverStart,
  onHoverEnd,
  onSelect,
}) {
  const ref = useRef();
  const matRef = useRef();
  const isOutLane = lane.stock === 0;

  useFrame(({ clock }, delta) => {
    const dt = Math.min(delta, 0.05);
    const targetScale = isHoveredLane && slot.d === 0 ? 1.04 : 1;
    const baseOpacity = isOutLane && slot.d === 0 ? 0.14 : xray ? 0.09 : 0.025;
    const pulse =
      isOutLane && slot.d === 0 && !reducedMotion
        ? 0.05 * Math.sin(clock.getElapsedTime() * 3.2)
        : 0;
    const targetOpacity = baseOpacity + pulse + (isHoveredLane ? 0.06 : 0);

    if (ref.current) {
      const s = THREE.MathUtils.damp(ref.current.scale.x, targetScale, 12, dt);
      ref.current.scale.setScalar(s);
    }
    if (matRef.current) {
      matRef.current.opacity = THREE.MathUtils.damp(matRef.current.opacity, targetOpacity, 12, dt);
    }
  });

  const edgeColor = isHoveredLane
    ? '#FDE68A'
    : isOutLane
      ? '#EF4444'
      : xray
        ? '#F59E0B'
        : '#6b7280';

  return (
    <mesh
      ref={ref}
      position={[slot.x, slot.y, slot.z]}
      onPointerOver={(e) => {
        e.stopPropagation();
        onHoverStart(lane, slot.key);
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        onHoverEnd(lane.id);
      }}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(lane);
      }}
    >
      <boxGeometry args={[lane.size[0] * 0.9, lane.size[1] * 0.88, lane.size[2] * 0.88]} />
      <meshBasicMaterial
        ref={matRef}
        color={isOutLane ? '#EF4444' : '#9ca3af'}
        transparent
        opacity={isOutLane && slot.d === 0 ? 0.14 : xray ? 0.09 : 0.025}
        depthWrite={false}
      />
      <Edges color={edgeColor} />
    </mesh>
  );
}

function AnimatedCustomCrate({
  item,
  isNew,
  isHovered,
  xray,
  reducedMotion,
  onHoverStart,
  onHoverEnd,
  onSelect,
}) {
  const groupRef = useRef();
  const animRef = useRef({ elapsed: 0, prevQty: item.qty });
  const labelTex = useMemo(
    () =>
      getPackTexture({
        title: item.title,
        brand: item.brand,
        color: item.colour,
        weight: `×${item.qty}`,
      }),
    [item.title, item.brand, item.colour, item.qty]
  );

  useEffect(() => {
    if (isNew || item.qty > animRef.current.prevQty) {
      animRef.current.elapsed = 0;
    }
    animRef.current.prevQty = item.qty;
  }, [isNew, item.qty]);

  const [bx, shelfY, bz] = item.position;
  const targetY = shelfY - 0.02;

  useFrame(({ clock }, delta) => {
    const g = groupRef.current;
    if (!g) return;
    const dt = Math.min(delta, 0.05);
    animRef.current.elapsed += dt;
    const t = clock.getElapsedTime();

    let offsetY = 0;
    let baseScale = 1;
    if (!reducedMotion) {
      const dropT = Math.min(1, animRef.current.elapsed / 0.7);
      const spring = 1 - Math.exp(-7 * dropT) * Math.cos(12 * dropT);
      offsetY = (1 - spring) * 1.1;
      baseScale = THREE.MathUtils.clamp(0.2 + spring * 0.8, 0.2, 1.12);
    }

    const hoverLift = isHovered ? 0.15 + (reducedMotion ? 0 : Math.sin(t * 3) * 0.025) : 0;
    const hoverRotY = isHovered && !reducedMotion ? Math.sin(t * 2.2) * 0.18 : 0;
    const hoverScale = isHovered ? 1.09 : 1;

    g.position.x = bx;
    g.position.y = THREE.MathUtils.damp(g.position.y, targetY + offsetY + hoverLift, 12, dt);
    g.position.z = THREE.MathUtils.damp(g.position.z, bz + (isHovered ? 0.15 : 0), 12, dt);
    g.rotation.y = THREE.MathUtils.damp(g.rotation.y, hoverRotY, 12, dt);
    const s = THREE.MathUtils.damp(g.scale.x, baseScale * hoverScale, 12, dt);
    g.scale.setScalar(s);
  });

  const packCount = Math.min(3, Math.max(1, Math.ceil(item.qty / 5)));

  return (
    <>
      <group
        ref={groupRef}
        position={[bx, targetY + (reducedMotion ? 0 : 1.1), bz]}
        scale={reducedMotion ? 1 : 0.2}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHoverStart(item, item.id);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHoverEnd(item.id);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(item);
        }}
      >
        {Array.from({ length: packCount }).map((_, idx) => (
          <group key={idx} position={[(idx - (packCount - 1) / 2) * 0.16, idx * 0.03, -idx * 0.1]}>
            <RoundedBox args={[0.42, 0.48, 0.34]} radius={0.04} smoothness={2}>
              <meshStandardMaterial
                color={item.colour}
                roughness={0.4}
                emissive={item.colour}
                emissiveIntensity={isHovered ? 0.35 : 0.08}
                transparent={xray}
                opacity={xray ? 0.35 : 0.96}
              />
              <Edges color="#fde68a" />
            </RoundedBox>
            {labelTex && idx === 0 && (
              <mesh position={[0, 0, 0.175]}>
                <planeGeometry args={[0.35, 0.4]} />
                <meshBasicMaterial map={labelTex} transparent opacity={xray ? 0.25 : 0.96} />
              </mesh>
            )}
          </group>
        ))}

        <Html position={[0, 0.4, 0.18]} center>
          <div className="pointer-events-none select-none whitespace-nowrap rounded-md border border-[#F59E0B]/50 bg-[#0B0D10]/95 px-1.5 py-0.5 text-[9px] font-bold text-[#F59E0B] shadow">
            + {item.title} ×{item.qty}
          </div>
        </Html>
      </group>

      {!reducedMotion && (
        <LandingRipple position={[bx, shelfY - 0.28, bz]} color={item.colour} />
      )}
    </>
  );
}

function ShelfScene({
  lanes,
  addedItems,
  xray,
  freshnessMode,
  showBoxes,
  scanning,
  hoveredId,
  hoveredSlotKey,
  newlyAddedSlots,
  newlyAddedCustomIds,
  reducedMotion,
  camPreset,
  focusTarget,
  controlsRef,
  labelRefs,
  onHoverStart,
  onHoverEnd,
  onSelect,
}) {
  const laserZRef = useRef(null);

  const laneTextures = useMemo(() => {
    const map = {};
    for (const lane of lanes) {
      map[lane.id] = getPackTexture({
        title: lane.name,
        brand: lane.brand,
        color: lane.colour,
        weight: lane.weight,
      });
    }
    return map;
  }, [lanes]);

  return (
    <>
      <CameraRig
        preset={camPreset}
        focusTarget={focusTarget}
        controlsRef={controlsRef}
        reducedMotion={reducedMotion}
      />

      <ShelfLighting hasAddedItems={addedItems.length > 0} />

      <LabelProjector lanes={lanes} labelRefs={labelRefs} />

      {lanes.map((lane, laneIdx) => {
        const totalSlots = lane.capacity;
        const filledSlots = Math.min(totalSlots, Math.max(0, lane.stock));
        const emptyDeep = Math.max(0, totalSlots - filledSlots);
        const transitSlots = Math.min(emptyDeep, lane.inTransitQty || 0);
        const slots = [];

        let remaining = filledSlots;
        let transitRemaining = transitSlots;
        for (let d = 0; d < lane.depth; d += 1) {
          for (let c = 0; c < lane.cols; c += 1) {
            let kind = 'empty';
            if (remaining > 0) {
              kind = 'filled';
              remaining -= 1;
            } else if (transitRemaining > 0) {
              kind = 'transit';
              transitRemaining -= 1;
            }
            const x = lane.xStart + c * lane.spacing[0];
            const y = lane.shelfY + lane.size[1] / 2 - 0.27;
            const z = 1.08 - d * lane.spacing[1];
            slots.push({ key: `${lane.id}-${d}-${c}`, x, y, z, d, c, kind });
          }
        }

        const isHoveredLane = hoveredId === lane.id;

        return (
          <group key={lane.id}>
            {slots.map((s, slotIdx) => {
              if (s.kind === 'filled') {
                return (
                  <AnimatedPack
                    key={s.key}
                    slot={s}
                    lane={lane}
                    isNew={Boolean(newlyAddedSlots[s.key])}
                    entryDelay={laneIdx * 0.04 + slotIdx * 0.015}
                    isHoveredLane={isHoveredLane}
                    isDirectHover={hoveredSlotKey === s.key}
                    anyHovered={Boolean(hoveredId)}
                    xray={xray}
                    freshnessMode={freshnessMode}
                    laserZRef={laserZRef}
                    labelTexture={laneTextures[lane.id]}
                    reducedMotion={reducedMotion}
                    onHoverStart={onHoverStart}
                    onHoverEnd={onHoverEnd}
                    onSelect={onSelect}
                  />
                );
              }

              if (s.kind === 'transit') {
                return (
                  <AnimatedTransitPack
                    key={s.key}
                    slot={s}
                    lane={lane}
                    phase={slotIdx * 0.5}
                    reducedMotion={reducedMotion}
                    onHoverStart={onHoverStart}
                    onHoverEnd={onHoverEnd}
                    onSelect={onSelect}
                  />
                );
              }

              return (
                <AnimatedEmptySlot
                  key={s.key}
                  slot={s}
                  lane={lane}
                  xray={xray}
                  isHoveredLane={isHoveredLane}
                  reducedMotion={reducedMotion}
                  onHoverStart={onHoverStart}
                  onHoverEnd={onHoverEnd}
                  onSelect={onSelect}
                />
              );
            })}

            {(showBoxes || isHoveredLane) && (
              <group position={[lane.centerX, lane.shelfY + 0.04, 1.08]}>
                <mesh>
                  <boxGeometry
                    args={[lane.cols * lane.spacing[0], lane.size[1] + 0.1, lane.size[2] + 0.1]}
                  />
                  <meshBasicMaterial transparent opacity={0} depthWrite={false} />
                  <Edges
                    color={
                      isHoveredLane
                        ? '#FDE68A'
                        : lane.stock === 0
                          ? '#EF4444'
                          : lane.inTransitQty > 0
                            ? '#38BDF8'
                            : lane.status?.key === 'expiring'
                              ? '#F59E0B'
                              : lane.status?.key === 'low'
                                ? '#EF4444'
                                : '#10B981'
                    }
                  />
                </mesh>
              </group>
            )}
          </group>
        );
      })}

      {/* Animated Added / Custom Products on Right-Side Shelf Extension */}
      {addedItems.map((item) => (
        <AnimatedCustomCrate
          key={item.id}
          item={item}
          isNew={Boolean(newlyAddedCustomIds[item.id])}
          isHovered={hoveredId === item.id}
          xray={xray}
          reducedMotion={reducedMotion}
          onHoverStart={onHoverStart}
          onHoverEnd={onHoverEnd}
          onSelect={onSelect}
        />
      ))}

      <ScanLaser scanning={scanning} laserZRef={laserZRef} />
    </>
  );
}

function ProductPreviewCard({ item, isPinned, onClose, onAdjustStock, onFocus }) {
  if (!item) return null;

  const capacity = Math.max(1, Number(item.capacity || 12));
  const clamped = clampShelfStock(item.stock ?? item.qty ?? 0, capacity);
  const stock = clamped.stock;
  const emptySlots = clamped.emptySlots;
  const fillPct = clamped.fillPct;
  const overflowUnits = Math.max(
    Number(item.overflow || 0),
    Number(item.transitOverflow || 0),
    Number(item.caseOverflow || 0)
  );

  const expiringSoon =
    item.expiringSoon ?? getExpiringSoonBatches(item.expiryBatches || [], stock);
  const status = item.status || getProductStatus({ ...item, stock, expiringSoon });

  const statusToneClass =
    status.tone === 'green'
      ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
      : status.tone === 'amber'
        ? 'bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/30'
        : 'bg-[#EF4444]/15 text-[#EF4444] border-[#EF4444]/30';

  const mrp = Number(item.mrp ?? item.sellingPrice ?? 0);
  const rate = Number(item.rate ?? item.purchasePrice ?? 0);
  const marginPct = mrp > 0 ? computeMargin(mrp, rate) : null;
  const atCapacity = stock >= capacity;

  return (
    <div
      key={item.id}
      className={`animate-shelf-card absolute right-3 top-3 z-20 w-[min(264px,calc(100%-1.5rem))] rounded-2xl border border-white/15 bg-[#0B0D10]/95 p-3.5 shadow-2xl backdrop-blur-md ${
        isPinned ? 'pointer-events-auto ring-1 ring-[#F59E0B]/40' : 'pointer-events-none'
      }`}
    >
      {/* Header: Thumbnail + Product Meta */}
      <div className="flex items-start gap-3">
        {item.imageUrl ? (
          <AuthImage
            src={item.imageUrl}
            alt={item.name}
            className="h-14 w-12 shrink-0 rounded-xl border border-white/15 object-cover"
          />
        ) : (
          <div
            className="relative flex h-14 w-12 shrink-0 flex-col justify-between overflow-hidden rounded-xl border border-white/20 p-1.5 shadow-inner"
            style={{
              background: `linear-gradient(155deg, ${item.colour || item.color}ee, ${item.colour || item.color}88)`,
            }}
          >
            <div className="rounded bg-black/55 px-1 py-0.5 text-center text-[7px] font-extrabold uppercase tracking-wider text-white">
              {(item.brand || 'SKU').slice(0, 8)}
            </div>
            <div className="truncate text-center text-[8px] font-extrabold text-white drop-shadow">
              {item.weight || item.unit || 'PACK'}
            </div>
            <div className="flex h-1.5 justify-center gap-0.5 rounded-sm bg-white/90 px-1 py-0.5">
              <span className="w-0.5 bg-black" />
              <span className="w-1 bg-black" />
              <span className="w-0.5 bg-black" />
              <span className="w-0.5 bg-black" />
            </div>
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-1">
            <h4 title={item.name} className="truncate text-xs font-bold text-[#f5f1e8]">
              {item.name}
            </h4>
            {isPinned && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close product preview"
                className="rounded-md p-0.5 text-[#9ca3af] transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <p className="truncate text-[10px] text-[#9ca3af]">
            {item.brand} · {item.category}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <span className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold ${statusToneClass}`}>
              {status.label}
            </span>
            {status.key === 'low' && expiringSoon.length > 0 && (
              <span className="rounded-md border border-[#F59E0B]/30 bg-[#F59E0B]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#F59E0B]">
                Expiring soon
              </span>
            )}
            {stock > 0 && item.conf && (
              <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[9px] font-semibold text-[#10B981]">
                AI {item.conf}%
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Price & Calculated Margin Row */}
      <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl border border-white/10 bg-[#12151B] p-2 text-[10px]">
        <div>
          <span className="block text-[9px] text-[#9ca3af]">Rate</span>
          <strong className="inline-flex items-center gap-0.5 font-display text-xs text-[#f5f1e8]">
            <IndianRupee className="h-2.5 w-2.5 text-[#F59E0B]" />
            {rate.toFixed(rate % 1 ? 2 : 0)}
          </strong>
        </div>
        <div>
          <span className="block text-[9px] text-[#9ca3af]">MRP</span>
          <strong className="font-display text-xs text-[#10B981]">{formatInr(mrp)}</strong>
        </div>
        <div>
          <span className="block text-[9px] text-[#9ca3af]">Margin</span>
          <strong className="font-display text-xs text-[#F59E0B]">
            {marginPct !== null ? `${marginPct}%` : '—'}
          </strong>
        </div>
      </div>

      {/* Live Clamped Shelf Depth Bar */}
      <div className="mt-2.5 space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <span className="font-semibold text-[#9ca3af]">Shelf Depth</span>
          <span className="font-bold text-[#f5f1e8]">
            {stock}/{capacity}{' '}
            <span className="text-[#9ca3af]">({emptySlots} empty)</span>
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full transition-all duration-500 ease-out"
            style={{
              width: `${fillPct}%`,
              backgroundColor:
                status.tone === 'red' ? '#EF4444' : status.tone === 'amber' ? '#F59E0B' : '#10B981',
            }}
          />
        </div>
      </div>

      {/* Overflow Alert (back store) */}
      {overflowUnits > 0 && (
        <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-2 py-1 text-[10px] font-bold text-[#F59E0B]">
          <AlertTriangle className="h-3 w-3 shrink-0" />
          Overflow: {overflowUnits} units to back store
        </div>
      )}

      {/* Meta Pills */}
      <div className="mt-2.5 flex flex-wrap gap-1 text-[9px]">
        <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#12151B] px-1.5 py-0.5 text-[#9ca3af]">
          <Truck className="h-2.5 w-2.5 text-[#38BDF8]" />
          {item.distributor || item.distributorName}
          {item.caseSize > 1 ? ` · Case ${item.caseSize}` : ''}
        </span>
        {item.schemeLabel && (
          <span className="inline-flex items-center gap-1 rounded-md border border-[#10B981]/30 bg-[#10B981]/10 px-1.5 py-0.5 font-semibold text-[#10B981]">
            <Tag className="h-2.5 w-2.5" />
            {item.schemeLabel}
          </span>
        )}
        {item.inTransitQty > 0 && (
          <span className="inline-flex items-center gap-1 rounded-md border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-1.5 py-0.5 font-semibold text-[#38BDF8]">
            +{item.inTransitQty} arriving {item.transitDays || 'Thu'}
          </span>
        )}
        {expiringSoon.length > 0 && (
          <span className="rounded-md border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-1.5 py-0.5 font-semibold text-[#F59E0B]">
            ⚠ {expiringSoon[0].qty} packs expire in {expiringSoon[0].daysLeft}d
          </span>
        )}
      </div>

      {/* Footer Actions */}
      {isPinned ? (
        <div className="mt-3 flex items-center gap-1.5 border-t border-white/10 pt-2.5">
          <button
            type="button"
            disabled={stock <= 0}
            onClick={() => onAdjustStock(item, -1)}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/15 bg-[#181C24] px-2 text-[10px] font-bold text-[#f5f1e8] transition hover:border-[#EF4444]/50 active:scale-95 disabled:opacity-40"
          >
            <Minus className="h-3 w-3" /> 1
          </button>
          <button
            type="button"
            disabled={atCapacity}
            onClick={() => onAdjustStock(item, 1)}
            className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-lg bg-[#10B981] px-2.5 text-[10px] font-bold text-[#00180e] transition hover:bg-[#34d399] active:scale-95 disabled:opacity-45"
          >
            <Plus className="h-3 w-3" /> {atCapacity ? 'Shelf Full' : 'Add Pack'}
          </button>
          {item.focusPosition && (
            <button
              type="button"
              onClick={() => onFocus(item)}
              className="inline-flex h-7 items-center rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2 text-[10px] font-bold text-[#F59E0B] transition hover:bg-[#F59E0B]/20 active:scale-95"
            >
              Focus
            </button>
          )}
        </div>
      ) : (
        <div className="mt-2.5 border-t border-white/10 pt-2 text-center text-[9px] font-medium text-[#9ca3af]">
          Click product on shelf to pin & adjust stock
        </div>
      )}
    </div>
  );
}

export default function ShelfTwin3D({
  products = [],
  inTransit = [],
  shelfProducts: shelfProductsProp = null,
  aiStatus = {},
  customItems = [],
  onRescanComplete,
  onQuickStockAdjust,
  onAddCustomItem,
}) {
  const { lang } = useApp();
  const reducedMotion = usePrefersReducedMotion();

  const [viewMode, setViewMode] = useState('3d'); // '3d' | 'photo'
  const [xray, setXray] = useState(false);
  const [freshnessMode, setFreshnessMode] = useState(false);
  const [showBoxes, setShowBoxes] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [camPreset, setCamPreset] = useState('iso');
  const [focusTarget, setFocusTarget] = useState(null);

  const [hoveredId, setHoveredId] = useState(null);
  const [hoveredSlotKey, setHoveredSlotKey] = useState(null);
  const [pinnedId, setPinnedId] = useState(null);

  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [addForm, setAddForm] = useState({
    name: '',
    qty: 4,
    price: 45,
    mrp: 52,
    color: ADDED_COLORS[0],
    brand: '',
    category: 'Added Item',
  });
  const [localStockOverrides, setLocalStockOverrides] = useState({});
  const [localAddedItems, setLocalAddedItems] = useState([]);

  const [newlyAddedSlots, setNewlyAddedSlots] = useState({});
  const [newlyAddedCustomIds, setNewlyAddedCustomIds] = useState({});

  const controlsRef = useRef();
  const labelRefs = useRef({});
  const seenSlotsRef = useRef(null);
  const seenCustomQtyRef = useRef(new Map());
  const webglSupported = useMemo(() => canUseWebGL(), []);

  const mergedCustomItems = useMemo(
    () => [...customItems, ...localAddedItems],
    [customItems, localAddedItems]
  );

  const baseShelfProducts = useMemo(
    () => shelfProductsProp || mergeShelfProducts(products, inTransit),
    [shelfProductsProp, products, inTransit]
  );

  const allLanes = useMemo(() => {
    if (!Object.keys(localStockOverrides).length) return baseShelfProducts;
    return baseShelfProducts.map((lane) => {
      if (localStockOverrides[lane.id] === undefined) return lane;
      const clamped = clampShelfStock(localStockOverrides[lane.id], lane.capacity);
      const expiringSoon = getExpiringSoonBatches(lane.expiryBatches, clamped.stock);
      const nextLane = {
        ...lane,
        stock: clamped.stock,
        rawStock: clamped.rawStock,
        overflow: clamped.overflow,
        emptySlots: clamped.emptySlots,
        fillPct: clamped.fillPct,
        caseOverflow: Math.max(0, clamped.stock + lane.caseSize - lane.capacity),
        transitOverflow: Math.max(0, clamped.stock + lane.inTransitQty - lane.capacity),
        expiringSoon,
        expiryAlert:
          expiringSoon.length > 0
            ? `${expiringSoon[0].qty} packs expire in ${expiringSoon[0].daysLeft}d`
            : null,
      };
      nextLane.status = getProductStatus(nextLane);
      return nextLane;
    });
  }, [baseShelfProducts, localStockOverrides]);

  const addedItems = useMemo(
    () => buildAddedItems(products, mergedCustomItems),
    [products, mergedCustomItems]
  );

  // Detect newly filled slots & newly added custom products for drop-in + ripple animation
  useEffect(() => {
    const currentFilled = new Set();
    for (const lane of allLanes) {
      const filled = Math.min(lane.capacity, Math.max(0, lane.stock));
      let count = 0;
      for (let d = 0; d < lane.depth && count < filled; d += 1) {
        for (let c = 0; c < lane.cols && count < filled; c += 1) {
          currentFilled.add(`${lane.id}-${d}-${c}`);
          count += 1;
        }
      }
    }

    if (seenSlotsRef.current === null) {
      seenSlotsRef.current = currentFilled;
      return undefined;
    }

    const added = [];
    for (const key of currentFilled) {
      if (!seenSlotsRef.current.has(key)) added.push(key);
    }
    seenSlotsRef.current = currentFilled;

    if (added.length > 0) {
      setNewlyAddedSlots((prev) => {
        const next = { ...prev };
        for (const k of added) next[k] = Date.now();
        return next;
      });
      const timer = window.setTimeout(() => {
        setNewlyAddedSlots((prev) => {
          const next = { ...prev };
          for (const k of added) delete next[k];
          return next;
        });
      }, 1500);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [allLanes]);

  useEffect(() => {
    const addedIds = [];
    for (const item of addedItems) {
      const prevQty = seenCustomQtyRef.current.get(item.id);
      if (prevQty === undefined || item.qty > prevQty) {
        addedIds.push(item.id);
      }
      seenCustomQtyRef.current.set(item.id, item.qty);
    }
    if (addedIds.length > 0) {
      setNewlyAddedCustomIds((prev) => {
        const next = { ...prev };
        for (const id of addedIds) next[id] = Date.now();
        return next;
      });
      const timer = window.setTimeout(() => {
        setNewlyAddedCustomIds((prev) => {
          const next = { ...prev };
          for (const id of addedIds) delete next[id];
          return next;
        });
      }, 1500);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [addedItems]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.body.style.cursor = hoveredId ? 'pointer' : 'auto';
    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [hoveredId]);

  const inspectedItem = useMemo(() => {
    const targetId = pinnedId || hoveredId;
    if (!targetId) return null;
    return (
      allLanes.find((l) => l.id === targetId) ||
      addedItems.find((a) => a.id === targetId) ||
      null
    );
  }, [pinnedId, hoveredId, allLanes, addedItems]);

  const handleHoverStart = useCallback((item, slotKey = null) => {
    setHoveredId(item.id);
    setHoveredSlotKey(slotKey);
  }, []);

  const handleHoverEnd = useCallback((itemId) => {
    setHoveredId((cur) => (cur === itemId ? null : cur));
    setHoveredSlotKey(null);
  }, []);

  const handleSelectItem = useCallback((item) => {
    setPinnedId((cur) => {
      const next = cur === item.id ? null : item.id;
      if (next && item.focusPosition) {
        setFocusTarget([...item.focusPosition]);
      } else if (!next) {
        setFocusTarget(null);
      }
      return next;
    });
  }, []);

  const handleAdjustStock = useCallback(
    (item, delta) => {
      if (item.isCustom && !item.isServerProduct) {
        setLocalAddedItems((prev) =>
          prev.map((x) => {
            if (x.id !== item.id) return x;
            const nextQty = Math.min(12, Math.max(1, Number(x.qty || 1) + delta));
            return { ...x, qty: nextQty };
          })
        );
        return;
      }
      const nextStock = Math.min(item.capacity, Math.max(0, (item.stock ?? 0) + delta));
      if (nextStock === item.stock) return;
      if (onQuickStockAdjust) {
        onQuickStockAdjust(item, delta);
      } else {
        setLocalStockOverrides((prev) => ({
          ...prev,
          [item.id]: nextStock,
        }));
      }
    },
    [onQuickStockAdjust]
  );

  const handleQuickAddSubmit = (e) => {
    e.preventDefault();
    const name = addForm.name.trim();
    if (!name) return;
    const price = Math.max(0, Number(addForm.price || 0));
    const mrp = Math.max(price, Number(addForm.mrp || Math.round(price * 1.15 * 100) / 100));
    const payload = {
      name,
      qty: Math.min(12, Math.max(1, Number(addForm.qty || 1))),
      price,
      mrp,
      color: addForm.color,
      brand: addForm.brand || 'Custom SKU',
      category: addForm.category || 'Added Item',
      unit: 'pack',
    };

    if (onAddCustomItem) {
      onAddCustomItem(payload);
    } else {
      const created = {
        id: `local-shelf-${Date.now()}`,
        ...payload,
      };
      setLocalAddedItems((prev) => [...prev, created]);
      setHoveredId(created.id);
    }

    setAddForm((prev) => ({ ...prev, name: '', brand: '' }));
  };

  const setCameraPreset = (preset) => {
    setFocusTarget(null);
    setCamPreset(preset);
  };

  const triggerScan = () => {
    if (scanning) return;
    setScanning(true);
    window.setTimeout(() => {
      setScanning(false);
      onRescanComplete?.();
    }, 1500);
  };

  const expiringAlerts = useMemo(
    () => allLanes.filter((l) => l.expiringSoon?.length > 0),
    [allLanes]
  );

  const cssFallback = (
    <div className="relative min-h-[340px] rounded-xl border border-white/10 bg-[#181C24] p-4 transition-all duration-300">
      <div className="grid gap-4 sm:grid-cols-2">
        {allLanes.map((lane) => {
          const total = lane.capacity;
          const filled = lane.stock;
          const transitCount = Math.min(lane.emptySlots, lane.inTransitQty || 0);
          const empty = lane.emptySlots;
          const active = hoveredId === lane.id || pinnedId === lane.id;
          return (
            <div
              key={lane.id}
              onMouseEnter={() => handleHoverStart(lane)}
              onMouseLeave={() => handleHoverEnd(lane.id)}
              onClick={() => handleSelectItem(lane)}
              style={{ perspective: '700px' }}
              className={`cursor-pointer rounded-xl border p-3 transition-all duration-200 ${
                active
                  ? 'border-[#F59E0B] bg-[#0B0D10] shadow-lg'
                  : 'border-white/10 bg-[#0B0D10]/85 hover:border-white/25'
              }`}
            >
              <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                <strong title={lane.name} className="truncate text-[#f5f1e8]">
                  {lane.name}
                </strong>
                {lane.stock === 0 ? (
                  <span className="shrink-0 rounded bg-[#EF4444]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#EF4444]">
                    OUT OF STOCK
                  </span>
                ) : lane.inTransitQty > 0 ? (
                  <span className="shrink-0 rounded bg-[#38BDF8]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#38BDF8]">
                    +{lane.inTransitQty} In Transit
                  </span>
                ) : (
                  showBoxes && (
                    <span className="shrink-0 rounded bg-[#10B981]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#10B981]">
                      AI {lane.conf}%
                    </span>
                  )
                )}
              </div>
              <div style={{ transform: 'rotateX(22deg)' }} className="grid gap-1">
                {Array.from({ length: lane.depth }).map((_, d) => (
                  <div key={d} className="flex gap-1">
                    {Array.from({ length: lane.cols }).map((__, c) => {
                      const idx = d * lane.cols + c;
                      const isFilled = idx < filled;
                      const isTransit = !isFilled && idx < filled + transitCount;
                      const bgColor = isFilled
                        ? freshnessMode
                          ? d >= 2
                            ? '#EF4444'
                            : d === 1
                              ? '#F59E0B'
                              : '#10B981'
                          : lane.colour
                        : isTransit
                          ? 'rgba(56, 189, 248, 0.25)'
                          : 'rgba(239, 68, 68, 0.1)';
                      return (
                        <div
                          key={c}
                          style={{
                            backgroundColor: bgColor,
                            opacity: isFilled && xray ? 0.3 : 1,
                          }}
                          className={`h-3.5 flex-1 rounded-sm border transition-all duration-300 ${
                            isTransit
                              ? 'border-dashed border-[#38BDF8]'
                              : isFilled
                                ? xray
                                  ? 'border-[#F59E0B]'
                                  : 'border-white/15'
                                : 'border-dashed border-white/20'
                          }`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px]">
                <span className={filled < lane.minStock ? 'font-bold text-[#EF4444]' : 'text-[#10B981]'}>
                  {filled}/{total} ({empty} empty)
                </span>
                {freshnessMode && lane.expiryAlert && (
                  <span className="font-bold text-[#F59E0B]">⚠ {lane.expiryAlert}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <section className="rounded-2xl border border-white/10 bg-[#12151B] overflow-hidden">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Box className="h-4 w-4 shrink-0 text-[#F59E0B]" />
            <h3 className="text-sm font-bold text-[#f5f1e8]">{tr(lang, 'shelfTitle')}</h3>
            <span className="rounded-full bg-[#10B981]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#10B981]">
              {viewMode === '3d' ? 'Live 3D' : 'Simulated Cam'}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-[#9ca3af]">
            Hover any product to inspect SKU · Click to pin & adjust stock · Drag to orbit 3D depth.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* View Mode Switcher: 3D Twin vs Photo Detection */}
          <div className="inline-flex h-8 items-center rounded-xl border border-white/15 bg-[#181C24] p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setViewMode('3d')}
              className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 transition ${
                viewMode === '3d' ? 'bg-[#F59E0B] text-[#0B0D10]' : 'text-[#9ca3af] hover:text-[#f5f1e8]'
              }`}
            >
              <Box className="h-3 w-3" /> 3D Twin
            </button>
            <button
              type="button"
              onClick={() => setViewMode('photo')}
              className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 transition ${
                viewMode === 'photo' ? 'bg-[#F59E0B] text-[#0B0D10]' : 'text-[#9ca3af] hover:text-[#f5f1e8]'
              }`}
            >
              <Camera className="h-3 w-3" /> Photo Detection
            </button>
          </div>

          {viewMode === '3d' && (
            <>
              {/* Accessible Toggle Switch for X-Ray Depth View */}
              <button
                type="button"
                role="switch"
                aria-checked={xray}
                onClick={() => setXray((v) => !v)}
                className={`inline-flex h-8 items-center gap-2 rounded-xl border px-2.5 text-[11px] font-bold transition active:scale-95 ${
                  xray
                    ? 'border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#F59E0B]'
                    : 'border-white/15 bg-[#181C24] text-[#f5f1e8] hover:border-[#F59E0B]/40'
                }`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>{tr(lang, 'xrayToggle')}</span>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                    xray ? 'bg-[#F59E0B]' : 'bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-3 w-3 rounded-full bg-[#0B0D10] shadow transition-transform ${
                      xray ? 'translate-x-3.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFreshnessMode((v) => !v)}
                aria-pressed={freshnessMode}
                className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-bold transition active:scale-95 ${
                  freshnessMode
                    ? 'border-[#EF4444] bg-[#EF4444] text-white'
                    : 'border-white/15 bg-[#181C24] text-[#f5f1e8] hover:border-[#EF4444]/50'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {tr(lang, 'freshnessToggle')}
              </button>

              <button
                type="button"
                onClick={() => setShowBoxes((v) => !v)}
                aria-pressed={showBoxes}
                className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-bold transition active:scale-95 ${
                  showBoxes
                    ? 'border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]'
                    : 'border-white/15 bg-[#181C24] text-[#9ca3af]'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                AI Boxes
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowQuickAdd((v) => !v)}
            aria-pressed={showQuickAdd}
            className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-bold transition active:scale-95 ${
              showQuickAdd
                ? 'border-[#10B981] bg-[#10B981] text-[#00180e]'
                : 'border-[#10B981]/40 bg-[#10B981]/15 text-[#10B981] hover:bg-[#10B981]/25'
            }`}
          >
            <PackagePlus className="h-3.5 w-3.5" />
            Add Product
          </button>

          {viewMode === '3d' && (
            <button
              type="button"
              onClick={triggerScan}
              disabled={scanning}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#F59E0B] px-3 text-[11px] font-bold text-[#0B0D10] transition hover:bg-[#fbbf24] active:scale-95 disabled:opacity-50"
            >
              <ScanLine className="h-3.5 w-3.5" />
              {scanning ? 'Scanning…' : tr(lang, 'scanShelfBtn')}
            </button>
          )}
        </div>
      </div>

      {/* Inline Quick "+ Add Product" Animated Drawer */}
      {showQuickAdd && (
        <div className="animate-shelf-drawer border-b border-white/10 bg-[#181C24]/95 px-4 py-3.5 text-xs space-y-3 sm:px-5">
          {/* Row 1: Quick Drop onto Existing Shelf Lanes */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#9ca3af]">
              <Sparkles className="h-3 w-3 text-[#F59E0B]" /> Quick Drop +1:
            </span>
            {allLanes.map((lane) => {
              const atCap = lane.stock >= lane.capacity;
              return (
                <button
                  key={lane.id}
                  type="button"
                  disabled={atCap}
                  onMouseEnter={() => handleHoverStart(lane)}
                  onMouseLeave={() => handleHoverEnd(lane.id)}
                  onClick={() => handleAdjustStock(lane, 1)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#12151B] px-2.5 py-1 text-[11px] font-semibold text-[#f5f1e8] transition hover:border-[#10B981]/50 hover:bg-[#10B981]/10 active:scale-95 disabled:opacity-40"
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: lane.colour }} />
                  {atCap ? `${lane.name} (Full)` : `+1 ${lane.name}`}
                </button>
              );
            })}
          </div>

          {/* Row 2: Add New Product onto 3D Shelf */}
          <form onSubmit={handleQuickAddSubmit} className="space-y-2 border-t border-white/10 pt-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[10px] font-bold uppercase tracking-wider text-[#9ca3af]">
                New Shelf SKU:
              </span>
              {QUICK_ADD_PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() =>
                    setAddForm((f) => ({
                      ...f,
                      name: preset.name,
                      price: preset.price,
                      mrp: preset.mrp,
                      color: preset.color,
                      brand: preset.brand,
                      category: preset.category,
                    }))
                  }
                  className="rounded-md border border-white/10 bg-[#12151B] px-2 py-0.5 text-[10px] font-semibold text-[#9ca3af] transition hover:border-[#F59E0B] hover:text-[#f5f1e8] active:scale-95"
                >
                  + {preset.name}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                required
                value={addForm.name}
                onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Product name (e.g. Amul Butter 100g)"
                className="h-8 min-w-[160px] flex-1 rounded-xl border border-white/15 bg-[#12151B] px-3 text-xs text-[#f5f1e8] outline-none transition focus:border-[#F59E0B]"
              />
              <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-[#12151B] px-2">
                <span className="text-[10px] text-[#9ca3af]">Qty</span>
                <input
                  type="number"
                  min="1"
                  max="12"
                  value={addForm.qty}
                  onChange={(e) =>
                    setAddForm((f) => ({ ...f, qty: Math.min(12, Math.max(1, Number(e.target.value || 1))) }))
                  }
                  className="h-8 w-10 bg-transparent text-center text-xs font-bold text-[#f5f1e8] outline-none"
                />
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-[#12151B] px-2">
                <span className="text-[10px] text-[#9ca3af]">Rate ₹</span>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={addForm.price}
                  onChange={(e) => setAddForm((f) => ({ ...f, price: Math.max(0, Number(e.target.value || 0)) }))}
                  className="h-8 w-12 bg-transparent text-center text-xs font-bold text-[#f5f1e8] outline-none"
                />
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-[#12151B] px-2">
                <span className="text-[10px] text-[#9ca3af]">MRP ₹</span>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={addForm.mrp}
                  onChange={(e) => setAddForm((f) => ({ ...f, mrp: Math.max(0, Number(e.target.value || 0)) }))}
                  className="h-8 w-12 bg-transparent text-center text-xs font-bold text-[#f5f1e8] outline-none"
                />
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-white/15 bg-[#12151B] px-2 py-1.5">
                {ADDED_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    onClick={() => setAddForm((f) => ({ ...f, color: c }))}
                    className={`flex h-4 w-4 items-center justify-center rounded-full transition ${
                      addForm.color === c ? 'scale-110 ring-2 ring-white' : 'opacity-70 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                  >
                    {addForm.color === c && <Check className="h-2.5 w-2.5 text-[#0B0D10]" />}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#10B981] px-3.5 text-[11px] font-bold text-[#00180e] transition hover:bg-[#34d399] active:scale-95"
              >
                <Plus className="h-3.5 w-3.5" />
                Drop onto Shelf
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Viewport: 3D Depth Twin OR Photo Detection View */}
      {viewMode === 'photo' ? (
        <div className="relative bg-[#0B0D10]">
          <ShelfPhotoDetectionView
            shelfProducts={allLanes}
            aiStatus={aiStatus}
            selectedId={pinnedId || hoveredId}
            onHoverStart={handleHoverStart}
            onHoverEnd={handleHoverEnd}
            onSelect={handleSelectItem}
          />
          <ProductPreviewCard
            item={inspectedItem}
            isPinned={Boolean(pinnedId && inspectedItem?.id === pinnedId)}
            onClose={() => {
              setPinnedId(null);
              setFocusTarget(null);
            }}
            onAdjustStock={handleAdjustStock}
            onFocus={(item) => item.focusPosition && setFocusTarget([...item.focusPosition])}
          />
        </div>
      ) : (
        <div className="relative h-[375px] w-full overflow-hidden bg-[#0B0D10]">
          {/* Clean 3D Context Badges (NO CLAHE or Auto-Flash badges on 3D render) */}
          <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap gap-1.5">
            {xray && (
              <span className="animate-shelf-badge rounded-lg border border-[#F59E0B]/40 bg-[#0B0D10]/85 px-2.5 py-1 text-[10px] font-bold text-[#F59E0B] backdrop-blur">
                X-Ray: Back-Row Ghost Slots Exposed
              </span>
            )}
            {freshnessMode && (
              <span className="animate-shelf-badge rounded-lg border border-[#EF4444]/50 bg-[#0B0D10]/90 px-2.5 py-1 text-[10px] font-bold text-[#EF4444] backdrop-blur">
                FEFO Heatmap: {expiringAlerts.length} expiring batch(es) highlighted
              </span>
            )}
            {inTransit.length > 0 && (
              <span className="animate-shelf-badge inline-flex items-center gap-1 rounded-lg border border-[#38BDF8]/40 bg-[#0B0D10]/90 px-2.5 py-1 text-[10px] font-bold text-[#38BDF8] backdrop-blur">
                <Truck className="h-3 w-3" />
                In-Transit Ghost Packs Shown
              </span>
            )}
            {addedItems.length > 0 && (
              <span className="animate-shelf-badge inline-flex items-center gap-1 rounded-lg border border-[#F59E0B]/40 bg-[#0B0D10]/90 px-2.5 py-1 text-[10px] font-bold text-[#F59E0B] backdrop-blur">
                <PackagePlus className="h-3 w-3" />
                {addedItems.length} Added SKU(s) on Shelf
              </span>
            )}
          </div>

          {/* Non-overlapping DOM-projected Labels for ALL Product Groups */}
          {(showBoxes || freshnessMode || xray) && webglSupported && (
            <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
              {allLanes.map((lane) => {
                const isHoveredLane = hoveredId === lane.id || pinnedId === lane.id;
                const isOut = lane.stock === 0;
                const labelTitle = isOut
                  ? `${lane.name} · OUT OF STOCK`
                  : `${lane.name} · ${lane.conf}% · ${lane.stock}/${lane.capacity} on shelf`;

                return (
                  <button
                    key={lane.id}
                    type="button"
                    ref={(el) => {
                      if (el) labelRefs.current[lane.id] = el;
                      else delete labelRefs.current[lane.id];
                    }}
                    title={labelTitle}
                    onMouseEnter={() => handleHoverStart(lane)}
                    onMouseLeave={() => handleHoverEnd(lane.id)}
                    onClick={() => handleSelectItem(lane)}
                    style={{ opacity: 0, left: 0, top: 0 }}
                    className={`pointer-events-auto absolute max-w-[205px] cursor-pointer select-none truncate rounded-md border px-2 py-0.5 text-[9px] font-bold leading-tight shadow backdrop-blur transition-colors duration-150 ${
                      isOut
                        ? isHoveredLane
                          ? 'border-[#EF4444] bg-[#2a0e12] text-[#EF4444] ring-1 ring-[#EF4444]'
                          : 'border-[#EF4444]/75 bg-[#180a0d]/95 text-[#EF4444]'
                        : isHoveredLane
                          ? 'border-[#F59E0B] bg-[#0B0D10] text-[#f5f1e8] ring-1 ring-[#F59E0B]/50'
                          : 'border-white/20 bg-[#0B0D10]/90 text-[#f5f1e8]'
                    }`}
                  >
                    {isOut ? (
                      <span>{lane.name} · OUT OF STOCK</span>
                    ) : (
                      <>
                        <span>{lane.name}</span>{' '}
                        <span className="text-[#10B981]">{lane.conf}%</span>
                        <span className="mx-1 text-white/30">·</span>
                        {lane.inTransitQty > 0 ? (
                          <span className="text-[#38BDF8]">
                            +{lane.inTransitQty} {lane.transitDays || 'Thu'}
                          </span>
                        ) : freshnessMode && lane.expiryAlert ? (
                          <span className="text-[#F59E0B]">⚠ {lane.expiryAlert}</span>
                        ) : (
                          <span className={lane.stock < lane.minStock ? 'text-[#EF4444]' : 'text-[#F59E0B]'}>
                            {xray
                              ? `${lane.stock}/${lane.capacity} (${lane.emptySlots} empty)`
                              : `${lane.stock} left`}
                          </span>
                        )}
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Hover / Pinned Product Preview Card */}
          <ProductPreviewCard
            item={inspectedItem}
            isPinned={Boolean(pinnedId && inspectedItem?.id === pinnedId)}
            onClose={() => {
              setPinnedId(null);
              setFocusTarget(null);
            }}
            onAdjustStock={handleAdjustStock}
            onFocus={(item) => item.focusPosition && setFocusTarget([...item.focusPosition])}
          />

          {/* Camera angle pills */}
          <div className="absolute bottom-3 right-3 z-10 flex gap-1 rounded-xl border border-white/10 bg-[#12151B]/90 p-1 backdrop-blur">
            {[
              ['iso', 'Isometric 3D'],
              ['top', 'Top Depth'],
              ['front', 'Front Eye'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setCameraPreset(id)}
                className={`rounded-lg px-2 py-1 text-[10px] font-bold transition active:scale-95 sm:px-2.5 ${
                  camPreset === id && !focusTarget
                    ? 'bg-[#F59E0B] text-[#0B0D10]'
                    : 'text-[#9ca3af] hover:text-[#f5f1e8]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {webglSupported ? (
            <WebGLErrorBoundary fallback={cssFallback}>
              <Canvas
                camera={{ position: [2.4, 2.2, 6.0], fov: 42 }}
                dpr={[1, 2]}
                onPointerMissed={() => {
                  setPinnedId(null);
                  setFocusTarget(null);
                }}
              >
                <ShelfScene
                  lanes={allLanes}
                  addedItems={addedItems}
                  xray={xray}
                  freshnessMode={freshnessMode}
                  showBoxes={showBoxes}
                  scanning={scanning}
                  hoveredId={hoveredId}
                  hoveredSlotKey={hoveredSlotKey}
                  newlyAddedSlots={newlyAddedSlots}
                  newlyAddedCustomIds={newlyAddedCustomIds}
                  reducedMotion={reducedMotion}
                  camPreset={camPreset}
                  focusTarget={focusTarget}
                  controlsRef={controlsRef}
                  labelRefs={labelRefs}
                  onHoverStart={handleHoverStart}
                  onHoverEnd={handleHoverEnd}
                  onSelect={handleSelectItem}
                />
                <OrbitControls
                  ref={controlsRef}
                  enableDamping
                  dampingFactor={0.08}
                  minDistance={3.2}
                  maxDistance={9}
                  maxPolarAngle={Math.PI / 2 - 0.05}
                />
              </Canvas>
            </WebGLErrorBoundary>
          ) : (
            cssFallback
          )}
        </div>
      )}

      {/* Freshness FEFO Alert or Responsive Equal-Height Summary Strip (ALL 6 products) */}
      {freshnessMode && viewMode === '3d' ? (
        <div className="animate-shelf-drawer flex flex-wrap items-center justify-between gap-2 border-t border-[#EF4444]/30 bg-[#EF4444]/10 px-4 py-2.5 text-[11px]">
          <span className="font-bold text-[#EF4444]">
            ⚠️ FEFO Alert:{' '}
            {expiringAlerts.length
              ? expiringAlerts.map((l) => `${l.name} (${l.expiryAlert})`).join(' · ')
              : 'No batches expiring within 14 days'}
          </span>
          <span className="font-semibold text-[#F59E0B]">Amber/Red = Older back-row batch</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-px border-t border-white/10 bg-white/10 text-[11px] min-[380px]:grid-cols-2 lg:grid-cols-3">
          {allLanes.map((lane) => {
            const active = hoveredId === lane.id || pinnedId === lane.id;
            const atCap = lane.stock >= lane.capacity;
            const dotColor =
              lane.status.tone === 'red'
                ? '#EF4444'
                : lane.status.tone === 'amber'
                  ? '#F59E0B'
                  : '#10B981';

            return (
              <div
                key={lane.id}
                onMouseEnter={() => handleHoverStart(lane)}
                onMouseLeave={() => handleHoverEnd(lane.id)}
                onClick={() => handleSelectItem(lane)}
                className={`flex min-h-[72px] cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 transition ${
                  active ? 'bg-[#1f2531]' : 'bg-[#141820] hover:bg-[#1a1f29]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: dotColor }}
                    />
                    <span title={lane.name} className="truncate font-bold text-[#f5f1e8]">
                      {lane.name}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-[#9ca3af]">
                    {lane.stock === 0 ? (
                      <strong className="text-[#EF4444]">
                        0/{lane.capacity} · OUT OF STOCK
                      </strong>
                    ) : lane.inTransitQty > 0 ? (
                      <strong className="text-[#38BDF8]">
                        {lane.stock}/{lane.capacity} · +{lane.inTransitQty} arriving {lane.transitDays || 'Thu'}
                      </strong>
                    ) : (
                      <>
                        <strong className={lane.stock < lane.minStock ? 'text-[#EF4444]' : 'text-[#F59E0B]'}>
                          {lane.stock}
                        </strong>
                        /{lane.capacity} ({lane.emptySlots} empty)
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={atCap}
                  title={atCap ? `${lane.name} shelf is full` : `Add +1 ${lane.name} to shelf`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAdjustStock(lane, 1);
                  }}
                  className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-md border border-[#10B981]/35 bg-[#10B981]/15 px-2 text-[10px] font-bold text-[#10B981] transition hover:bg-[#10B981] hover:text-[#00180e] active:scale-95 disabled:opacity-35"
                >
                  <Plus className="h-2.5 w-2.5" />1
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
