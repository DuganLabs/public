export class TenantRequestError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

// Limit actual bytes read, including streamed requests without a declared size.
export async function readBoundedText(request, maxBytes) {
  const reader = request.body?.getReader();
  if (!reader) throw new TenantRequestError(400, 'invalid-request');
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new TenantRequestError(413, 'body-too-large');
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export async function readTenantJson(request, fields, maxBytes = 4096) {
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    throw new TenantRequestError(403, 'forbidden');
  }
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    throw new TenantRequestError(415, 'json-required');
  }
  const text = await readBoundedText(request, maxBytes);
  let data;
  try { data = JSON.parse(text); } catch { /* rejected below */ }
  if (!data || typeof data !== 'object' || Array.isArray(data)
    || Object.keys(data).some((key) => !fields.includes(key))) {
    throw new TenantRequestError(400, 'invalid-request');
  }
  return data;
}
