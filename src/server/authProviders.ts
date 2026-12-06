import { createHash } from 'node:crypto';

export function appOrigin() {
  const raw = process.env.DENTAL_OS_PUBLIC_ORIGIN?.trim();
  if (!raw) return null;
  const url = new URL(raw);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
    return null;
  }
  return url.origin;
}

function mailSettings() {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.DENTAL_OS_MAIL_FROM?.trim();
  return key && from && appOrigin() ? { key, from } : null;
}

export function mailConfigured() {
  return Boolean(mailSettings());
}

export async function sendAuthMail(email: string, subject: string, text: string) {
  const settings = mailSettings();
  if (!settings) return false;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${settings.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: settings.from, to: [email], subject, text }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Email provider returned status ${response.status}.`);
  return true;
}

export function authLink(path: string, token: string) {
  const origin = appOrigin();
  if (!origin) throw new Error('Public origin is not configured.');
  const url = new URL(path, origin);
  url.searchParams.set('token', token);
  return url.toString();
}

export function googleSettings() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  const origin = appOrigin();
  return clientId && clientSecret && origin ? {
    clientId, clientSecret, redirect: new URL('/api/auth/google/callback', origin).toString(),
  } : null;
}

export function googleAuthorization(settings: NonNullable<ReturnType<typeof googleSettings>>, state: string, verifier: string) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: settings.clientId, redirect_uri: settings.redirect, response_type: 'code',
    scope: 'openid email', state, nonce: state, code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  }).toString();
  return url.toString();
}

export async function googleIdentity(
  settings: NonNullable<ReturnType<typeof googleSettings>>,
  code: string, verifier: string, nonce: string,
) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: settings.clientId, client_secret: settings.clientSecret, redirect_uri: settings.redirect,
      grant_type: 'authorization_code', code, code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Google did not accept the authorization code.');
  const { id_token: token } = await response.json() as { id_token?: string };
  if (!token) throw new Error('Google did not return an identity token.');
  const [header, payload, signature, ...remaining] = token.split('.');
  if (!header || !payload || !signature || remaining.length) throw new Error('Invalid Google identity token.');
  const tokenHeader = JSON.parse(Buffer.from(header, 'base64url').toString()) as { alg?: string; kid?: string };
  if (tokenHeader.alg !== 'RS256' || !tokenHeader.kid) throw new Error('Invalid Google signature algorithm.');
  const keys = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(8000) });
  if (!keys.ok) throw new Error('Could not fetch Google signing keys.');
  const keySet = await keys.json() as { keys: Array<JsonWebKey & { kid: string }> };
  const jwk = keySet.keys.find((key) => key.kid === tokenHeader.kid);
  if (!jwk) throw new Error('Unknown Google signing key.');
  const publicKey = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  if (!await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey,
    Uint8Array.from(Buffer.from(signature, 'base64url')), new TextEncoder().encode(`${header}.${payload}`))) {
    throw new Error('Google signature could not be verified.');
  }
  const identity = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
    sub?: string; iss?: string; aud?: string; exp?: number; nonce?: string; email?: string; email_verified?: boolean;
  };
  if (!identity.sub || !identity.iss || !['https://accounts.google.com', 'accounts.google.com'].includes(identity.iss) ||
    identity.aud !== settings.clientId || !identity.exp || identity.exp * 1000 <= Date.now() ||
    identity.nonce !== nonce || identity.email_verified !== true || !identity.email) {
    throw new Error('Google identity could not be verified.');
  }
  return { subject: identity.sub };
}
