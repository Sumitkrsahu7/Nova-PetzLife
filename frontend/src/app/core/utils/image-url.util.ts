import { environment } from '../../../environments/environment';

export const DEFAULT_PRODUCT_IMAGE =
  'https://images.unsplash.com/photo-1583337130417-3346a1be7dee?auto=format&fit=crop&w=500&q=80';

function getBackendOrigin(): string {
  const apiUrl = (environment.apiUrl || '').trim().replace(/\/+$/, '');
  if (!apiUrl || apiUrl.startsWith('/')) {
    return '';
  }
  return apiUrl.replace(/\/api\/v1$/i, '');
}

/**
 * Normalizes product, gallery, and variant image URLs for the customer storefront.
 * Resolves backend-relative `/api/v1/media/...` paths against the configured backend origin
 * without double-prefixing and preserves absolute HTTPS and `assets/` URLs.
 */
export function resolveProductImageUrl(
  url?: string | null,
  fallback: string = DEFAULT_PRODUCT_IMAGE
): string {
  const raw = (url || '').trim();
  if (!raw) return fallback;

  if (
    raw.startsWith('assets/') ||
    raw.startsWith('/assets/') ||
    raw.startsWith('data:image/')
  ) {
    return raw;
  }

  const backendOrigin = getBackendOrigin();

  // Rewrite stale localhost upload URLs when running against a remote backend
  if (
    backendOrigin &&
    !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(backendOrigin) &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/v1\/media\//i.test(raw)
  ) {
    return raw.replace(
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i,
      backendOrigin
    );
  }

  if (raw.startsWith('/api/')) {
    return backendOrigin ? `${backendOrigin}${raw}` : raw;
  }

  if (raw.startsWith('api/')) {
    return backendOrigin ? `${backendOrigin}/${raw}` : `/${raw}`;
  }

  if (raw.startsWith('/uploads/')) {
    return backendOrigin ? `${backendOrigin}${raw}` : raw;
  }

  if (/^https?:\/\//i.test(raw)) {
    return raw;
  }

  return fallback;
}
