import type { NextRequest } from "next/server";
import { SHOPIFY_API_KEY } from "@/lib/shopify-session";

/**
 * App home of the Shopify app — the page merchants see in their admin after
 * installing it (shopify.app.toml → application_url).
 *
 * It is plain HTML on purpose: App Bridge must be the first script in <head>,
 * and Polaris web components need no build step. Shopify installs the app
 * itself (managed installation, no scopes), so there is no OAuth callback:
 * App Bridge hands this page a session token, which /api/shopify/session
 * verifies before any store-specific link is shown.
 */

const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i;

export function GET(request: NextRequest) {
  const shopParam = request.nextUrl.searchParams.get("shop") ?? "";
  const shop = SHOP_RE.test(shopParam) ? shopParam.toLowerCase() : "";

  // Only the merchant's admin may frame this page.
  const frameAncestors = shop ? `https://${shop} https://admin.shopify.com` : "https://admin.shopify.com";

  return new Response(page(), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `frame-ancestors ${frameAncestors};`,
      "Cache-Control": "no-store",
    },
  });
}

const blockLink = `shopify://admin/themes/current/editor?template=product&addAppBlockId=${SHOPIFY_API_KEY}/calculator&target=mainSection`;
const cartLink = `shopify://admin/themes/current/editor?template=cart&addAppBlockId=${SHOPIFY_API_KEY}/calculator&target=mainSection`;
const embedLink = `shopify://admin/themes/current/editor?context=apps&activateAppId=${SHOPIFY_API_KEY}/cart-drawer`;

function page() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="shopify-api-key" content="${SHOPIFY_API_KEY}">
  <script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>
  <script src="https://cdn.shopify.com/shopifycloud/polaris.js"></script>
  <script src="/v2/santander-calc.js" defer></script>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Simulo – Credit Simulator</title>
</head>
<body>
  <s-page heading="Simulo – Credit Simulator">
    <s-banner id="status" tone="info">Connecting to your store…</s-banner>

    <s-section heading="Storefront settings">
      <s-paragraph>
        These settings apply to every Simulo block and to the cart drawer button. A block can still override the language, colour or label in the theme editor.
      </s-paragraph>
      <s-stack gap="base">
        <s-switch id="set-enabled" label="Show the simulator on my storefront" details="When off, no Simulo button or schedule appears to shoppers." disabled></s-switch>
        <s-select id="set-language" label="Default language" details="Used by blocks set to “Same as the store”." disabled>
          <s-option value="auto">Same as the store</s-option>
          <s-option value="fr">French</s-option>
          <s-option value="nl">Dutch</s-option>
          <s-option value="en">English</s-option>
          <s-option value="de">German</s-option>
        </s-select>
        <s-color-field id="set-primary" label="Accent colour" value="#EC0000" disabled></s-color-field>
        <s-text-field id="set-label" label="Button label" placeholder="Default: “Voir l’échéancier”, “Schema bekijken”…" maxlength="40" disabled></s-text-field>
        <s-stack direction="inline" gap="base">
          <s-button id="save" variant="primary" disabled>Save</s-button>
        </s-stack>
      </s-stack>
    </s-section>

    <s-section heading="Preview">
      <s-paragraph>
        Try the simulator with your settings and current rates. This is what shoppers see when they open the schedule.
      </s-paragraph>
      <s-number-field id="preview-amount" label="Amount to simulate (€)" value="699.95" min="0" step="0.01"></s-number-field>
      <s-box padding-block-start="base">
        <santander-calc id="preview" mode="inline" amount="699.95" lang="en" primary="#EC0000"></santander-calc>
      </s-box>
    </s-section>

    <s-section heading="Show the repayment schedule on your product pages">
      <s-paragraph>
        Add the simulator to your theme so shoppers can see an informational repayment schedule for paying for an item with revolving credit:
        the full schedule, the TAEG, the legal notice and the mandatory warning. The amount follows the selected variant and quantity.
      </s-paragraph>
      <s-stack direction="inline" gap="base">
        <s-button variant="primary" href="${blockLink}" target="_top">Add to product page</s-button>
        <s-button href="${cartLink}" target="_top">Add to cart page</s-button>
      </s-stack>
    </s-section>

    <s-section heading="Optional: button in the cart drawer">
      <s-paragraph>
        Turn on the <s-text type="strong">Cart drawer button</s-text> app embed to place a calculator button above the drawer’s checkout button.
        It works with Dawn and most Online Store 2.0 themes.
      </s-paragraph>
      <s-button href="${embedLink}" target="_top">Turn on the app embed</s-button>
    </s-section>

    <s-section heading="Rates">
      <s-paragraph id="rates">Loading the rates in force…</s-paragraph>
      <s-paragraph>
        Rates are maintained centrally. Changes reach your store within a minute, with nothing to update on your side.
      </s-paragraph>
    </s-section>

    <s-section heading="Settings and help">
      <s-paragraph>
        Each block can also be set to show the schedule in a pop-up or directly in the page, in its settings in the theme editor.
        The simulator appears only when your store shows prices in euros (EUR). The app reads no customer or order data. Questions: <s-link href="mailto:contact@1367studio.com">contact@1367studio.com</s-link>.
      </s-paragraph>
    </s-section>
  </s-page>

  <script>
    (async () => {
      const status = document.getElementById("status");
      try {
        // App Bridge adds the session token to same-origin fetch calls.
        const res = await fetch("/api/shopify/session");
        if (!res.ok) throw new Error(String(res.status));
        const { shop } = await res.json();
        status.setAttribute("tone", "success");
        status.textContent = "The app is installed on " + shop + ". Add the block below to start showing the calculator.";
      } catch (e) {
        status.setAttribute("tone", "critical");
        status.textContent = "We couldn’t verify your session. Reload the page from your Shopify admin.";
      }

      // ── Storefront settings (saved as an app-data metafield on the store) ──
      const $ = (id) => document.getElementById(id);
      const fields = ["set-enabled", "set-language", "set-primary", "set-label", "save"].map($);
      const preview = $("preview");
      const read = () => ({
        enabled: !!$("set-enabled").checked,
        language: $("set-language").value || "auto",
        primary: (($("set-primary").value || "#EC0000") + "").toUpperCase(),
        label: (($("set-label").value || "") + "").trim(),
      });
      const show = (s) => {
        $("set-enabled").checked = s.enabled;
        $("set-language").value = s.language;
        $("set-primary").value = s.primary;
        $("set-label").value = s.label;
      };
      const syncPreview = () => {
        const s = read();
        preview.setAttribute("lang", s.language === "auto" ? "en" : s.language);
        preview.setAttribute("primary", s.primary);
        if (s.label) preview.setAttribute("label", s.label); else preview.removeAttribute("label");
        preview.style.opacity = s.enabled ? "1" : "0.4";
      };
      ["set-enabled", "set-language", "set-primary", "set-label"].forEach((id) => {
        $(id).addEventListener("change", syncPreview);
        $(id).addEventListener("input", syncPreview);
      });
      $("preview-amount").addEventListener("input", (e) => {
        const v = parseFloat(String(e.currentTarget.value).replace(",", "."));
        if (v >= 0) preview.setAttribute("amount", String(v));
      });

      try {
        const res = await fetch("/api/shopify/settings");
        if (!res.ok) throw new Error(String(res.status));
        show((await res.json()).settings);
        syncPreview();
        fields.forEach((f) => f.removeAttribute("disabled"));
      } catch (e) {
        $("save").setAttribute("disabled", "");
        shopify.toast.show("Couldn’t load your settings. Reload the page to try again.", { isError: true });
      }

      $("save").addEventListener("click", async () => {
        const btn = $("save");
        btn.setAttribute("loading", "");
        try {
          const res = await fetch("/api/shopify/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ settings: read() }),
          });
          if (!res.ok) throw new Error(String(res.status));
          show((await res.json()).settings);
          shopify.toast.show("Settings saved. Your storefront uses them now.");
        } catch (e) {
          shopify.toast.show("Couldn’t save your settings. Check the colour and label, then try again.", { isError: true });
        } finally {
          btn.removeAttribute("loading");
        }
      });

      try {
        const card = await (await fetch("/api/rate-card")).json();
        const pct = (f) => (f * 100).toLocaleString("fr-BE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " %";
        const eur = (n) => n.toLocaleString("fr-BE") + " €";
        const date = card.validFrom.split("-").reverse().join("/");
        const tiers = card.tiers.map((t) => eur(t.limitMin) + " – " + eur(t.limitMax) + ": TAEG " + pct(t.aprRepresentative)).join(" · ");
        document.getElementById("rates").textContent = "Valid from " + date + " — " + tiers;
      } catch (e) {
        document.getElementById("rates").textContent = "The rates are shown in the calculator on your storefront.";
      }
    })();
  </script>
</body>
</html>`;
}
