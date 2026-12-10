#!/usr/bin/env node
/**
 * Generates POSTGRES_PASSWORD, PGRST_JWT_SECRET, and a matching 10-year
 * service_role JWT (SUPABASE_SECRET_KEY) for /srv/sesli-oda/.env.
 *
 * Usage:
 *   node deploy/postgres/gen-pgrst-env.mjs
 */
const { createHmac, randomBytes } = require('node:crypto');

const b64url = (input) =>
  Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

function signJwt(payload, secret) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac('sha256', secret)
    .update(`${header}.${body}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${header}.${body}.${sig}`;
}

const pgPassword = randomBytes(24).toString('hex');
const jwtSecret = randomBytes(32).toString('hex');
const iat = Math.floor(Date.now() / 1000);
const exp = iat + 60 * 60 * 24 * 365 * 10;
const serviceKey = signJwt({ role: 'service_role', iss: 'sesli-oda', iat, exp }, jwtSecret);

process.stdout.write(`# /srv/sesli-oda/.env dosyasına eklenecek/güncellenecek satırlar:
POSTGRES_PASSWORD=${pgPassword}
PGRST_JWT_SECRET=${jwtSecret}
SUPABASE_URL=http://rest:3000
SUPABASE_SECRET_KEY=${serviceKey}
`);
