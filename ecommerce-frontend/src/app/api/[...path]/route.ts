import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Same-origin API proxy: the browser talks to /api/* on this origin and
// sends the httpOnly auth cookie automatically. This handler (server-side
// only) reads the cookie and forwards the request to the Express backend
// with the Authorization header the backend expects. The JWT therefore
// never enters browser JavaScript.
const BACKEND_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "");

async function proxyRequest(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const url = new URL(req.url);
  const target = `${BACKEND_URL}/${path.join("/")}${url.search}`;

  const cookieStore = await cookies();
  const token = cookieStore.get("token")?.value;

  const headers = new Headers();
  const contentType = req.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  if (token) headers.set("authorization", `Bearer ${token}`);

  const init: RequestInit = { method: req.method, headers, redirect: "manual" };
  if (req.method !== "GET" && req.method !== "HEAD") {
    init.body = await req.arrayBuffer();
  }

  const backendRes = await fetch(target, init);

  // On login/signup, move the token out of the JSON body into the
  // httpOnly cookie so browser JS never sees it.
  const isAuthEndpoint =
    path.length === 2 && path[0] === "auth" && (path[1] === "login" || path[1] === "signup");
  if (isAuthEndpoint && backendRes.ok) {
    const data = await backendRes.json().catch(() => null);
    if (data && typeof data === "object" && "token" in data) {
      const { token: jwt, ...rest } = data as { token: string } & Record<string, unknown>;
      const response = NextResponse.json(rest, { status: backendRes.status });
      if (jwt) {
        // Set the cookie explicitly on the returned response (rather than
        // via cookies()) so it cannot be lost when returning a custom
        // NextResponse. Secure follows the actual request protocol, not
        // NODE_ENV, so HTTP origins don't get a rejected Secure cookie.
        const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
        response.cookies.set("token", jwt, {
          httpOnly: true,
          secure: proto === "https",
          sameSite: "lax",
          path: "/",
          maxAge: 60 * 60 * 24 * 7,
        });
      }
      return response;
    }
    return NextResponse.json(data ?? {}, { status: backendRes.status });
  }

  const body = await backendRes.arrayBuffer();
  return new NextResponse(body, {
    status: backendRes.status,
    headers: {
      "content-type": backendRes.headers.get("content-type") ?? "application/json",
    },
  });
}

export const GET = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
