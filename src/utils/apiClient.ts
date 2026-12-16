export class ApiHtmlResponseError extends Error {
  public readonly statusCode: number;

  constructor(statusCode: number) {
    super(
      statusCode === 401 || statusCode === 403
        ? 'Tu sesión de acceso ha caducado o requiere recargar la página para conectar con el servidor.'
        : 'No se pudo conectar con la API del servidor en esta vista previa (respuesta HTML por sesión caducada o servidor inactivo). Recarga la página para reconectar o continúa usando el motor táctico local.'
    );
    this.name = 'ApiHtmlResponseError';
    this.statusCode = statusCode;
  }
}

export class ApiRequestError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.statusCode = statusCode;
  }
}

export function looksLikeHtmlPayload(text: string, contentType = ''): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html')) return true;
  const trimmed = text.trimStart().toLowerCase();
  return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || trimmed.startsWith('<');
}

export async function safeParseJsonResponse<T = Record<string, unknown>>(
  res: Response
): Promise<{ data: T | null; isHtml: boolean; rawText: string }> {
  const contentType = res.headers.get('content-type') ?? '';
  const rawText = await res.text();
  if (looksLikeHtmlPayload(rawText, contentType)) {
    return { data: null, isHtml: true, rawText };
  }
  if (!rawText.trim()) {
    return { data: null, isHtml: false, rawText };
  }
  try {
    return { data: JSON.parse(rawText) as T, isHtml: false, rawText };
  } catch {
    return { data: null, isHtml: false, rawText };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchApiJson<T = Record<string, unknown>>(
  url: string,
  init?: RequestInit,
  fallbackErrorMessage = 'No se pudo completar la petición al servidor.',
  retriesLeft = 1
): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
  });
  const { data, isHtml } = await safeParseJsonResponse<T & { error?: string }>(res);

  // If proxy returned transient gateway/startup HTML (e.g. cold container wake-up), retry once briefly
  if (isHtml && retriesLeft > 0 && (res.status === 502 || res.status === 503 || res.status === 504)) {
    await sleep(850);
    return fetchApiJson<T>(url, init, fallbackErrorMessage, retriesLeft - 1);
  }

  if (isHtml) {
    throw new ApiHtmlResponseError(res.status);
  }

  if (!res.ok) {
    const serverMessage =
      data && typeof data === 'object' && typeof data.error === 'string' && data.error.trim()
        ? data.error
        : fallbackErrorMessage;
    throw new ApiRequestError(serverMessage, res.status);
  }

  if (data === null) {
    throw new ApiRequestError(
      'El servidor devolvió una respuesta no válida. Inténtalo de nuevo en unos segundos.',
      res.status
    );
  }

  return data;
}
