#!/usr/bin/env node
'use strict';

/**
 * Reads SDK TypeScript types AND Snowplow JSON Schemas, then updates schema.json.
 *
 * Two sources, complementary roles:
 *   TypeScript types  → complete field list (all fields the SDK can carry)
 *   Snowplow schemas  → authoritative `required` flags (fields the data pipeline actually needs)
 *
 * What is automated:
 *   - version (from SDK package.json)
 *   - generatedAt
 *   - context field list: adds new fields from TS, removes deleted ones, syncs type/enum
 *   - required flags: Snowplow schema required[] overrides defaults where schemas exist
 *
 * What is preserved (editorial content never overwritten):
 *   - sidebar_groups, features
 *   - event labels, descriptions, context-required flags, transport
 *   - context labels
 *   - existing field descriptions, nested fields (object/array sub-schemas)
 *
 * Usage:
 *   node scripts/generate-schema.js [--dry-run]
 */

const fs   = require('fs');
const path = require('path');

const DRY_RUN        = process.argv.includes('--dry-run');
const SCHEMA_PATH    = path.resolve(__dirname, '../schema.json');
const SDK_SRC        = path.resolve(__dirname, '../../commerce-events/packages/storefront-events-sdk/src');
const SDK_PKG        = path.resolve(__dirname, '../../commerce-events/packages/storefront-events-sdk/package.json');
const SCHEMAS_DIR    = path.join(SDK_SRC, 'types/schemas');
const SNOWPLOW_DIR   = path.resolve(__dirname, '../../commerce-events/examples/events/snowplow-debugger');

// Maps context key (from contexts.ts) → { file, typeName }
const CONTEXT_MAP = {
  pageContext:                                      { file: 'page.ts',                                    type: 'Page' },
  storefrontInstanceContext:                        { file: 'storefrontInstance.ts',                      type: 'StorefrontInstance' },
  productContext:                                   { file: 'product.ts',                                 type: 'Product' },
  shoppingCartContext:                              { file: 'shoppingCart.ts',                            type: 'ShoppingCart' },
  changedProductsContext:                           { file: 'changedProducts.ts',                         type: 'ChangedProducts' },
  shopperContext:                                   { file: 'shopper.ts',                                 type: 'Shopper' },
  accountContext:                                   { file: 'account.ts',                                 type: 'Account' },
  orderContext:                                     { file: 'order.ts',                                   type: 'Order' },
  orderPageContext:                                 { file: 'requisitionList.ts',                         type: 'RequisitionListItems' },
  searchInputContext:                               { file: 'searchInput.ts',                             type: 'SearchInput' },
  searchResultsContext:                             { file: 'searchResults.ts',                           type: 'SearchResults' },
  recommendationsContext:                           { file: 'recommendations.ts',                         type: 'Recommendations' },
  requisitionListContext:                           { file: 'requisitionList.ts',                         type: 'RequisitionList' },
  requisitionListItemsContext:                      { file: 'requisitionList.ts',                         type: 'RequisitionListItems' },
  aepContext:                                       { file: 'aep.ts',                                     type: 'AEP' },
  channelContext:                                   { file: 'channel.ts',                                 type: 'Channel' },
  categoryContext:                                  { file: 'category.ts',                                type: 'Category' },
  customUrlContext:                                 { file: 'customUrl.ts',                               type: 'CustomUrl' },
  dataServicesExtensionContext:                     { file: 'dataServicesExtension.ts',                   type: 'DataServicesExtension' },
  debugContext:                                     { file: 'debug.ts',                                   type: 'Debug' },
  eventForwardingContext:                           { file: 'eventForwarding.ts',                         type: 'EventForwarding' },
  experiencePlatformConnectorExtensionContext:      { file: 'experiencePlatformConnectorExtension.ts',    type: 'ExperiencePlatformConnectorExtension' },
  magentoExtensionContext:                          { file: 'magentoExtension.ts',                        type: 'MagentoExtension' },
  recommendationsExtensionContext:                  { file: 'recommendationsExtension.ts',                type: 'RecommendationsExtension' },
  referrerUrlContext:                               { file: 'referrerUrl.ts',                             type: 'ReferrerUrl' },
  searchExtensionContext:                           { file: 'searchExtension.ts',                         type: 'SearchExtension' },
};

// Maps context key → Snowplow schema file + optional field name remapping.
// Only contexts where Snowplow schemas exist and field names match (or can be mapped).
// fieldMap: { snowplowFieldName: mseFieldName } for cases where names differ.
const SNOWPLOW_MAP = {
  storefrontInstanceContext: { file: 'storefront-instance.json', fieldMap: {} },
  productContext:            { file: 'product.json',             fieldMap: {} },
  shopperContext:            { file: 'shopper.json',             fieldMap: {} },
  orderContext:              { file: 'order.json',               fieldMap: {} },
  magentoExtensionContext:   { file: 'magento-extension.json',   fieldMap: {} },
  // shoppingCart: Snowplow uses 'itemsCount'/'cartId' vs MSE 'totalQuantity'/'id' — skipped
  // searchInput:  Snowplow uses 'query'/'page'/'perPage' vs MSE 'phrase'/'currentPage'/'pageSize' — skipped
};

// ── Snowplow schema reader ─────────────────────────────────────────────────────

function loadSnowplowRequired(contextKey) {
  const info = SNOWPLOW_MAP[contextKey];
  if (!info) return null;
  const filePath = path.join(SNOWPLOW_DIR, info.file);
  if (!fs.existsSync(filePath)) return null;
  try {
    const schema   = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const required = schema.required || [];
    // Remap Snowplow field names to MSE field names
    return new Set(required.map(function (f) { return info.fieldMap[f] || f; }));
  } catch (_) { return null; }
}

// ── TypeScript parser ──────────────────────────────────────────────────────────

function extractTypeBody(src, typeName) {
  const re = new RegExp('export\\s+type\\s+' + typeName + '\\s*=\\s*\\{');
  const m  = re.exec(src);
  if (!m) return null;

  let depth = 1;
  let i     = m.index + m[0].length;
  let body  = '';
  while (i < src.length && depth > 0) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) break; }
    body += ch;
    i++;
  }
  return body;
}

function classifyType(raw) {
  // Strip trailing null/undefined from union so "string | null" → "string"
  const stripped = raw
    .replace(/\s*\|\s*null\b/g, '')
    .replace(/\s*\|\s*undefined\b/g, '')
    .trim();

  if (!stripped || stripped === '{') return { type: 'object' };

  // Array<T> or T[]
  if (/^Array</.test(stripped) || /\[\]$/.test(stripped)) return { type: 'array' };

  // Inline object opening brace
  if (stripped.startsWith('{')) return { type: 'object' };

  // String literal union: "Foo" | "Bar"
  if (/^"[^"]*"/.test(stripped)) {
    const parts = stripped.split(/\s*\|\s*/).map(function (s) {
      return s.replace(/^"|"$/g, '').trim();
    }).filter(Boolean);
    return { type: 'string', enum: parts };
  }

  // Primitive types
  if (/^string\b/.test(stripped)) return { type: 'string' };
  if (/^number\b/.test(stripped)) return { type: 'number' };
  if (/^boolean\b/.test(stripped)) return { type: 'boolean' };

  // Reference type starting with uppercase → object
  if (/^[A-Z]/.test(stripped)) return { type: 'object' };

  return { type: 'string' };
}

function parseFields(body) {
  const fields    = {};
  const lines     = body.split('\n');
  let depth       = 0;
  let pendingDesc = null;
  let inBlock     = false;
  let blockLines  = [];

  for (var li = 0; li < lines.length; li++) {
    const raw     = lines[li];
    const trimmed = raw.trim();

    if (!trimmed) { pendingDesc = null; continue; }

    // ── Block comment handling ──────────────────────────────────────────────
    if (inBlock) {
      if (trimmed.includes('*/')) {
        inBlock = false;
        const before = trimmed.split('*/')[0].replace(/^\*+\s*/, '').trim();
        if (before) blockLines.push(before);
        pendingDesc = blockLines.join(' ') || null;
        blockLines  = [];
      } else {
        const content = trimmed.replace(/^\*+\s*/, '').trim();
        if (content) blockLines.push(content);
      }
      continue;
    }

    // Single-line block comment: /* ... */
    if (/^\/\*/.test(trimmed) && trimmed.includes('*/')) {
      if (depth === 0) {
        const content = trimmed.replace(/^\/\*+\s*/, '').replace(/\s*\*+\/$/, '').trim();
        pendingDesc = content || null;
      }
      continue;
    }

    // Opening of multi-line block comment
    if (/^\/\*/.test(trimmed)) {
      if (depth === 0) {
        inBlock    = true;
        blockLines = [];
        const after = trimmed.replace(/^\/\*+\s*/, '').trim();
        if (after) blockLines.push(after);
      }
      continue;
    }

    // Single-line // comment
    if (/^\/\//.test(trimmed)) {
      if (depth === 0) {
        pendingDesc = trimmed.replace(/^\/+\s*/, '').trim() || null;
      }
      continue;
    }

    // Count braces BEFORE processing (so inline-object field gets correct depth update)
    const opens  = (raw.match(/\{/g) || []).length;
    const closes = (raw.match(/\}/g) || []).length;

    if (depth === 0) {
      // Strip trailing inline comment
      const clean = raw.replace(/\s*\/\/.*$/, '');
      // Match field:  name?:  type  ;?
      const fm = clean.match(/^\s+(\w+)(\?)?:\s*(.*?)(?:;)?\s*$/);
      if (fm) {
        const [, name, optFlag, rawType] = fm;
        const optional  = !!optFlag;
        const typeStr   = rawType.trim();
        const typeInfo  = classifyType(typeStr);

        const field = { type: typeInfo.type, required: !optional };
        if (typeInfo.enum && typeInfo.enum.length) field.enum = typeInfo.enum;
        if (pendingDesc) field._description = pendingDesc;

        fields[name] = field;
      }
      pendingDesc = null;
    }

    depth += opens - closes;
    if (depth < 0) depth = 0;
  }

  return fields;
}

// ── Schema merge ───────────────────────────────────────────────────────────────

// snowplowRequired: Set of field names that Snowplow schema marks required, or null
function mergeContextFields(contextKey, existing, tsFields, snowplowRequired) {
  const out      = {};
  let changes    = 0;
  const exFields = (existing && existing.fields) || {};

  for (const fname of Object.keys(tsFields)) {
    const ts  = tsFields[fname];
    const cur = exFields[fname];

    // Snowplow is authoritative for required when available; otherwise keep existing
    const requiredFromSnowplow = snowplowRequired ? snowplowRequired.has(fname) : null;

    if (cur) {
      // Update type from TS; keep everything else (description, nested fields)
      const updated = Object.assign({}, cur, { type: ts.type });
      // Only set enum from TS if field doesn't already have one
      if (ts.enum && ts.enum.length && !cur.enum) updated.enum = ts.enum;
      // Apply Snowplow required override
      if (requiredFromSnowplow !== null) updated.required = requiredFromSnowplow;
      if (JSON.stringify(updated) !== JSON.stringify(cur)) {
        const tag = (requiredFromSnowplow !== null && updated.required !== cur.required)
          ? ' (required: ' + cur.required + ' → ' + updated.required + ' per Snowplow schema)'
          : '';
        console.log('  ~ ' + contextKey + '.' + fname + tag);
        changes++;
      }
      out[fname] = updated;
    } else {
      // New field — Snowplow required if available, else false (PR reviewer decides)
      const isRequired = requiredFromSnowplow !== null ? requiredFromSnowplow : false;
      const newField = { type: ts.type, required: isRequired };
      if (ts.enum && ts.enum.length) newField.enum = ts.enum;
      if (ts._description) newField.description = ts._description;
      const src = requiredFromSnowplow !== null ? (isRequired ? ', required per Snowplow' : '') : ', required:false';
      console.log('  + ' + contextKey + '.' + fname + ' (new' + src + ')');
      out[fname] = newField;
      changes++;
    }
  }

  // Report removed fields
  for (const oldName of Object.keys(exFields)) {
    if (!tsFields[oldName]) {
      console.log('  - ' + contextKey + '.' + oldName + ' (removed from SDK)');
      changes++;
      // omit from out
    }
  }

  return { changes: changes, fields: out };
}

// ── Main ───────────────────────────────────────────────────────────────────────

function main() {
  const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
  const sdkPkg = JSON.parse(fs.readFileSync(SDK_PKG, 'utf8'));
  const newVer = sdkPkg.version;

  if (schema.version !== newVer) {
    console.log('Version: ' + schema.version + ' → ' + newVer);
  } else {
    console.log('Version: ' + newVer + ' (unchanged) — checking for type changes...');
  }

  let totalChanges = 0;

  for (const contextKey of Object.keys(CONTEXT_MAP)) {
    const info     = CONTEXT_MAP[contextKey];
    const filePath = path.join(SCHEMAS_DIR, info.file);

    if (!fs.existsSync(filePath)) {
      console.warn('  Warning: ' + info.file + ' not found (skipping ' + contextKey + ')');
      continue;
    }

    const src  = fs.readFileSync(filePath, 'utf8');
    const body = extractTypeBody(src, info.type);

    if (!body) {
      console.warn('  Warning: type ' + info.type + ' not found in ' + info.file + ' (skipping ' + contextKey + ')');
      continue;
    }

    const tsFields        = parseFields(body);
    const snowplowReqd    = loadSnowplowRequired(contextKey);
    const existing        = schema.contexts[contextKey] || { label: contextKey, fields: {} };
    const result          = mergeContextFields(contextKey, existing, tsFields, snowplowReqd);

    totalChanges += result.changes;
    schema.contexts[contextKey] = Object.assign({}, existing, { fields: result.fields });
  }

  schema.version     = newVer;
  schema.generatedAt = new Date().toISOString();

  if (DRY_RUN) {
    console.log('\n[dry-run] Would write schema.json — ' + totalChanges + ' field change(s)');
    if (totalChanges > 0) {
      console.log('[dry-run] Version would be: ' + newVer);
    }
    return;
  }

  fs.writeFileSync(SCHEMA_PATH, JSON.stringify(schema, null, 2) + '\n');
  console.log('\nDone. ' + totalChanges + ' field change(s). schema.json updated to v' + newVer);
}

main();
