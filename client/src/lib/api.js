const TOKEN_KEY = 'sahayak_token';
const SHOP_KEY = 'sahayak_shop_id';
const API_BASE = String(import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
let memToken = '';
let memShopId = '';

export function resolveApiUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path) || path.startsWith('blob:') || path.startsWith('data:')) {
    return path;
  }
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE ? `${API_BASE}${cleanPath}` : cleanPath;
}

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || memToken || '';
  } catch {
    return memToken || '';
  }
}

export function setToken(token) {
  memToken = token || '';
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage restriction errors
  }
}

export function getShopId() {
  try {
    return localStorage.getItem(SHOP_KEY) || memShopId || '';
  } catch {
    return memShopId || '';
  }
}

export function setShopId(id) {
  memShopId = id ? String(id) : '';
  try {
    if (id) localStorage.setItem(SHOP_KEY, String(id));
    else localStorage.removeItem(SHOP_KEY);
  } catch {
    // Ignore storage restriction errors
  }
}

function authHeaders(extra = {}) {
  const headers = { ...extra };
  const token = getToken();
  const shopId = getShopId();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (shopId) headers['X-Shop-Id'] = shopId;
  return headers;
}

export async function apiFetch(path, options = {}) {
  const isForm = options.body instanceof FormData;
  const headers = authHeaders(
    isForm ? options.headers : { 'Content-Type': 'application/json', ...(options.headers || {}) }
  );
  const res = await fetch(resolveApiUrl(path), { ...options, headers });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error(data?.error || data?.detail || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function fetchBlobUrl(path) {
  const res = await fetch(resolveApiUrl(path), { headers: authHeaders() });
  if (!res.ok) throw new Error(`Could not load media (${res.status})`);
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function downloadCsv(path, filename) {
  const res = await fetch(resolveApiUrl(path), { headers: authHeaders() });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
