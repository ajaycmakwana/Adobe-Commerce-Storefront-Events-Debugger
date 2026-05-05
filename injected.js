(function () {
  'use strict';

  var SOURCE = 'commerce-storefront-debugger';

  // Events captured via MSE subscribe — ACDL intercept skips these to avoid duplicates.
  // Populated by attachSubscribers after MSE SDK loads.
  var csdSkipEvents = {};

  // Maps SDK event string → mse.subscribe method name
  var EVENT_SUBSCRIBE_MAP = {
    'page-view':                    'pageView',
    'product-page-view':            'productPageView',
    'add-to-cart':                  'addToCart',
    'remove-from-cart':             'removeFromCart',
    'open-cart':                    'openCart',
    'shopping-cart-view':           'shoppingCartView',
    'update-cart':                  'updateCart',
    'initiate-checkout':            'initiateCheckout',
    'place-order':                  'placeOrder',
    'sign-in':                      'signIn',
    'sign-out':                     'signOut',
    'create-account':               'createAccount',
    'edit-account':                 'editAccount',
    'search-request-sent':          'searchRequestSent',
    'search-response-received':     'searchResponseReceived',
    'search-results-view':          'searchResultsView',
    'search-product-click':         'searchProductClick',
    'search-category-click':        'searchCategoryClick',
    'search-suggestion-click':      'searchSuggestionClick',
    'category-results-view':        'categoryResultsView',
    'recs-api-request-sent':        'recsRequestSent',
    'recs-api-response-received':   'recsResponseReceived',
    'recs-unit-impression-render':  'recsUnitRender',
    'recs-unit-view':               'recsUnitView',
    'recs-item-click':              'recsItemClick',
    'recs-item-add-to-cart-click':  'recsItemAddToCartClick',
    'create-requisition-list':      'createRequisitionList',
    'delete-requisition-list':      'deleteRequisitionList',
    'add-to-requisition-list':      'addToRequisitionList',
    'remove-from-requisition-list': 'removeFromRequisitionList',
    'custom-url':                   'customUrl',
    'referrer-url':                 'referrerUrl',
    'page-activity-summary':        'pageActivitySummary',
    'commerce-custom':              'custom'
  };

  // ── Messaging ──────────────────────────────────────────────────────────────

  function send(type, payload) {
    window.postMessage({ source: SOURCE, type: type, payload: payload }, '*');
  }

  function capture(eventName, contexts) {
    var payload;
    try {
      payload = JSON.parse(JSON.stringify({
        eventName: eventName,
        eventInfo: contexts || {},
        timestamp: Date.now(),
        url: location.href
      }));
    } catch (_) {
      payload = {
        eventName: eventName,
        eventInfo: {},
        timestamp: Date.now(),
        url: location.href,
        serializationError: true
      };
    }
    send('EVENT_CAPTURED', payload);
  }

  // ── SDK Version Detection ──────────────────────────────────────────────────

  function getSDKVersion(mse) {
    try {
      if (typeof mse.version === 'string') return mse.version;
      if (typeof mse.getVersion === 'function') return String(mse.getVersion());
      if (mse.sdk && mse.sdk.version) return String(mse.sdk.version);
    } catch (_) {}
    try {
      var scripts = document.querySelectorAll('script[src*="magento-storefront"], script[src*="mse"], script[src*="storefront-events"]');
      for (var i = 0; i < scripts.length; i++) {
        var m = scripts[i].src.match(/@([0-9]+\.[0-9]+\.[0-9]+)/);
        if (m) return m[1];
      }
    } catch (_) {}
    return null;
  }

  // ── SDK Subscribe ──────────────────────────────────────────────────────────

  function attachSubscribers(mse) {
    if (mse.__csdAttached) return;
    mse.__csdAttached = true;

    var subscribed = 0;

    Object.keys(EVENT_SUBSCRIBE_MAP).forEach(function (eventName) {
      var method = EVENT_SUBSCRIBE_MAP[eventName];
      try {
        if (typeof mse.subscribe[method] === 'function') {
          mse.subscribe[method](function (rawEvent) {
            var contexts = (rawEvent && rawEvent.eventInfo) ? rawEvent.eventInfo : (rawEvent || {});
            capture(eventName, contexts);
          });
          csdSkipEvents[eventName] = true;  // tell ACDL intercept to skip this event
          subscribed++;
        }
      } catch (_) {}
    });

    console.log('[Commerce Storefront Debugger] Attached ' + subscribed + ' subscriptions via MSE SDK');

    send('SDK_DETECTED', { timestamp: Date.now(), sdkVersion: getSDKVersion(mse) });
  }

  // ── ACDL Fallback ──────────────────────────────────────────────────────────
  // Called early from init() so events pushed to ACDL before MSE SDK loads are
  // captured. Uses csdSkipEvents to avoid duplicating events already handled by
  // MSE subscribe callbacks.

  function attachAcdlFallback() {
    var KNOWN_EVENTS = {};
    Object.keys(EVENT_SUBSCRIBE_MAP).forEach(function (k) { KNOWN_EVENTS[k] = true; });

    function onPush(item) {
      if (!item || !item.event || !KNOWN_EVENTS[item.event]) return;
      if (csdSkipEvents[item.event]) return;
      var contexts = item.eventInfo || {};
      capture(item.event, contexts);
    }

    function patchAcdl(acdl) {
      if (!acdl || acdl.__csdPatched) return;
      acdl.__csdPatched = true;
      var origPush = acdl.push.bind(acdl);
      acdl.push = function () {
        for (var i = 0; i < arguments.length; i++) onPush(arguments[i]);
        return origPush.apply(this, arguments);
      };
      console.log('[Commerce Storefront Debugger] Patched adobeDataLayer.push');
    }

    if (window.adobeDataLayer) {
      patchAcdl(window.adobeDataLayer);
    } else {
      var _acdl;
      try {
        Object.defineProperty(window, 'adobeDataLayer', {
          configurable: true,
          enumerable: true,
          get: function () { return _acdl; },
          set: function (val) {
            _acdl = val;
            patchAcdl(_acdl);
          }
        });
      } catch (_) {}
    }
  }

  // ── SPA Navigation Detection ───────────────────────────────────────────────
  // Patches history.pushState so navigations on React/Vue SPAs are reported
  // to the panel without clearing events (events accumulate across SPA pages).

  function patchSpaNavigation() {
    var origPushState = history.pushState.bind(history);
    history.pushState = function () {
      origPushState.apply(this, arguments);
      send('SPA_NAVIGATION', { url: location.href, timestamp: Date.now() });
    };
    window.addEventListener('popstate', function () {
      send('SPA_NAVIGATION', { url: location.href, timestamp: Date.now() });
    });
  }

  // ── SDK Detection ──────────────────────────────────────────────────────────
  // Object.defineProperty intercepts the exact moment the SDK is assigned to
  // window.magentoStorefrontEvents, eliminating the race with page-view events.

  function init() {
    patchSpaNavigation();
    attachAcdlFallback();  // patch ACDL immediately — captures events fired before MSE SDK assigns

    if (window.magentoStorefrontEvents) {
      attachSubscribers(window.magentoStorefrontEvents);
      return;
    }

    var _mse;
    try {
      Object.defineProperty(window, 'magentoStorefrontEvents', {
        configurable: true,
        enumerable: true,
        get: function () { return _mse; },
        set: function (val) {
          _mse = val;
          if (val && !val.__csdAttached) {
            attachSubscribers(val);
          }
        }
      });
    } catch (_) {
      fallbackDetection();
    }
  }

  function fallbackDetection() {
    var observer = new MutationObserver(function () {
      if (window.magentoStorefrontEvents && !window.magentoStorefrontEvents.__csdAttached) {
        attachSubscribers(window.magentoStorefrontEvents);
        observer.disconnect();
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });

    document.addEventListener('DOMContentLoaded', function () {
      if (window.magentoStorefrontEvents && !window.magentoStorefrontEvents.__csdAttached) {
        attachSubscribers(window.magentoStorefrontEvents);
      }
    });

    window.addEventListener('load', function () {
      if (!window.magentoStorefrontEvents) {
        send('SDK_NOT_FOUND', { timestamp: Date.now() });
      } else if (!window.magentoStorefrontEvents.__csdAttached) {
        attachSubscribers(window.magentoStorefrontEvents);
      }
    });
  }

  init();
}());
