import crypto from 'node:crypto';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { HttpError } from '../utils/http.js';

const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;

/** 'twilio' = real SMS via Twilio Verify, 'demo' = clearly-labelled test OTP shown on screen, 'disabled' = not configured. */
export function otpMode() {
  const t = config.twilio;
  if (t.accountSid && t.authToken && t.verifySid) return 'twilio';
  if (config.demoOtp) return 'demo';
  return 'disabled';
}

function hashCode(mobile, code) {
  return crypto.createHmac('sha256', config.otpSecret).update(`${mobile}:${code}`).digest('hex');
}

async function twilioRequest(pathname, body) {
  const t = config.twilio;
  const res = await fetch(`https://verify.twilio.com/v2/Services/${t.verifySid}/${pathname}`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${t.accountSid}:${t.authToken}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export async function requestOtp(mobile) {
  const mode = otpMode();
  if (mode === 'disabled') {
    throw new HttpError(503, 'OTP login is not configured. Set Twilio Verify credentials, or DEMO_OTP_MODE=true for local testing.');
  }
  if (mode === 'twilio') {
    const r = await twilioRequest('Verifications', { To: mobile, Channel: 'sms' });
    if (!r.ok) throw new HttpError(502, 'Could not send the SMS. Please try again shortly.');
    return { mode };
  }
  const code = String(crypto.randomInt(100000, 1000000));
  await db().query(
    `INSERT INTO otp_codes (mobile, code_hash, expires_at) VALUES ($1, $2, $3)`,
    [mobile, hashCode(mobile, code), new Date(Date.now() + OTP_TTL_MS)]
  );
  // DEMO MODE ONLY: no SMS is sent; the code is returned so the tester can enter it.
  return { mode, demoOtp: code, expiresInSeconds: OTP_TTL_MS / 1000 };
}

export async function verifyOtp(mobile, code) {
  const mode = otpMode();
  if (mode === 'disabled') throw new HttpError(503, 'OTP login is not configured.');
  if (mode === 'twilio') {
    const r = await twilioRequest('VerificationCheck', { To: mobile, Code: code });
    return r.ok && r.data?.status === 'approved';
  }
  const { rows } = await db().query(
    `SELECT id, code_hash, attempts FROM otp_codes
     WHERE mobile = $1 AND consumed_at IS NULL AND expires_at > now()
     ORDER BY created_at DESC LIMIT 1`,
    [mobile]
  );
  const row = rows[0];
  if (!row || row.attempts >= MAX_ATTEMPTS) return false;
  const expected = Buffer.from(row.code_hash, 'hex');
  const actual = Buffer.from(hashCode(mobile, code), 'hex');
  if (!crypto.timingSafeEqual(expected, actual)) {
    await db().query('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
    return false;
  }
  await db().query('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [row.id]);
  return true;
}
