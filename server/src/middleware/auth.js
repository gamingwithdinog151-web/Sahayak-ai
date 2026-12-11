import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { ah, HttpError } from '../utils/http.js';

export function signToken(user) {
  return jwt.sign({ sub: String(user.id), tv: user.token_version }, config.jwtSecret, {
    expiresIn: config.jwtExpires,
  });
}

export const requireAuth = ah(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new HttpError(401, 'Please sign in');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw new HttpError(401, 'Your session has expired. Please sign in again');
  }
  const { rows } = await db().query(
    'SELECT id, mobile, name, email, (password_hash IS NOT NULL) AS has_password, token_version, created_at, last_login_at FROM users WHERE id = $1',
    [Number(payload.sub)]
  );
  const user = rows[0];
  if (!user || user.token_version !== payload.tv) {
    throw new HttpError(401, 'Your session has expired. Please sign in again');
  }
  req.user = user;
  next();
});

/** Resolves the active shop from the X-Shop-Id header (or the user's first shop) and checks membership. */
export const requireShop = ah(async (req, _res, next) => {
  const raw = req.headers['x-shop-id'];
  const params = [req.user.id];
  let sql = `SELECT s.*, m.role FROM shop_members m JOIN shops s ON s.id = m.shop_id WHERE m.user_id = $1`;
  if (raw) {
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Invalid shop id');
    sql += ' AND s.id = $2';
    params.push(id);
  }
  sql += ' ORDER BY s.id LIMIT 1';
  const { rows } = await db().query(sql, params);
  if (!rows[0]) {
    throw new HttpError(raw ? 403 : 404, raw ? 'You do not have access to this shop' : 'Create a shop first');
  }
  req.shop = rows[0];
  next();
});

export function requireOwner(req, _res, next) {
  if (req.shop?.role === 'owner') return next();
  return next(new HttpError(403, 'Only the shop owner can do this'));
}
