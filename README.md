# Adobe Commerce Storefront Events Debugger

A Chrome DevTools extension for real-time validation of Adobe Commerce Storefront Events (MSE SDK).

Instantly see which events are firing, whether required context fields are present and correctly typed, and which Adobe Commerce features will be impacted by bad data — without digging through network logs or console output.

---

## Supported Storefronts

Works with any storefront that loads the MSE SDK — the extension intercepts `window.magentoStorefrontEvents` regardless of the frontend technology:

| Storefront | Notes |
|---|---|
| **Luma** | Traditional PHP/Knockout.js — via `magento/module-data-services` |
| **PWA Studio** (Venia) | React-based PWA — MSE SDK loaded via npm |
| **AEM + Commerce (CIF)** | Adobe Experience Manager with Commerce Integration Framework |
| **Headless / Custom** | Any storefront that initialises and publishes to the MSE SDK |

---

## What It Does

- **Captures** every MSE SDK event as it fires on the storefront
- **Validates** each event's context objects against the SDK schema — field presence, type, enum values
- **Shows** the actual field values alongside pass/fail status in each context card
- **Identifies** which Product Recommendations, Live Search, or Data Connection dashboards will have missing data if an event fails
- **Tracks** feature health across the session so you can see at a glance which features are fully instrumented

## Who It's For

Anyone working on Adobe Commerce storefronts — Luma, PWA Studio, AEM, or custom headless — who needs to verify that MSE events are correctly instrumented before going to production.

---

## Installation

1. Download or clone this repo
2. Open Chrome → `chrome://extensions` → enable **Developer mode**
3. Click **Load unpacked** → select the `commerce-storefront-debugger/` folder
4. Open any Adobe Commerce storefront → open DevTools → click the **Commerce** tab

> Requires the MSE SDK (`@adobe/magento-storefront-events-sdk`) to be loaded on the page. For Luma this comes via `magento/module-data-services`; for PWA Studio and headless it is installed as an npm dependency.

---

## Quick Look

| Panel | What you see |
|---|---|
| **Feature Health** | Product Recs / Live Search / Data Connection — Healthy, Partial, Broken, or Not Detected |
| **Event List** | Every fired event with Pass / Fail / Unknown status |
| **Context Cards** | Field-by-field values with red highlight and error message on failures |
| **Dashboard Impact** | Which Adobe dashboards lose data when this event fails |
| **Raw Event Data** | Full JSON payload of the captured event |

---

## Validation Example

```
productContext                           ✗ Fail
  sku              WS12-S-Purple
  name             Radiant Tee
  topLevelSku      WS12
  pricing.regularPrice    22
  pricing.currencyCode    —            ✗
    is required but missing
```

---

## Schema

Validation rules live in `schema.json` — events, required contexts, field types, enum values, and feature mappings. The schema is partially auto-generated from the MSE SDK TypeScript types and Snowplow JSON schemas via `scripts/generate-schema.js`.

A GitHub Action (`update-schema.yml`) checks for SDK updates weekly and opens a PR automatically when the schema changes.

---

## Documentation

Full documentation is in the [Wiki](../../wiki).

| Section | |
|---|---|
| Installation | Load the extension, reload after changes |
| Using the Tool | Panel layout, event list, context cards |
| Understanding Validation | Status codes, error messages, validation rules |
| Schema Reference | `schema.json` format, adding events and contexts |
| Updating the Schema | Generator script, GitHub Action, review checklist |
| Running Tests | Validator unit test suite (56 tests, zero dependencies) |
| Known Bugs | 6 real bugs found in `module-data-services` on vanilla Luma |
| Architecture | Data flow, file structure, two-world content script pattern |

---

## SDK Reference

This extension validates against the [adobe/commerce-events](https://github.com/adobe/commerce-events) SDK.
