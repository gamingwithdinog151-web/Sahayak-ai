import 'dotenv/config';

const env = process.env;
const isProd = env.NODE_ENV === 'production';
const isRender = env.RENDER === 'true' || Boolean(env.RENDER_EXTERNAL_URL);

if (isProd && (!env.JWT_SECRET || env.JWT_SECRET.length < 32)) {
  throw new Error('JWT_SECRET must be set (32+ characters) in production.');
}

/**
 * Normalizes AI_SERVICE_URL so Render Blueprint `fromService` values
 * (e.g. `sahayak-ai-vision:10000` or `sahayak-ai-vision.onrender.com` without scheme)
 * work seamlessly alongside full `http://...` / `https://...` URLs.
 */
export function normalizeServiceUrl(raw, fallback = 'http://127.0.0.1:8000') {
  const trimmed = String(raw || fallback).trim().replace(/\/+$/, '');
  if (!trimmed) return fallback;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.endsWith('.onrender.com') && !trimmed.includes(':')) {
    return `https://${trimmed}`;
  }
  return `http://${trimmed}`;
}

const demoRequested = env.DEMO_OTP_MODE === 'true';
const demoAllowedInProd = env.ALLOW_DEMO_IN_PRODUCTION === 'true';

const rawOrigins = [
  ...(env.CLIENT_ORIGIN || (isProd ? '' : 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4000,http://127.0.0.1:4000')).split(','),
  env.RENDER_EXTERNAL_URL || '',
]
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const defaultTrustProxy = isProd || isRender ? 1 : false;

export const config = {
  isProd,
  isRender,
  port: Number(env.PORT || 4000),
  trustProxy:
    env.TRUST_PROXY !== undefined && env.TRUST_PROXY !== ''
      ? Number(env.TRUST_PROXY) || env.TRUST_PROXY
      : defaultTrustProxy,
  jwtSecret: env.JWT_SECRET || 'dev-only-insecure-secret-change-me-0000000000',
  jwtExpires: env.JWT_EXPIRES_IN || '7d',
  databaseUrl: (env.DATABASE_URL || '').trim(),
  allowPgliteInProd: env.ALLOW_PGLITE_IN_PRODUCTION === 'true',
  pgliteDir: env.PGLITE_DIR || './data/pglite',
  uploadDir: env.UPLOAD_DIR || './data/uploads',
  clientDist: env.CLIENT_DIST_DIR || '../client/dist',
  aiServiceUrl: normalizeServiceUrl(env.AI_SERVICE_URL, 'http://127.0.0.1:8000'),
  aiServiceKey: (env.AI_SERVICE_KEY || '').trim(),
  aiTimeoutMs: Math.max(5000, Number(env.AI_TIMEOUT_MS || 120000)),
  aiHealthTimeoutMs: Math.max(2000, Number(env.AI_HEALTH_TIMEOUT_MS || 15000)),
  clientOrigins: Array.from(new Set(rawOrigins)),
  demoOtp: demoRequested && (!isProd || demoAllowedInProd),
  otpSecret: env.OTP_HASH_SECRET || env.JWT_SECRET || 'dev-otp-secret',
  twilio: {
    accountSid: (env.TWILIO_ACCOUNT_SID || '').trim(),
    authToken: (env.TWILIO_AUTH_TOKEN || '').trim(),
    verifySid: (env.TWILIO_VERIFY_SERVICE_SID || '').trim(),
  },
  whatsappCloud: {
    token: (env.WHATSAPP_CLOUD_TOKEN || '').trim(),
    phoneNumberId: (env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
    apiVersion: env.WHATSAPP_API_VERSION || 'v21.0',
  },
};
