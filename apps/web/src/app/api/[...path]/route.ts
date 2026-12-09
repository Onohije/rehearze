import type { NextRequest } from "next/server";

// Same-origin proxy: the browser only ever talks to this web app (so the session cookie is first-party
// and there is no CORS). This handler forwards /api/* to the API service.
// API_URL is read at request time, so one built image works in every environment.
async function proxy(req: NextRequest): Promise<Response> {
  const apiUrl = process.env.API_URL ?? "http://localhost:3001";
  const incoming = new URL(req.url);
  const target = apiUrl.replace(/\/$/, "") + incoming.pathname + incoming.search;

  const headers = new Headers(req.headers);
  headers.delete("host");
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", incoming.protocol.replace(":", ""));

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers,
      body: hasBody ? req.body : undefined,
      redirect: "manual",
      // @ts-expect-error: required by Node's fetch when streaming a request body
      duplex: "half",
    });
  } catch {
    return Response.json({ error: "api_unreachable", message: "The service is not reachable right now. Try again shortly." }, { status: 502 });
  }

  const out = new Headers(upstream.headers);
  out.delete("content-encoding"); // fetch already decoded the body
  out.delete("content-length");
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

export { proxy as GET, proxy as POST, proxy as PUT, proxy as DELETE, proxy as PATCH };
