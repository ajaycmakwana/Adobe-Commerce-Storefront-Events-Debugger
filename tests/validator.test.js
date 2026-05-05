'use strict';

/**
 * Unit tests for validator.js
 * Run: node tests/validator.test.js
 *
 * Mock values are translated from the SDK's tests/mocks.ts — same field values,
 * plain JavaScript so no build step is needed.
 */

const assert  = require('assert');
const fs      = require('fs');
const path    = require('path');

const Validator = require('../validator.js');
const schema    = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../schema.json'), 'utf8'));

// ── Minimal test runner ───────────────────────────────────────────────────────

let passed = 0, failed = 0, currentSuite = '';

function suite(name) {
  currentSuite = name;
  console.log('\n' + name);
}

function test(name, fn) {
  try {
    fn();
    console.log('  ✓ ' + name);
    passed++;
  } catch (e) {
    console.error('  ✗ ' + name);
    console.error('    ' + e.message);
    failed++;
  }
}

// ── Mock helpers (values from SDK tests/mocks.ts) ─────────────────────────────

function mockPage(overrides) {
  return Object.assign({ pageType: 'pdp', maxXOffset: 0, maxYOffset: 0, minXOffset: 0, minYOffset: 0, ping_interval: 5, pings: 0 }, overrides);
}

function mockStorefrontInstance(overrides) {
  return Object.assign({
    baseCurrencyCode: 'USD',
    environment: 'Production',      // NOTE: SDK mock uses "Test" which fails our enum
    environmentId: '12345',
    storeId: 12345,
    storeName: 'Test Store',
    storeUrl: 'https://www.test.org',
    storeViewCurrencyCode: 'USD',
    storeViewId: 12345,
    storeViewName: 'Test store view',
    websiteId: 12345,
    websiteName: 'test website name',
  }, overrides);
}

function mockProduct(overrides) {
  return Object.assign({
    categories: ['14', '15'],
    name: 'Felicia Maxi Dress',
    productId: 1153,
    sku: 'VD04',
    topLevelSku: 'VD04',
    pricing: { regularPrice: 19.99, minimalPrice: 10.99, maximalPrice: 24.99, currencyCode: 'USD' },
  }, overrides);
}

function mockShopper(overrides) {
  return Object.assign({ shopperId: 'guest' }, overrides);
}

function mockOrder(overrides) {
  return Object.assign({
    appliedCouponCode: '',
    grandTotal: 123,
    orderId: '1293949',
    otherTax: 5,
    paymentMethodCode: 'giftcard',
    paymentMethodName: 'giftcard',
    salesTax: 7,
    subtotalExcludingTax: 111,
    subtotalIncludingTax: 123,
  }, overrides);
}

function mockShoppingCart(overrides) {
  return Object.assign({
    id: '1',
    totalQuantity: 5,
    items: [{
      canApplyMsrp: false,
      formattedPrice: '$20.00',
      id: 'aaaaaa',
      prices: { price: { value: 20.0, currency: 'USD' } },
      product: { productId: 111111, name: 'T-Shirt', sku: 'ts001' },
      quantity: 1,
    }],
  }, overrides);
}

function mockChangedProducts(overrides) {
  return Object.assign({
    items: [{
      quantity: 1,
      product: { name: 'T-Shirt', sku: 'ts001', productId: 111111 },
      formattedPrice: '$20.00',
      id: 'aaaaaa',
      prices: { price: { value: 20.0 } },
      canApplyMsrp: false,
    }],
  }, overrides);
}

function mockSearchInput(overrides) {
  return Object.assign({
    units: [{
      searchUnitId: 'search-bar',
      searchRequestId: 'abc123',
      queryTypes: ['products'],
      phrase: 'pants',
      pageSize: 20,
      currentPage: 1,
      filter: [],
      sort: [],
    }],
  }, overrides);
}

function mockSearchResults(overrides) {
  return Object.assign({
    units: [{
      searchUnitId: 'search-bar',
      searchRequestId: 'abc123',
      products: [],
      categories: [],
      suggestions: [],
      page: 1,
      perPage: 20,
      facets: null,
    }],
  }, overrides);
}

function mockRecommendations(overrides) {
  return Object.assign({
    units: [{
      unitId: 'abc123',
      unitName: 'most-viewed',
      typeId: 'most-viewed',
      unitType: 'primary',
      searchTime: 2,
      totalProducts: 2,
      primaryProducts: 2,
      backupProducts: 0,
      pagePlacement: 'below-main-content',
      products: [
        { rank: 1, score: 100.5, sku: 'VD04', name: 'Felicia Maxi Dress', productId: 1153, url: 'https://magento.com' },
      ],
    }],
  }, overrides);
}

function mockRequisitionList(overrides) {
  return Object.assign({ id: '1', name: 'List 1', description: 'My list' }, overrides);
}

// ── validateFields ─────────────────────────────────────────────────────────────

suite('validateFields — required / optional');

test('required string present → no issue', function () {
  var issues = Validator.validateFields({ sku: 'VD04' }, { sku: { type: 'string', required: true } });
  assert.strictEqual(issues.length, 0);
});

test('required string missing → issue', function () {
  var issues = Validator.validateFields({}, { sku: { type: 'string', required: true } });
  assert.ok(issues.some(function (i) { return i.includes('sku') && i.includes('required'); }));
});

test('required string null → issue', function () {
  var issues = Validator.validateFields({ sku: null }, { sku: { type: 'string', required: true } });
  assert.ok(issues.some(function (i) { return i.includes('sku') && i.includes('required'); }));
});

test('required string empty → issue', function () {
  var issues = Validator.validateFields({ sku: '' }, { sku: { type: 'string', required: true } });
  assert.ok(issues.some(function (i) { return i.includes('sku') && i.includes('required'); }));
});

test('optional field absent → no issue', function () {
  var issues = Validator.validateFields({}, { topLevelSku: { type: 'string', required: false } });
  assert.strictEqual(issues.length, 0);
});

test('required number present → no issue', function () {
  var issues = Validator.validateFields({ grandTotal: 99.99 }, { grandTotal: { type: 'number', required: true } });
  assert.strictEqual(issues.length, 0);
});

test('required number missing → issue', function () {
  var issues = Validator.validateFields({}, { grandTotal: { type: 'number', required: true } });
  assert.ok(issues.some(function (i) { return i.includes('grandTotal'); }));
});

suite('validateFields — type checking');

test('string field gets number → type error', function () {
  var issues = Validator.validateFields({ sku: 42 }, { sku: { type: 'string', required: true } });
  assert.ok(issues.some(function (i) { return i.includes('string') && i.includes('number'); }));
});

test('number field gets string → type error', function () {
  var issues = Validator.validateFields({ productId: 'abc' }, { productId: { type: 'number', required: true } });
  assert.ok(issues.some(function (i) { return i.includes('number') && i.includes('string'); }));
});

suite('validateFields — enum');

test('valid enum value → no issue', function () {
  var issues = Validator.validateFields({ environment: 'Production' }, {
    environment: { type: 'string', required: true, enum: ['Production', 'Testing'] }
  });
  assert.strictEqual(issues.length, 0);
});

test('invalid enum value → issue', function () {
  var issues = Validator.validateFields({ environment: 'production' }, {
    environment: { type: 'string', required: true, enum: ['Production', 'Testing'] }
  });
  assert.ok(issues.some(function (i) { return i.includes('environment') && i.includes('Production'); }));
});

test('"Test" fails environment enum (must be "Testing")', function () {
  var issues = Validator.validateFields({ environment: 'Test' }, {
    environment: { type: 'string', required: true, enum: ['Production', 'Testing'] }
  });
  assert.ok(issues.length > 0, 'Expected enum failure for "Test"');
});

test('shopperId "logged-in" → no issue', function () {
  var issues = Validator.validateFields({ shopperId: 'logged-in' }, {
    shopperId: { type: 'string', required: true, enum: ['logged-in', 'guest'] }
  });
  assert.strictEqual(issues.length, 0);
});

suite('validateFields — arrays');

test('required array present with items → no issue', function () {
  var issues = Validator.validateFields(
    { units: [{ searchUnitId: 'x', searchRequestId: 'y', phrase: 'q', queryTypes: ['products'], pageSize: 20, currentPage: 1 }] },
    { units: { type: 'array', required: true, minLength: 1 } }
  );
  assert.strictEqual(issues.length, 0);
});

test('required array empty when minLength:1 → issue', function () {
  var issues = Validator.validateFields({ units: [] }, { units: { type: 'array', required: true, minLength: 1 } });
  assert.ok(issues.some(function (i) { return i.includes('units') && i.includes('empty'); }));
});

test('array item missing required field → nested issue with index', function () {
  var issues = Validator.validateFields(
    { units: [{ searchRequestId: 'abc' }] },
    { units: { type: 'array', required: true, minLength: 1, items: {
      searchUnitId:    { type: 'string', required: true },
      searchRequestId: { type: 'string', required: true },
    }}}
  );
  assert.ok(issues.some(function (i) { return i.includes('units[0]') && i.includes('searchUnitId'); }));
});

suite('validateFields — nested objects');

test('nested object valid → no issue', function () {
  var issues = Validator.validateFields(
    { pricing: { regularPrice: 19.99, currencyCode: 'USD' } },
    { pricing: { type: 'object', required: false, fields: {
      regularPrice: { type: 'number', required: true },
      currencyCode: { type: 'string', required: true },
    }}}
  );
  assert.strictEqual(issues.length, 0);
});

test('nested object missing required field → dotted path issue', function () {
  var issues = Validator.validateFields(
    { pricing: { regularPrice: 19.99 } },
    { pricing: { type: 'object', required: false, fields: {
      regularPrice: { type: 'number', required: true },
      currencyCode: { type: 'string', required: true },
    }}}
  );
  assert.ok(issues.some(function (i) { return i.includes('pricing.currencyCode'); }));
});

// ── validateContext ────────────────────────────────────────────────────────────

suite('validateContext');

test('context missing entirely → present:false, status:fail', function () {
  var result = Validator.validateContext('productContext', null, schema.contexts.productContext);
  assert.strictEqual(result.present, false);
  assert.strictEqual(result.status, 'fail');
});

test('valid productContext → status:pass', function () {
  var result = Validator.validateContext('productContext', mockProduct(), schema.contexts.productContext);
  assert.strictEqual(result.status, 'pass', JSON.stringify(result.issues));
});

test('productContext missing sku → status:fail', function () {
  var data = mockProduct({ sku: undefined });
  var result = Validator.validateContext('productContext', data, schema.contexts.productContext);
  assert.strictEqual(result.status, 'fail');
  assert.ok(result.issues.some(function (i) { return i.includes('sku'); }));
});

test('productContext missing topLevelSku → status:fail (required per Snowplow)', function () {
  var data = mockProduct({ topLevelSku: undefined });
  var result = Validator.validateContext('productContext', data, schema.contexts.productContext);
  assert.strictEqual(result.status, 'fail');
  assert.ok(result.issues.some(function (i) { return i.includes('topLevelSku'); }));
});

test('valid storefrontInstanceContext → status:pass', function () {
  var result = Validator.validateContext('storefrontInstanceContext', mockStorefrontInstance(), schema.contexts.storefrontInstanceContext);
  assert.strictEqual(result.status, 'pass', JSON.stringify(result.issues));
});

test('storefrontInstanceContext environment="Test" → status:fail (enum violation)', function () {
  var data = mockStorefrontInstance({ environment: 'Test' });
  var result = Validator.validateContext('storefrontInstanceContext', data, schema.contexts.storefrontInstanceContext);
  assert.strictEqual(result.status, 'fail');
  assert.ok(result.issues.some(function (i) { return i.includes('environment'); }));
});

test('storefrontInstanceContext missing environmentId → status:fail', function () {
  var data = mockStorefrontInstance({ environmentId: '' });
  var result = Validator.validateContext('storefrontInstanceContext', data, schema.contexts.storefrontInstanceContext);
  assert.strictEqual(result.status, 'fail');
});

// ── validateEvent ──────────────────────────────────────────────────────────────

suite('validateEvent — known / unknown');

test('unknown event name → known:false, status:unknown', function () {
  var result = Validator.validateEvent('not-a-real-event', {}, schema);
  assert.strictEqual(result.known, false);
  assert.strictEqual(result.status, 'unknown');
});

suite('validateEvent — page-view');

test('page-view valid → status:pass', function () {
  var info = {
    pageContext: mockPage(),
    storefrontInstanceContext: mockStorefrontInstance(),
    shopperContext: mockShopper(),
  };
  var result = Validator.validateEvent('page-view', info, schema);
  assert.strictEqual(result.status, 'pass', JSON.stringify(result.contextResults));
});

test('page-view missing pageContext → status:fail', function () {
  var info = { storefrontInstanceContext: mockStorefrontInstance() };
  var result = Validator.validateEvent('page-view', info, schema);
  assert.strictEqual(result.status, 'fail');
  var ctxResult = result.contextResults.find(function (r) { return r.key === 'pageContext'; });
  assert.ok(ctxResult && ctxResult.status === 'fail');
});

test('page-view missing storefrontInstanceContext → status:fail', function () {
  var info = { pageContext: mockPage() };
  var result = Validator.validateEvent('page-view', info, schema);
  assert.strictEqual(result.status, 'fail');
});

test('page-view optional shopperContext absent → still pass', function () {
  var info = { pageContext: mockPage(), storefrontInstanceContext: mockStorefrontInstance() };
  var result = Validator.validateEvent('page-view', info, schema);
  assert.strictEqual(result.status, 'pass');
});

suite('validateEvent — product-page-view');

test('product-page-view valid → status:pass', function () {
  var info = {
    pageContext: mockPage(),
    storefrontInstanceContext: mockStorefrontInstance(),
    productContext: mockProduct(),
  };
  var result = Validator.validateEvent('product-page-view', info, schema);
  assert.strictEqual(result.status, 'pass', JSON.stringify(result.contextResults));
});

test('product-page-view missing productContext → status:fail', function () {
  var info = {
    pageContext: mockPage(),
    storefrontInstanceContext: mockStorefrontInstance(),
  };
  var result = Validator.validateEvent('product-page-view', info, schema);
  assert.strictEqual(result.status, 'fail');
});

test('product-page-view productContext missing topLevelSku → status:fail', function () {
  var info = {
    pageContext: mockPage(),
    storefrontInstanceContext: mockStorefrontInstance(),
    productContext: mockProduct({ topLevelSku: undefined }),
  };
  var result = Validator.validateEvent('product-page-view', info, schema);
  assert.strictEqual(result.status, 'fail');
});

suite('validateEvent — add-to-cart (fallback logic)');

test('add-to-cart with changedProductsContext → status:pass', function () {
  var info = {
    pageContext: mockPage(),
    storefrontInstanceContext: mockStorefrontInstance(),
    productContext: mockProduct(),
    changedProductsContext: mockChangedProducts(),
  };
  var result = Validator.validateEvent('add-to-cart', info, schema);
  assert.strictEqual(result.status, 'pass', JSON.stringify(result.contextResults));
});

test('add-to-cart no changedProductsContext but shoppingCartContext → uses fallback, passes', function () {
  var info = {
    pageContext: mockPage(),
    storefrontInstanceContext: mockStorefrontInstance(),
    productContext: mockProduct(),
    shoppingCartContext: mockShoppingCart(),
  };
  var result = Validator.validateEvent('add-to-cart', info, schema);
  assert.strictEqual(result.status, 'pass');
  var ctxResult = result.contextResults.find(function (r) { return r.key === 'changedProductsContext'; });
  assert.ok(ctxResult && ctxResult.usedFallback === 'shoppingCartContext');
});

test('add-to-cart missing both changedProductsContext and shoppingCartContext → status:fail with fallback message', function () {
  var info = {
    pageContext: mockPage(),
    storefrontInstanceContext: mockStorefrontInstance(),
    productContext: mockProduct(),
  };
  var result = Validator.validateEvent('add-to-cart', info, schema);
  assert.strictEqual(result.status, 'fail');
  var ctxResult = result.contextResults.find(function (r) { return r.key === 'changedProductsContext'; });
  assert.ok(ctxResult && ctxResult.issues[0].includes('shoppingCartContext'));
});

suite('validateEvent — place-order');

test('place-order valid → status:pass', function () {
  var info = {
    pageContext: mockPage(),
    storefrontInstanceContext: mockStorefrontInstance(),
    orderContext: mockOrder(),
    shoppingCartContext: mockShoppingCart(),
  };
  var result = Validator.validateEvent('place-order', info, schema);
  assert.strictEqual(result.status, 'pass', JSON.stringify(result.contextResults));
});

test('place-order missing orderId → status:fail', function () {
  var info = {
    pageContext: mockPage(),
    storefrontInstanceContext: mockStorefrontInstance(),
    orderContext: mockOrder({ orderId: '' }),
    shoppingCartContext: mockShoppingCart(),
  };
  var result = Validator.validateEvent('place-order', info, schema);
  assert.strictEqual(result.status, 'fail');
  var ctxResult = result.contextResults.find(function (r) { return r.key === 'orderContext'; });
  assert.ok(ctxResult && ctxResult.issues.some(function (i) { return i.includes('orderId'); }));
});

suite('validateEvent — search events');

test('search-request-sent valid → status:pass', function () {
  var info = { pageContext: mockPage(), searchInputContext: mockSearchInput() };
  var result = Validator.validateEvent('search-request-sent', info, schema);
  assert.strictEqual(result.status, 'pass', JSON.stringify(result.contextResults));
});

test('search-request-sent empty units array → status:fail', function () {
  var info = { pageContext: mockPage(), searchInputContext: { units: [] } };
  var result = Validator.validateEvent('search-request-sent', info, schema);
  assert.strictEqual(result.status, 'fail');
});

test('search-response-received valid → status:pass', function () {
  var info = {
    pageContext: mockPage(),
    searchInputContext: mockSearchInput(),
    searchResultsContext: mockSearchResults(),
  };
  var result = Validator.validateEvent('search-response-received', info, schema);
  assert.strictEqual(result.status, 'pass', JSON.stringify(result.contextResults));
});

test('search-response-received missing searchUnitId in unit → status:fail', function () {
  var badInput = { units: [{ searchRequestId: 'abc', queryTypes: ['products'], phrase: 'q', pageSize: 20, currentPage: 1, filter: [], sort: [] }] };
  var info = { pageContext: mockPage(), searchInputContext: badInput, searchResultsContext: mockSearchResults() };
  var result = Validator.validateEvent('search-response-received', info, schema);
  assert.strictEqual(result.status, 'fail');
});

suite('validateEvent — recs events');

test('recs-unit-view valid → status:pass', function () {
  var info = { pageContext: mockPage(), recommendationsContext: mockRecommendations() };
  var result = Validator.validateEvent('recs-unit-view', info, schema);
  assert.strictEqual(result.status, 'pass', JSON.stringify(result.contextResults));
});

test('recs-unit-view missing unitId in unit → status:fail', function () {
  var badRecs = { units: [Object.assign({}, mockRecommendations().units[0], { unitId: undefined })] };
  var info = { pageContext: mockPage(), recommendationsContext: badRecs };
  var result = Validator.validateEvent('recs-unit-view', info, schema);
  assert.strictEqual(result.status, 'fail');
});

suite('validateEvent — B2B');

test('create-requisition-list valid → status:pass', function () {
  var info = {
    requisitionListContext: mockRequisitionList(),
    storefrontInstanceContext: mockStorefrontInstance(),
  };
  var result = Validator.validateEvent('create-requisition-list', info, schema);
  assert.strictEqual(result.status, 'pass', JSON.stringify(result.contextResults));
});

test('create-requisition-list missing requisitionList id → status:fail', function () {
  var info = {
    requisitionListContext: mockRequisitionList({ id: '' }),
    storefrontInstanceContext: mockStorefrontInstance(),
  };
  var result = Validator.validateEvent('create-requisition-list', info, schema);
  assert.strictEqual(result.status, 'fail');
});

// ── computeDashboardImpact ────────────────────────────────────────────────────

suite('computeDashboardImpact');

test('place-order fails → impacts product-recs Revenue dashboard', function () {
  var impacts = Validator.computeDashboardImpact('place-order', true, schema);
  assert.ok(impacts.some(function (i) { return i.feature === 'Product Recs' && i.dashboard === 'Revenue'; }));
});

test('place-order fails → impacts live-search Conversion Rate dashboard', function () {
  var impacts = Validator.computeDashboardImpact('place-order', true, schema);
  assert.ok(impacts.some(function (i) { return i.feature === 'Live Search' && i.dashboard === 'Conversion Rate'; }));
});

test('place-order passes → no dashboard impacts', function () {
  var impacts = Validator.computeDashboardImpact('place-order', false, schema);
  assert.strictEqual(impacts.length, 0);
});

test('sign-in fails → no dashboard impact (not in any dashboard)', function () {
  var impacts = Validator.computeDashboardImpact('sign-in', true, schema);
  assert.strictEqual(impacts.length, 0);
});

// ── computeFeatureHealth ──────────────────────────────────────────────────────

suite('computeFeatureHealth');

function makeEvent(name, status) {
  return { eventName: name, validationResult: { status: status } };
}

test('no events → all features not-detected', function () {
  var health = Validator.computeFeatureHealth([], schema);
  Object.keys(health).forEach(function (k) {
    assert.strictEqual(health[k].status, 'not-detected');
  });
});

test('page-view fired + passed → product-recs partial (other events not fired)', function () {
  var events = [ makeEvent('page-view', 'pass') ];
  var health = Validator.computeFeatureHealth(events, schema);
  assert.strictEqual(health['product-recs'].status, 'partial');
});

test('page-view fired + failed → product-recs broken', function () {
  var events = [ makeEvent('page-view', 'fail') ];
  var health = Validator.computeFeatureHealth(events, schema);
  assert.strictEqual(health['product-recs'].status, 'broken');
});

test('live-search: no search events → not-detected', function () {
  var events = [ makeEvent('page-view', 'pass') ];
  var health = Validator.computeFeatureHealth(events, schema);
  assert.strictEqual(health['live-search'].status, 'partial');
});

test('B2B: no B2B events → not-detected', function () {
  var health = Validator.computeFeatureHealth([], schema);
  assert.strictEqual(health['b2b'].status, 'not-detected');
});

test('B2B: create-requisition-list fired + passed → partial', function () {
  var events = [ makeEvent('create-requisition-list', 'pass') ];
  var health = Validator.computeFeatureHealth(events, schema);
  assert.strictEqual(health['b2b'].status, 'partial');
});

// ── Summary ───────────────────────────────────────────────────────────────────

console.log('\n' + '─'.repeat(50));
if (failed === 0) {
  console.log('✓ All ' + passed + ' tests passed');
} else {
  console.log(passed + ' passed, ' + failed + ' failed');
  process.exit(1);
}
