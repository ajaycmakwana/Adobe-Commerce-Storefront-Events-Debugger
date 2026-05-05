# Commerce Storefront Debugger

Real-time validation of Adobe Commerce Storefront Events (MSE SDK) directly inside Chrome DevTools. The debugger answers: *Will Product Recommendations / Live Search / Data Connection work correctly for this storefront?*

Works with any storefront that loads the MSE SDK — **Luma**, **PWA Studio (Venia)**, **AEM with Commerce Integration Framework (CIF)**, or any **custom headless** implementation. The extension intercepts `window.magentoStorefrontEvents` regardless of the underlying frontend technology.

---

## Table of Contents

1. [Installation](#installation)
2. [Using the Tool](#using-the-tool)
3. [Understanding Validation](#understanding-validation)
4. [Schema Reference](#schema-reference)
5. [Updating the Schema](#updating-the-schema)
6. [Running Tests](#running-tests)
7. [Known Bugs in module-data-services](#known-bugs-in-module-data-services)
8. [Architecture](#architecture)

---

## Installation

### Load as Unpacked Extension

1. Open Chrome and navigate to `chrome://extensions`
2. Toggle **Developer mode** on (top-right switch)
3. Click **Load unpacked**
4. Select the `commerce-storefront-debugger/` directory (the folder containing `manifest.json`)

### Reloading After Code Changes

After editing any `.js`, `.css`, or `.json` file:

1. Go to `chrome://extensions`
2. Find **Commerce Storefront Debugger** and click the reload icon (↺)
3. Close and reopen DevTools on your storefront page

### Opening the Panel

1. Navigate to an Adobe Commerce storefront
2. Open Chrome DevTools (`F12` or `Cmd+Option+I`)
3. Click the **Commerce** tab in the DevTools panel bar

If the Commerce tab is not visible, click `»` at the right end of the tab bar to find it.

### Requirements

- Chrome 88+ (Manifest V3 support)
- No build step required — the extension runs plain JavaScript
- The MSE SDK (`@adobe/magento-storefront-events-sdk`) must be loaded on the page:

| Storefront | How the SDK is loaded |
|---|---|
| **Luma** | Via `magento/module-data-services` PHP module |
| **PWA Studio (Venia)** | Installed as an npm dependency |
| **AEM + Commerce (CIF)** | Via Commerce Integration Framework components |
| **Headless / Custom** | Imported and initialised directly in the frontend code |

### Packaging for Distribution

```bash
cd commerce-storefront-debugger
bash package.sh
```

Produces `commerce-storefront-debugger.zip` — share and load via **Load unpacked** after unzipping.

---

## Using the Tool

### Panel Layout

```
┌─────────────────────────────────────────────────────────────────┐
│  Commerce Storefront Debugger        [SDK v1.x.x]   [Theme ☀]  │
├──────────────────┬──────────────────────────────────────────────┤
│                  │  DETAIL PANE                                  │
│  FEATURE HEALTH  │  Add to Cart                add-to-cart      │
│  ─────────────   │  ✗ FAIL                                      │
│  Product Recs ●  │  Time: 17:24:14  Features: product-recs ...  │
│  Live Search  ●  │  http://mage2.test/radiant-tee.html          │
│  Data Connect ●  │                                              │
│                  │  Context Validation                          │
│                  │  ┌──────────────────────────────────────┐    │
│  EVENT LIST      │  │ storefrontInstanceContext   ✓ Pass   │    │
│  ─────────────   │  │   storeCode   main_website_store     │    │
│  page-view    ✓  │  │   websiteId   1                      │    │
│  add-to-cart  ✗  │  └──────────────────────────────────────┘    │
│  sign-in      ✗  │  ┌──────────────────────────────────────┐    │
│                  │  │ productContext              ✗ Fail    │    │
│                  │  │   sku    WS12-S-Purple                │    │
│                  │  │   pricing.currencyCode  —   ✗         │    │
│                  │  │     is required but missing           │    │
│                  │  └──────────────────────────────────────┘    │
│                  │                                              │
│                  │  ⚠ Dashboard Impact                          │
│                  │  ▶ Raw Event Data                            │
└──────────────────┴──────────────────────────────────────────────┘
```

### Feature Health Panel

Shows the health of each Adobe Commerce feature based on events fired so far in the session.

| Status | Meaning |
|---|---|
| **Healthy** (green) | All required events fired and passed validation |
| **Partial** (orange) | Some required events fired, others not yet seen |
| **Broken** (red) | At least one required event fired but failed validation |
| **Not Detected** (grey) | No required events fired yet |

### Event List

- Events appear as they fire, newest at the bottom
- Each row shows the event name and a status badge (`✓` / `✗` / `?`)
- Use the **All · Pass · Fail · Unknown** filter buttons to narrow the list
- Click any event to open its detail in the right pane
- If the same event fires multiple times, use the **◀ ▶** occurrence selector

### Detail Pane

**Header** — event label, event name string, status badge

**Meta row** — time of capture, features that depend on this event, transport (`snowplow`, `aep`), page URL

**Context Validation** — one card per context object. Each card shows:
- Context name + Pass/Fail status
- Field table: every field in the context with its live value
  - `—` means the value is null or absent
  - Red row + `✗` = validation failure
  - Sub-line below a red row = the exact error message

**Dashboard Impact** — when an event fails, lists which Adobe dashboard columns will have missing data

**Raw Event Data** — collapsible JSON of the full event payload

### Schema Preview

When an event is defined in the schema but has not fired yet, the detail pane shows the list of required contexts and fields so you know what to expect.

---

## Understanding Validation

### Event Statuses

| Badge | Meaning |
|---|---|
| `✓ Pass` | All required contexts present, all required fields valid |
| `✗ Fail` | One or more required fields missing, wrong type, or invalid value |
| `? Unknown` | Event name not in `schema.json` — no rules defined |
| `NOT FIRED` | Event is in the schema but not captured this session |

### Validation Rules (applied in order)

For each field defined in the schema:

1. **Required** — if `required: true` and value is `null`, `undefined`, or `""` → `is required but missing`
2. **Type** — if `type: string` and value is not a string → `must be a string (got number)` (and vice versa)
3. **Enum** — if value is not in the allowed list → `must be one of: X, Y, Z`
4. **Array length** — if `type: array` with `minLength: 1` and array is empty → `must not be empty`
5. **Nested** — for `type: object` with sub-`fields`, recurse; for `type: array` with `items`, validate each element

### Common Error Messages

| Message | What it means | Typical cause |
|---|---|---|
| `is required but missing` | `required: true` field is null or absent | PHP never sets the field, or casts null |
| `must be a number (got string)` | Schema expects `number`, string was sent | Missing `(float)` or `(int)` cast in PHP |
| `must be a string (got number)` | Schema expects `string`, number was sent | ID returned as integer instead of string |
| `must be one of: X, Y, Z` | Enum field has unexpected value | Wrong environment string, typo |
| `must not be empty` | Required array has 0 elements | Empty array passed where 1+ items expected |
| `Context is missing` | Entire context object absent | PHP template never called `setContext()` |
| `Context missing — also checked X as fallback` | Both primary and fallback absent | Neither context set before event fired |

### Why a Field Shows `—` Without `✗`

`—` means the value is null or absent. Without `✗`, the field is optional (`required: false`) — its absence is allowed and not a failure.

### Fallback Contexts

Some events accept a fallback context when the primary is not set. For example, `add-to-cart` can fall back from `changedProductsContext` to `shoppingCartContext`. When used, the card header shows `(via shoppingCartContext)`.

---

## Schema Reference

`schema.json` is the single source of truth for all validation rules, read by the extension panel and the unit tests.

### Top-Level Structure

```json
{
  "version": "1.6.2",
  "generatedAt": "2025-01-01T00:00:00.000Z",
  "sidebar_groups": { ... },
  "events": { ... },
  "contexts": { ... },
  "features": { ... }
}
```

### `events`

```json
"add-to-cart": {
  "label": "Add to Cart",
  "description": "Fired when a product is added to the shopping cart.",
  "contexts": {
    "productContext":      { "required": true },
    "shoppingCartContext": { "required": true, "fallback": "changedProductsContext" },
    "shopperContext":      { "required": false }
  },
  "features": ["product-recs", "data-connection"],
  "transport": ["snowplow", "aep"]
}
```

### `contexts`

```json
"productContext": {
  "label": "Product",
  "fields": {
    "sku":         { "type": "string", "required": true },
    "productId":   { "type": "number", "required": false },
    "topLevelSku": { "type": "string", "required": true },
    "pricing": {
      "type": "object",
      "required": false,
      "fields": {
        "regularPrice": { "type": "number", "required": false },
        "currencyCode": { "type": "string", "required": true }
      }
    },
    "categories": { "type": "array", "required": false, "minLength": 0 }
  }
}
```

### Field Definition Properties

| Property | Type | Meaning |
|---|---|---|
| `type` | string | `string`, `number`, `boolean`, `array`, `object` |
| `required` | boolean | Must be present and non-null |
| `enum` | string[] | Allowed values (checked only if field is present) |
| `description` | string | Shown in schema preview |
| `fields` | object | Sub-fields (for `type: object`) |
| `items` | object | Per-item field schema (for `type: array`) |
| `minLength` | number | Minimum array length (for `type: array`) |

### `features`

```json
"product-recs": {
  "label": "Product Recommendations",
  "events": ["page-view", "product-page-view", "add-to-cart", "place-order"],
  "dashboards": {
    "revenue": {
      "label": "Recommendations Revenue",
      "requiredEvents": ["place-order"]
    }
  }
}
```

`events` drives Feature Health calculation. `dashboards.requiredEvents` drives the Dashboard Impact section.

### Adding a New Event

1. Add an entry to `events` with `label`, `contexts`, `features`, `transport`
2. If it uses a new context, add it to `contexts` with its `fields`
3. If it affects a feature, add it to `features[key].events` and optionally to a dashboard's `requiredEvents`
4. Add it to the appropriate `sidebar_groups` entry

---

## Updating the Schema

`scripts/generate-schema.js` keeps `schema.json` in sync with the MSE SDK source.

### Two Sources, Complementary Roles

| Source | What it provides |
|---|---|
| **TypeScript types** (`packages/storefront-events-sdk/src/types/schemas/`) | Complete field list — every field the SDK can carry |
| **Snowplow JSON schemas** (`examples/events/snowplow-debugger/`) | Authoritative `required` flags — what the pipeline actually needs |

### What Is Automated

- `version` and `generatedAt`
- Context field list — adds new fields, removes deleted ones, syncs types
- `required` flags — Snowplow schema `required[]` overrides defaults

### What Is Never Overwritten

- `sidebar_groups`, `features`, event labels/descriptions, transport
- Existing field `description` values and nested sub-schemas

New fields are added with `required: false` — a reviewer decides if they should be required.

### Running Locally

The SDK repo must be cloned as a sibling directory:

```bash
# Clone the SDK repo (once)
git clone https://github.com/adobe/commerce-events.git ../commerce-events
```

Expected layout after cloning:

```
StorefrontEvents/
  commerce-storefront-debugger/
  commerce-events/
```

```bash
# Preview without writing
node scripts/generate-schema.js --dry-run

# Apply
node scripts/generate-schema.js
```

### GitHub Action

`.github/workflows/update-schema.yml` runs automatically:

- **Weekly** (Mondays 08:00 UTC) — checks for SDK updates
- **Manual dispatch** — trigger on demand with an optional version override

When the schema changes, it opens a pull request with the diff and a review checklist:
- New fields with `required: false` — should any be `required: true`?
- Removed fields — confirm intentionally removed from the SDK
- Updated `required` flags — verify match with pipeline expectations

### Snowplow Context Coverage

| Context key | Snowplow file |
|---|---|
| `storefrontInstanceContext` | `storefront-instance.json` |
| `productContext` | `product.json` |
| `shopperContext` | `shopper.json` |
| `orderContext` | `order.json` |
| `magentoExtensionContext` | `magento-extension.json` |

Contexts not listed use TypeScript-derived `required` flags only.

---

## Running Tests

The `validator.js` logic has a 56-test unit suite — no framework, no `npm install` needed.

```bash
node tests/validator.test.js
```

### What Is Tested

| Suite | Coverage |
|---|---|
| `validateFields` | Required/optional, type checks, enum, arrays, nested objects |
| `validateContext` | Missing context, valid context, field-level failures |
| `validateEvent` | Unknown events, passing events, missing required contexts, fallback resolution |
| `computeDashboardImpact` | Impact listed on failure only |
| `computeFeatureHealth` | Healthy / partial / broken / not-detected transitions |

### Adding Tests

```js
test('my new case', function () {
  var result = Validator.validateFields(
    { sku: 123 },
    { sku: { type: 'string', required: true } }
  );
  assert.deepEqual(result, ['sku must be a string (got number)']);
});
```

---

## Known Bugs in module-data-services

These bugs were found on a vanilla Luma 2.4.x install using this debugger. All are in `vendor/magento/module-data-services`. Fixes should go in `app/code/` as Magento preferences or plugins.

### 1. `pricing.currencyCode` — field never set

**File:** `Model/ProductContext.php:107` | **Events:** all product events

The `pricing` array is built with `regularPrice`, `minimalPrice`, `specialPrice` but `currencyCode` is never included.

```php
// Fix — add currencyCode
'pricing' => $hasNoPrice ? null : [
    'regularPrice' => $this->priceAsFloat($product->getPrice()),
    'minimalPrice' => $this->priceAsFloat($product->getMinimalPrice()),
    'specialPrice'  => $this->priceAsFloat($product->getSpecialPrice()),
    'currencyCode'  => $this->storeManager->getStore()->getCurrentCurrencyCode(),
],
```

### 2. `shoppingCartContext.discountAmount` — string instead of number

**File:** `Model/CartContext.php:62` | **Events:** cart-view, initiate-checkout, place-order

`getDiscountAmount()` returns the raw DB string `"0.0000"`. The schema expects a number. `SuccessContextProvider` correctly casts the same field for order context but `CartContext` does not.

```php
// Fix
'discountAmount' => (float) $totals->getDiscountAmount(),
```

### 3. `shoppingCartContext.items[i].formattedPrice` — null for configurable products

**File:** `Model/CartContext.php:82` | **Events:** add-to-cart, cart-view

`getBasePrice()` returns null for configurable product quote items. The price lives on the child product.

```php
// Fix
'formattedPrice' => (float) ($item->getBasePrice() ?? $item->getPrice()),
```

### 4. `shoppingCartContext.items[i].product.productId` — string instead of number

**File:** `Model/CartContext.php:119` | **Events:** add-to-cart, cart-view

`getId()` returns a string in Magento. The Snowplow schema expects a number.

```php
// Fix
'productId' => (int) $product->getId(),
```

### 5. `orderContext` — four required fields never set

**File:** `ViewModel/Checkout/SuccessContextProvider.php:108` | **Event:** place-order

`getOrderContext()` never sets `otherTax`, `salesTax`, `subtotalExcludingTax`, `subtotalIncludingTax`.

```php
// Fix — add to getOrderContext()
'subtotalExcludingTax' => round((float) $order->getSubtotal(), 2),
'subtotalIncludingTax' => round((float) $order->getSubtotalInclTax(), 2),
'salesTax'             => round((float) $order->getTaxAmount(), 2),
'otherTax'             => 0.0,
```

### 6. `shopperContext.firstName` / `shopperContext.lastName` — never set

**Files:** `Block/Context.php`, `view/frontend/templates/ds.phtml` | **Events:** sign-in and all logged-in events

`Context.php` has no methods for `getCustomerFirstName()` / `getCustomerLastName()`. `ds.phtml` only sets `emailAddress`.

```php
// Fix — add to Context.php
public function getCustomerFirstName(): ?string
{
    return $this->customerSession->isLoggedIn()
        ? $this->customerSession->getCustomer()->getFirstname()
        : null;
}

public function getCustomerLastName(): ?string
{
    return $this->customerSession->isLoggedIn()
        ? $this->customerSession->getCustomer()->getLastname()
        : null;
}
```

```js
// Fix — update ds.phtml
accountContext.emailAddress = "{$block->getCustomerEmail()}";
accountContext.firstName    = "{$block->getCustomerFirstName()}";
accountContext.lastName     = "{$block->getCustomerLastName()}";
```

---

## Architecture

### Extension Files

```
commerce-storefront-debugger/
├── manifest.json          # Manifest V3 — permissions, entry points
├── injected.js            # Runs in page MAIN world — intercepts MSE SDK
├── content.js             # Runs in isolated world — bridges page → background
├── background.js          # Service worker — stores events, serves DevTools
├── devtools.html / .js    # Registers the Commerce DevTools panel
├── panel.html / .js / .css  # Panel UI
├── validator.js           # Pure validation logic (no DOM, no Chrome APIs)
├── schema.json            # Validation rules for all events and contexts
├── scripts/
│   └── generate-schema.js # Schema generator (Node.js)
└── tests/
    └── validator.test.js  # Unit tests for validator.js
```

### Data Flow

```
  MSE SDK fires event on storefront page
          │
          ▼
  injected.js  (MAIN world)
  Wraps MSE publish() — captures event name + full context snapshot
          │  window.postMessage
          ▼
  content.js  (isolated world)
  Forwards message to background service worker
          │  chrome.runtime.sendMessage
          ▼
  background.js  (service worker)
  Validates event via Validator.validateEvent()
  Persists result to chrome.storage.local
          │  push notification to open panels
          ▼
  panel.js  (DevTools panel)
  Re-renders sidebar + detail pane
```

**Why two content scripts?** `injected.js` runs in `MAIN` world to access `window.magentoStorefrontEvents`, but `MAIN` world scripts cannot call `chrome.runtime`. `content.js` runs in the isolated world to bridge the two.

### Key Functions in panel.js

| Function | Role |
|---|---|
| `render()` | Master render — calls all sub-renderers |
| `renderFeatureHealth()` | Top-left feature health grid |
| `renderSidebar()` | Left event list |
| `renderDetail()` | Right detail pane |
| `renderContextCard(cr, eventInfo)` | Single context card with field table |
| `flattenForDisplay(data, prefix, depth)` | Flattens context object to field rows |
| `failedPathsFromIssues(issues)` | Parses issue strings to `{path → message}` map |
