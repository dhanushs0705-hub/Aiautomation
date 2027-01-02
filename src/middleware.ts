import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { PUBLIC_API_PATHS, configuredAppOrigin, isCrossSiteMutation } from "@/lib/auth-policy";

const PUBLIC_PATHS = new Set(["/login", "/auth/callback", "/account-suspended"]);
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Skip static assets & Next internals
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    /\.(svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?)$/i.test(pathname)
  ) {
    return NextResponse.next();
  }

  // Only the precise webhook has its own signature verification.
  if (pathname === "/api/webhooks/whatsapp") return NextResponse.next();
  const trustedOrigin = configuredAppOrigin(
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NODE_ENV === "development" ? request.nextUrl.origin : undefined,
  );
  if (pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    if (!trustedOrigin) return NextResponse.json({ error: "Application origin is not configured." }, { status: 503 });
    if (isCrossSiteMutation(request.method, request.headers.get("origin"), request.headers.get("sec-fetch-site"), trustedOrigin)) {
      return NextResponse.json({ error: "Cross-site request rejected." }, { status: 403 });
    }
  }
  if (PUBLIC_API_PATHS.has(pathname)) return NextResponse.next();

  // If Supabase env vars aren't configured yet, let pages render helpful setup info
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Authentication is not configured." }, { status: 503 });
    return NextResponse.next();
  }

  let response = NextResponse.next({
    request: { headers: request.headers },
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: Array<{
            name: string;
            value: string;
            options?: CookieOptions;
          }>
        ) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          response = NextResponse.next({
            request: { headers: request.headers },
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isApiRoute = pathname.startsWith("/api/");
  const isPublicPage = PUBLIC_PATHS.has(pathname);

  // Unauthenticated access
  if (!user) {
    if (isApiRoute) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }
    if (!isPublicPage) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      if (pathname !== "/") {
        loginUrl.searchParams.set("next", pathname);
      }
      return NextResponse.redirect(loginUrl);
    }
    return response;
  }

  // Only query profiles in middleware for auth/gate/admin routes;
  // regular workspace pages & API routes enforce is_allowed/onboarding via cached requirePageAuth/requireApiAuth.
  const needsMiddlewareProfileCheck =
    pathname === "/login" ||
    pathname === "/onboarding" ||
    pathname === "/account-suspended" ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/api/admin");

  if (!needsMiddlewareProfileCheck) {
    return response;
  }

  // Fetch profile access gate fields (is_allowed, onboarding_completed, role)
  const { data: profile } = await supabase
    .from("profiles")
    .select("is_allowed, onboarding_completed, username, role")
    .eq("id", user.id)
    .maybeSingle();

  // Blocked / Suspended Access Gate
  if (profile && profile.is_allowed === false) {
    if (isApiRoute) {
      return NextResponse.json(
        {
          error: "Account suspended by workspace owner.",
          code: "ACCOUNT_SUSPENDED",
        },
        { status: 403 }
      );
    }
    if (pathname !== "/account-suspended") {
      const suspendedUrl = request.nextUrl.clone();
      suspendedUrl.pathname = "/account-suspended";
      return NextResponse.redirect(suspendedUrl);
    }
    return response;
  }

  // Authenticated user trying to visit /account-suspended while allowed
  if (pathname === "/account-suspended" && (!profile || profile.is_allowed)) {
    const target = request.nextUrl.clone();
    target.pathname = "/upload";
    return NextResponse.redirect(target);
  }

  // Mandatory Stage-2 Onboarding Gate (username + password setup)
  const needsOnboarding =
    !profile || !profile.onboarding_completed || !profile.username;

  if (needsOnboarding) {
    const allowedDuringOnboarding =
      pathname === "/onboarding" ||
      pathname === "/auth/callback" ||
      pathname.startsWith("/api/auth/onboarding") ||
      pathname.startsWith("/api/auth/check-username");

    if (!allowedDuringOnboarding) {
      if (isApiRoute) {
        return NextResponse.json(
          {
            error: "Please complete username and password onboarding first.",
            code: "ONBOARDING_REQUIRED",
          },
          { status: 403 }
        );
      }
      const onboardUrl = request.nextUrl.clone();
      onboardUrl.pathname = "/onboarding";
      return NextResponse.redirect(onboardUrl);
    }
    return response;
  }

  // Already onboarded visiting /login or /onboarding
  if (pathname === "/login" || pathname === "/onboarding") {
    const dest = request.nextUrl.clone();
    dest.pathname = "/upload";
    return NextResponse.redirect(dest);
  }

  // Strict RBAC on /admin and /api/admin/*
  if (
    (pathname.startsWith("/admin") || pathname.startsWith("/api/admin")) &&
    profile.role !== "owner"
  ) {
    if (isApiRoute) {
      return NextResponse.json(
        { error: "Owner privileges required." },
        { status: 403 }
      );
    }
    const dest = request.nextUrl.clone();
    dest.pathname = "/vault";
    return NextResponse.redirect(dest);
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
