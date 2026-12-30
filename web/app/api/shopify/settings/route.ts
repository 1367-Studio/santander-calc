import { sessionFromRequest } from "@/lib/shopify-session";
import { parseSettings, readSettings, writeSettings } from "@/lib/shopify-admin";

/**
 * Storefront settings for the embedded admin page (app/shopify).
 * GET returns the store's settings, POST saves them. Both need the App Bridge
 * session token, which App Bridge attaches to same-origin fetch calls.
 */

const noStore = { "Cache-Control": "no-store" };

function unauthorized() {
  return Response.json(
    { error: "Invalid or missing session token" },
    { status: 401, headers: { ...noStore, "X-Shopify-Retry-Invalid-Session-Request": "1" } },
  );
}

const bearer = (request: Request) => (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");

export async function GET(request: Request) {
  const session = sessionFromRequest(request);
  if (!session) return unauthorized();
  try {
    const settings = await readSettings(session.shop, bearer(request));
    return Response.json({ settings }, { headers: noStore });
  } catch (e) {
    console.error("settings read failed", session.shop, e);
    return Response.json({ error: "Couldn't load the settings" }, { status: 502, headers: noStore });
  }
}

export async function POST(request: Request) {
  const session = sessionFromRequest(request);
  if (!session) return unauthorized();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400, headers: noStore });
  }
  const settings = parseSettings((body as { settings?: unknown })?.settings);
  if (!settings) return Response.json({ error: "Invalid settings" }, { status: 400, headers: noStore });

  try {
    const saved = await writeSettings(session.shop, bearer(request), settings);
    return Response.json({ settings: saved }, { headers: noStore });
  } catch (e) {
    console.error("settings write failed", session.shop, e);
    return Response.json({ error: "Couldn't save the settings" }, { status: 502, headers: noStore });
  }
}
