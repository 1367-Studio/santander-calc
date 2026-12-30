import "server-only";
import { SHOPIFY_API_KEY } from "@/lib/shopify-session";

/**
 * Minimal Admin API access for the embedded app page.
 *
 * The app stores nothing on our side: each request trades the App Bridge
 * session token for a short-lived online access token (token exchange), uses
 * it once, and drops it. Merchant settings live on the store itself, in an
 * app-data metafield on the app installation, which the theme app extension
 * reads in Liquid as `app.metafields.simulo.settings`. App-data metafields
 * need no access scope.
 * https://shopify.dev/docs/apps/build/authentication-authorization/access-tokens/token-exchange
 * https://shopify.dev/docs/apps/build/metafields/use-app-data-metafields
 */

const API_VERSION = "2026-10";
export const SETTINGS_NAMESPACE = "simulo";
export const SETTINGS_KEY = "settings";

export type Language = "auto" | "fr" | "nl" | "en" | "de";

export interface StorefrontSettings {
  /** Master switch: when false, no block or drawer button renders on the storefront. */
  enabled: boolean;
  /** Default language for blocks whose own language is "Same as the store". */
  language: Language;
  /** Default accent colour (#RRGGBB) for blocks that keep the default colour. */
  primary: string;
  /** Default button label for blocks whose label is empty ("" = translated default). */
  label: string;
}

export const DEFAULT_SETTINGS: StorefrontSettings = { enabled: true, language: "auto", primary: "#EC0000", label: "" };

const LANGUAGES: Language[] = ["auto", "fr", "nl", "en", "de"];
const HEX = /^#[0-9a-f]{6}$/i;

/** Validates untrusted input into settings; returns null when anything is off. */
export function parseSettings(input: unknown): StorefrontSettings | null {
  if (!input || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  if (typeof o.enabled !== "boolean") return null;
  if (typeof o.language !== "string" || !LANGUAGES.includes(o.language as Language)) return null;
  if (typeof o.primary !== "string" || !HEX.test(o.primary)) return null;
  if (typeof o.label !== "string") return null;
  const label = o.label.trim();
  if (label.length > 40) return null;
  return { enabled: o.enabled, language: o.language as Language, primary: o.primary.toUpperCase(), label };
}

/** Fills gaps in stored settings with defaults (older or partial values). */
function withDefaults(stored: unknown): StorefrontSettings {
  const o = stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {};
  return (
    parseSettings({ ...DEFAULT_SETTINGS, ...o }) ?? { ...DEFAULT_SETTINGS }
  );
}

/** Exchanges an App Bridge session token for an online access token. */
async function exchangeToken(shop: string, sessionToken: string): Promise<string> {
  const secret = process.env.SHOPIFY_API_SECRET;
  if (!secret) throw new Error("SHOPIFY_API_SECRET is not set");
  const res = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: SHOPIFY_API_KEY,
      client_secret: secret,
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      subject_token: sessionToken,
      subject_token_type: "urn:ietf:params:oauth:token-type:id_token",
      requested_token_type: "urn:shopify:params:oauth:token-type:online-access-token",
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`token exchange failed (${res.status})`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("token exchange returned no access token");
  return data.access_token;
}

async function adminGraphQL<T>(shop: string, token: string, query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch(`https://${shop}/admin/api/${API_VERSION}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Admin API error (${res.status})`);
  const body = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join("; "));
  return body.data as T;
}

const READ = `query {
  currentAppInstallation {
    id
    metafield(namespace: "${SETTINGS_NAMESPACE}", key: "${SETTINGS_KEY}") { jsonValue }
  }
}`;

const WRITE = `mutation Save($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) {
    metafields { id }
    userErrors { field message }
  }
}`;

type ReadResult = { currentAppInstallation: { id: string; metafield: { jsonValue: unknown } | null } };

export async function readSettings(shop: string, sessionToken: string): Promise<StorefrontSettings> {
  const token = await exchangeToken(shop, sessionToken);
  const data = await adminGraphQL<ReadResult>(shop, token, READ);
  return withDefaults(data.currentAppInstallation.metafield?.jsonValue);
}

export async function writeSettings(shop: string, sessionToken: string, settings: StorefrontSettings): Promise<StorefrontSettings> {
  const token = await exchangeToken(shop, sessionToken);
  const { currentAppInstallation } = await adminGraphQL<ReadResult>(shop, token, READ);
  const data = await adminGraphQL<{ metafieldsSet: { userErrors: { message: string }[] } }>(shop, token, WRITE, {
    metafields: [
      {
        ownerId: currentAppInstallation.id,
        namespace: SETTINGS_NAMESPACE,
        key: SETTINGS_KEY,
        type: "json",
        value: JSON.stringify(settings),
      },
    ],
  });
  const errors = data.metafieldsSet.userErrors;
  if (errors.length) throw new Error(errors.map((e) => e.message).join("; "));
  return settings;
}
