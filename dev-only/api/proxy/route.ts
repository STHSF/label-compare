// Local dev only. `npm run build` removes src/app/api so the static export stays free of this route.

const HOP_BY_HOP = new Set(["host", "content-length", "connection", "transfer-encoding"]);

export async function POST(req: Request) {
  let payload: { url?: unknown; headers?: unknown; body?: unknown };
  try {
    payload = (await req.json()) as { url?: unknown; headers?: unknown; body?: unknown };
  } catch {
    return Response.json({ error: { message: "代理请求体不是 JSON" } }, { status: 400 });
  }

  if (typeof payload.url !== "string") {
    return Response.json({ error: { message: "缺少目标 URL" } }, { status: 400 });
  }

  let target: URL;
  try {
    target = new URL(payload.url);
  } catch {
    return Response.json({ error: { message: "目标 URL 不合法" } }, { status: 400 });
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    return Response.json({ error: { message: "只允许 http 或 https" } }, { status: 400 });
  }

  const headers = new Headers();
  if (payload.headers && typeof payload.headers === "object") {
    for (const [key, value] of Object.entries(payload.headers as Record<string, unknown>)) {
      if (typeof value !== "string") continue;
      if (HOP_BY_HOP.has(key.toLowerCase())) continue;
      headers.set(key, value);
    }
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: "POST",
      headers,
      body: JSON.stringify(payload.body ?? {}),
      signal: req.signal,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "网络错误";
    return Response.json({ error: { message: `代理无法连接 ${target.host}：${message}` } }, { status: 502 });
  }

  const outHeaders = new Headers();
  const contentType = upstream.headers.get("content-type");
  if (contentType) outHeaders.set("content-type", contentType);
  outHeaders.set("cache-control", "no-cache");
  return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
}
