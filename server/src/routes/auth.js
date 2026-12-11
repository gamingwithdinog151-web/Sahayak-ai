import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../db/index.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { otpMode, requestOtp, verifyOtp } from '../services/otp.js';
import { ah, HttpError, logActivity, normalizeMobile, parse } from '../utils/http.js';

const mobileSchema = z.object({ mobile: z.string().min(10).max(16) });
const verifySchema = z.object({ mobile: z.string().min(10).max(16), code: z.string().regex(/^\d{4,8}$/, 'Enter the OTP digits') });
const passwordSetSchema = z.object({ password: z.string().min(8, 'Password must be at least 8 characters').max(72) });
const passwordLoginSchema = z.object({
  mobile: z.string().min(10).max(16),
  password: z.string().min(1).max(72),
});
const profileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.union([z.string().trim().email().max(120), z.literal('')]).optional(),
});

const DUMMY_BCRYPT_HASH = bcrypt.hashSync('sahayak-timing-guard-placeholder', 10);

export function authRoutes() {
  const r = Router();
  const otpLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many OTP requests. Try again in a few minutes.' } });
  const verifyLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 15, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many attempts. Try again later.' } });

  r.get('/mode', (_req, res) => res.json({ otpMode: otpMode() }));

  r.post('/otp/request', otpLimiter, ah(async (req, res) => {
    const { mobile: raw } = parse(mobileSchema, req.body);
    const mobile = normalizeMobile(raw);
    if (!mobile) throw new HttpError(400, 'Enter a valid 10-digit Indian mobile number');
    const result = await requestOtp(mobile);
    res.json({ ok: true, mobile, ...result });
  }));

  r.post('/otp/verify', verifyLimiter, ah(async (req, res) => {
    const { mobile: raw, code } = parse(verifySchema, req.body);
    const mobile = normalizeMobile(raw);
    if (!mobile) throw new HttpError(400, 'Enter a valid 10-digit Indian mobile number');
    const ok = await verifyOtp(mobile, code);
    if (!ok) throw new HttpError(401, 'Incorrect or expired OTP');

    const { rows } = await db().query(
      `INSERT INTO users (mobile, last_login_at) VALUES ($1, now())
       ON CONFLICT (mobile) DO UPDATE SET last_login_at = now()
       RETURNING id, mobile, name, email, (password_hash IS NOT NULL) AS has_password, token_version, created_at, last_login_at, (xmax = 0) AS created`,
      [mobile]
    );
    const user = rows[0];
    await logActivity(db(), { shopId: null, userId: user.id, action: 'login', entity: 'user', entityId: user.id, details: { mode: otpMode() } });
    const { rows: shops } = await db().query(
      `SELECT s.*, m.role FROM shop_members m JOIN shops s ON s.id = m.shop_id WHERE m.user_id = $1 ORDER BY s.id`,
      [user.id]
    );
    const { token_version: _tv, created: isNew, ...safe } = user;
    res.json({ token: signToken(user), user: safe, shops, isNewUser: isNew, authMode: otpMode() });
  }));

  r.post('/password/login', verifyLimiter, ah(async (req, res) => {
    const { mobile: raw, password } = parse(passwordLoginSchema, req.body);
    const mobile = normalizeMobile(raw);
    if (!mobile) throw new HttpError(400, 'Enter a valid 10-digit Indian mobile number');

    const { rows } = await db().query(
      'SELECT id, mobile, name, email, password_hash, token_version, created_at, last_login_at FROM users WHERE mobile = $1',
      [mobile]
    );
    const found = rows[0];
    const hashToCompare = found?.password_hash || DUMMY_BCRYPT_HASH;
    const match = await bcrypt.compare(password, hashToCompare);
    if (!found || !found.password_hash || !match) {
      throw new HttpError(401, 'Invalid mobile number or password');
    }

    const { rows: updatedRows } = await db().query(
      `UPDATE users SET last_login_at = now() WHERE id = $1
       RETURNING id, mobile, name, email, (password_hash IS NOT NULL) AS has_password, token_version, created_at, last_login_at`,
      [found.id]
    );
    const user = updatedRows[0];
    await logActivity(db(), { shopId: null, userId: user.id, action: 'login', entity: 'user', entityId: user.id, details: { mode: 'password' } });
    const { rows: shops } = await db().query(
      `SELECT s.*, m.role FROM shop_members m JOIN shops s ON s.id = m.shop_id WHERE m.user_id = $1 ORDER BY s.id`,
      [user.id]
    );
    const { token_version: _tv, ...safe } = user;
    res.json({ token: signToken(user), user: safe, shops, authMode: 'password' });
  }));

  r.post('/password/set', requireAuth, ah(async (req, res) => {
    const { password } = parse(passwordSetSchema, req.body);
    const hash = await bcrypt.hash(password, 12);
    await db().query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
    await logActivity(db(), { shopId: null, userId: req.user.id, action: 'password_set', entity: 'user', entityId: req.user.id });
    res.json({ ok: true, hasPassword: true });
  }));

  r.get('/me', requireAuth, ah(async (req, res) => {
    const { rows: shops } = await db().query(
      `SELECT s.*, m.role FROM shop_members m JOIN shops s ON s.id = m.shop_id WHERE m.user_id = $1 ORDER BY s.id`,
      [req.user.id]
    );
    const { token_version: _tv, ...safe } = req.user;
    res.json({ user: safe, shops, authMode: otpMode() });
  }));

  r.patch('/me', requireAuth, ah(async (req, res) => {
    const body = parse(profileSchema, req.body);
    const { rows } = await db().query(
      `UPDATE users SET name = COALESCE($1, name), email = COALESCE($2, email) WHERE id = $3
       RETURNING id, mobile, name, email, (password_hash IS NOT NULL) AS has_password, created_at, last_login_at`,
      [body.name ?? null, body.email === undefined ? null : body.email || null, req.user.id]
    );
    res.json({ user: rows[0] });
  }));

  // Logs out everywhere by invalidating all issued tokens.
  r.post('/logout', requireAuth, ah(async (req, res) => {
    await db().query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [req.user.id]);
    res.json({ ok: true });
  }));

  return r;
}
