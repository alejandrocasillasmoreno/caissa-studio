import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiHtmlResponseError, ApiRequestError, fetchApiJson, looksLikeHtmlPayload, safeParseJsonResponse } from './apiClient';

test('looksLikeHtmlPayload identifies doctype and html fragments accurately', () => {
  assert.equal(looksLikeHtmlPayload('<!doctype html><html></html>', 'text/html'), true);
  assert.equal(looksLikeHtmlPayload('   <!DOCTYPE html>', 'application/json'), true);
  assert.equal(looksLikeHtmlPayload('{"ok":true}', 'application/json'), false);
});

test('safeParseJsonResponse never throws SyntaxError on HTML response with HTTP 200', async () => {
  const fakeHtmlResponse = new Response('<!doctype html><html><body>SPA</body></html>', {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });

  const parsed = await safeParseJsonResponse(fakeHtmlResponse);
  assert.equal(parsed.isHtml, true);
  assert.equal(parsed.data, null);
});

test('safeParseJsonResponse parses valid JSON errors and payloads cleanly', async () => {
  const errorResponse = new Response(JSON.stringify({ error: 'Falta GEMINI_API_KEY' }), {
    status: 503,
    headers: { 'content-type': 'application/json' },
  });

  const parsed = await safeParseJsonResponse<{ error: string }>(errorResponse);
  assert.equal(parsed.isHtml, false);
  assert.equal(parsed.data?.error, 'Falta GEMINI_API_KEY');

  const htmlErr = new ApiHtmlResponseError(502);
  assert.ok(!htmlErr.message.includes('Unexpected token'));
  const reqErr = new ApiRequestError('Error controlado', 400);
  assert.equal(reqErr.statusCode, 400);
});

test('fetchApiJson retries once on transient 502 HTML gateway response and succeeds when backend wakes up', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    if (calls === 1) {
      return new Response('<!doctype html><html><body>Booting</body></html>', {
        status: 502,
        headers: { 'content-type': 'text/html' },
      });
    }
    return new Response(JSON.stringify({ status: 'ok' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const data = await fetchApiJson<{ status: string }>('/api/health', undefined, 'err', 1);
    assert.equal(calls, 2);
    assert.equal(data.status, 'ok');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
