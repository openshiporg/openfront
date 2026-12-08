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
 * Uses NEXT_PUBLIC_BACKEND_URL if set, otherwise falls back to current origin
 */
export async function getGraphQLEndpoint(): Promise<string> {
  // Use environment variable if set
  if (process.env.NEXT_PUBLIC_BACKEND_URL) {
    return `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/graphql`;
  }

  // Fallback to current origin
  const baseUrl = await getBaseUrl();
  return `${baseUrl}/api/graphql`;
}
