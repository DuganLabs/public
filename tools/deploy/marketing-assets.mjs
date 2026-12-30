import { createHash } from 'node:crypto';

const API = 'https://api.cloudflare.com/client/v4';
const WORKER = 'greenput-marketing';
const MAX_ASSET_BYTES = 25 * 1024 * 1024;
const accountId = /^[a-f0-9]{32}$/;
const sha256Hex = /^[a-f0-9]{64}$/;
const jwtFormat = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const marketingPath = /^\/(css|fonts|screens)\/[a-zA-Z0-9-]+\.(css|ttf|webp)$/;
const assetTypes = {
  css: { extension: 'css', mime: 'text/css; charset=utf-8' },
  fonts: { extension: 'ttf', mime: 'font/ttf' },
  screens: { extension: 'webp', mime: 'image/webp' },
};

function assetManifest(files) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('Marketing asset manifest is empty');
  }
  const manifest = Object.create(null);
  const byHash = new Map();
  for (const file of files) {
    const { path, bytes, sha256 } = file ?? {};
    const match = typeof path === 'string' && marketingPath.exec(path);
    const type = match && assetTypes[match[1]];
    if (!type || type.extension !== match[2] || Object.hasOwn(manifest, path)
      || !Buffer.isBuffer(bytes) || bytes.length > MAX_ASSET_BYTES
      || typeof sha256 !== 'string' || !sha256Hex.test(sha256)) {
      throw new Error('Invalid marketing asset manifest entry');
    }

    // Snapshot the verified bytes before awaiting a provider response.
    const contents = Buffer.from(bytes);
    if (createHash('sha256').update(contents).digest('hex') !== sha256) {
      throw new Error('Marketing asset bytes do not match the verified digest');
    }

    // Direct Upload accepts SHA-256 of base64 bytes plus the extension, cut to
    // 32 hex characters. Wrangler uses BLAKE3 for the same asset identity input.
    const hash = createHash('sha256')
      .update(contents.toString('base64'))
      .update(type.extension)
      .digest('hex')
      .slice(0, 32);
    const existing = byHash.get(hash);
    if (existing && (existing.sha256 !== sha256 || existing.mime !== type.mime)) {
      throw new Error('Conflicting marketing asset identifiers');
    }
    manifest[path] = { hash, size: contents.length };
    byHash.set(hash, { bytes: contents, mime: type.mime, sha256 });
  }
  return { manifest, byHash };
}

function jwt(value) {
  if (typeof value !== 'string' || !jwtFormat.test(value)) {
    throw new Error('Marketing asset upload did not return a valid token');
  }
  return value;
}

function singleAssetMode(uploadJwt) {
  try {
    const claims = JSON.parse(Buffer.from(uploadJwt.split('.')[1], 'base64url').toString('utf8'));
    return claims?.wrangler_single_asset_uploads === true;
  } catch {
    throw new Error('Invalid marketing asset session token');
  }
}

function validatedBuckets(buckets, byHash) {
  if (!Array.isArray(buckets)) throw new Error('Missing marketing asset upload buckets');
  const known = new Set();
  return buckets.map(bucket => {
    if (!Array.isArray(bucket) || bucket.length === 0) {
      throw new Error('Invalid marketing asset upload bucket');
    }
    return bucket.map(hash => {
      if (!byHash.has(hash) || known.has(hash)) {
        throw new Error('Marketing asset session asked for an unexpected asset');
      }
      known.add(hash);
      return hash;
    });
  });
}

/** Upload only the fixed marketing Worker’s verified static assets. */
export async function uploadMarketingAssets(files, { account, token, fetcher = fetch } = {}) {
  if (typeof account !== 'string' || !accountId.test(account)
    || typeof token !== 'string' || !/^[\x21-\x7e]+$/.test(token)
    || typeof fetcher !== 'function') {
    throw new Error('Invalid marketing asset upload configuration');
  }
  const { manifest, byHash } = assetManifest(files);
  const base = API + '/accounts/' + account + '/workers';
  async function post(path, authorization, body, contentType, step, timeout) {
    const headers = { Authorization: 'Bearer ' + authorization, Accept: 'application/json' };
    if (contentType) headers['Content-Type'] = contentType;
    try {
      const response = await fetcher(base + path, {
        method: 'POST', headers, body, redirect: 'error', credentials: 'omit',
        signal: AbortSignal.timeout(timeout),
      });
      if (response.ok && !response.redirected) {
        const data = await response.json();
        if (data?.success === true && data.result
          && (data.errors === undefined || Array.isArray(data.errors) && data.errors.length === 0)) {
          return { result: data.result, status: response.status };
        }
      }
    } catch {
      // Never expose provider responses or transport errors containing credentials.
    }
    throw new Error('Marketing asset ' + step + ' request failed');
  }

  const { result: session } = await post('/scripts/' + WORKER + '/assets-upload-session',
    token, JSON.stringify({ manifest }), 'application/json', 'session', 20000);
  const uploadJwt = jwt(session.jwt);
  const buckets = validatedBuckets(session.buckets, byHash);
  // Cloudflare supplies the completion JWT in the session response when every
  // asset is already present.
  if (buckets.length === 0) return uploadJwt;

  const single = singleAssetMode(uploadJwt);
  const uploads = single ? buckets.flat().map(hash => [hash]) : buckets;
  let completionJwt;
  for (const [index, bucket] of uploads.entries()) {
    const final = index === uploads.length - 1;
    let response;
    if (single) {
      const [hash] = bucket;
      const asset = byHash.get(hash);
      response = await post('/assets/upload/' + hash, uploadJwt, asset.bytes, asset.mime, 'bucket', 120000);
    } else {
      const form = new FormData();
      for (const hash of bucket) {
        const asset = byHash.get(hash);
        form.append(hash, new Blob([asset.bytes.toString('base64')], { type: asset.mime }), hash);
      }
      response = await post('/assets/upload?base64=true', uploadJwt, form, undefined, 'bucket', 120000);
      if (response.status !== (final ? 201 : 202)) {
        throw new Error('Unexpected marketing asset bucket status');
      }
    }

    if (final) completionJwt = jwt(response.result.jwt);
    else if (response.result.jwt !== undefined) {
      throw new Error('Marketing asset session returned an early completion token');
    }
  }
  return completionJwt;
}
