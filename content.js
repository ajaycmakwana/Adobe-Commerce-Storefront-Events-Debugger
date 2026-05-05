(function () {
  'use strict';

  window.addEventListener('message', function (event) {
    if (event.source !== window) return;
    if (!event.data || event.data.source !== 'commerce-storefront-debugger') return;
    try {
      chrome.runtime.sendMessage(event.data);
    } catch (e) {
      // Extension context invalidated — page needs a hard reload after extension update
    }
  });
}());
