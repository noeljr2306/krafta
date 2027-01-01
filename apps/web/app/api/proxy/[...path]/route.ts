import { NextRequest, NextResponse } from "next/server";

import { ACCESS_COOKIE } from "@/lib/api/auth-cookies";
import { signedClientIpHeaders } from "@/lib/api/client-ip";
import { hasSameOrigin } from "@/lib/api/auth-route";

type RouteContext = { params: Promise<{ path: string[] }> };

const METHODS_WITHOUT_BODY = new Set(["GET", "HEAD"]);
const RESPONSE_HEADERS = [
  "content-type",
  "cache-control",
  "retry-after",
  "x-request-id",
];

async function forward(request: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  if (
    path[0] !== "v1" ||
    path.some(
      (segment) =>
        segment === "." || segment === ".." || segment.includes("\\"),
    )
  ) {
    return NextResponse.json({ error: "Invalid API path" }, { status: 404 });
  }

  if (!METHODS_WITHOUT_BODY.has(request.method)) {
    if (!hasSameOrigin(request)) {
      return NextResponse.json(
        { error: "Cross-origin request refused" },
        { status: 403 },
      );
    }
  }

  const baseUrl = process.env.API_URL;
  if (!baseUrl)
    throw new Error("API_URL must be configured for API proxy requests");

  const target = new URL(
    path.map(encodeURIComponent).join("/"),
    `${baseUrl.replace(/\/+$/, "")}/`,
  );
  target.search = request.nextUrl.search;

  const headers = new Headers();
  for (const name of ["accept", "content-type"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  if (token) headers.set("authorization", `Bearer ${token}`);
  const signedIp = signedClientIpHeaders(request.headers);
  signedIp.forEach((value, name) => headers.set(name, value));

  const response = await fetch(target, {
    method: request.method,
    headers,
    body: METHODS_WITHOUT_BODY.has(request.method)
      ? undefined
      : await request.arrayBuffer(),
    cache: "no-store",
    redirect: "manual",
  });

  const responseHeaders = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = response.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }

  return new NextResponse(
    response.status === 204 || response.status === 304 ? null : response.body,
    { status: response.status, headers: responseHeaders },
  );
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
