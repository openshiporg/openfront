import { headers } from "next/headers";

/**
 * Get the base URL for the application dynamically
 * Works both server-side and client-side without requiring environment variables
 * (set APP_URL to pin it)
 */

export async function getBaseUrl(): Promise<string> {
  // Client-side: use window.location
  if (typeof window !== 'undefined') {
    return window.location.origin;
  }

  // Server-side: APP_URL when set, else the Host this request arrived on.
  // X-Forwarded-* headers are never read: any caller can send them.
  try {
    const { originFromHeaders } = await import('@/features/keystone/mcp-oauth/core');
    const origin = originFromHeaders(await headers());
    if (origin) return origin;
  } catch (e) {
    // headers() is not available outside a request; fall through
  }

  // No request: return empty string and let relative URLs work
  return '';
}

/**
 * Get the GraphQL endpoint URL
 */
export async function getGraphQLEndpoint(): Promise<string> {
  const baseUrl = await getBaseUrl();
  return `${baseUrl}/api/graphql`;
}

/**
 * Server-side GraphQL target. On the server this is the loopback origin with a signed per-end-user
 * identity (so server renders don't share the public egress IP bucket). In the browser, or when the
 * process port is unknown, it is the public endpoint exactly as before.
 */
export async function getServerGraphQLTarget(
  sourceHeaders?: { get(name: string): string | null } | null,
): Promise<{ endpoint: string; fetch?: typeof fetch }> {
  if (typeof window === 'undefined') {
    const { internalGraphqlEndpoint, createInternalGraphqlFetch, clientSourceFromHeaders } = await import('@/features/keystone/lib/internal-origin');
    const endpoint = internalGraphqlEndpoint();
    if (endpoint) {
      let headersList = sourceHeaders ?? null;
      if (!headersList) {
        try { headersList = await headers(); } catch { headersList = null; }
      }
      return { endpoint, fetch: createInternalGraphqlFetch(clientSourceFromHeaders(headersList), endpoint) };
    }
  }
  return { endpoint: await getGraphQLEndpoint() };
}
