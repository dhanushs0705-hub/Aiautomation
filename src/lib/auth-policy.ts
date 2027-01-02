/** Pure boundaries shared by server auth and client redirects. */
export const PUBLIC_API_PATHS = new Set([
  "/api/auth/username-login",
  "/api/auth/forgot-password",
  "/api/auth/verify-recovery",
  "/api/webhooks/whatsapp",
]);

export function safeNextPath(value: string | null | undefined, fallback = "/upload"): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  try {
    const decoded = decodeURIComponent(value);
    if (decoded.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(decoded)) return fallback;
    const url = new URL(value, "https://negociu.invalid");
    return url.origin === "https://negociu.invalid" && !url.pathname.startsWith("//") ? url.pathname + url.search + url.hash : fallback;
  } catch {
    return fallback;
  }
}

export function configuredAppOrigin(value: string | undefined, developmentOrigin?: string): string | null {
  try {
    const url = new URL(value || developmentOrigin || "");
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    if (url.protocol === "https:") return url.origin;
    if (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return url.origin;
  } catch { /* fail closed */ }
  return null;
}

export function isCrossSiteMutation(method: string, origin: string | null, fetchSite: string | null, trustedOrigin: string): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return false;
  if (fetchSite === "cross-site") return true;
  // Non-browser clients may omit Origin; they still require a valid authenticated session.
  return origin !== null && origin !== trustedOrigin;
}

type Identity = {
  provider?: string;
  identity_data?: Record<string, unknown>;
};
export function hasVerifiedGoogleIdentity(user: {
  email?: string;
  email_confirmed_at?: string;
  identities?: Identity[];
}): boolean {
  const email = user.email?.trim().toLowerCase();
  return Boolean(email && user.email_confirmed_at && user.identities?.some(identity =>
    identity.provider === "google" &&
    typeof identity.identity_data?.email === "string" &&
    identity.identity_data.email.toLowerCase() === email &&
    identity.identity_data.email_verified === true
  ));
}
