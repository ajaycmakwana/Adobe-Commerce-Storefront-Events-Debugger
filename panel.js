'use strict';

// ─── Theme ────────────────────────────────────────────────────────────────────

(function () {
  if (localStorage.getItem('csd-theme') === 'light') {
    document.body.classList.add('light-mode');
  }
}());

// ─── State ────────────────────────────────────────────────────────────────────

var schema = null;
var capturedEvents = [];        // { id, eventName, eventInfo, timestamp, url, validationResult }
var selectedEventName = null;
var selectedOccurrenceIdx = -1; // -1 = most recent
var collapsedGroups = {};       // groupKey → true if collapsed
var activeFilter = 'all';       // 'all' | 'fired' | 'issues'
var rawDataVisible = false;
var detectedSdkVersion = null;
var clearedAt = 0;              // epoch ms; processEvent drops any event with timestamp < this
var port = null;
var tabId = null;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function occurrencesOf(eventName) {
  return capturedEvents.filter(function (e) { return e.eventName === eventName; });
}

function resolvedOccurrence(eventName) {
  var occ = occurrencesOf(eventName);
  if (occ.length === 0) return null;
  if (selectedOccurrenceIdx === -1 || selectedOccurrenceIdx >= occ.length) {
    return occ[occ.length - 1];
  }
  return occ[selectedOccurrenceIdx];
}

function formatTime(ts) {
  var d = new Date(ts);
  return d.getHours().toString().padStart(2, '0') + ':' +
         d.getMinutes().toString().padStart(2, '0') + ':' +
         d.getSeconds().toString().padStart(2, '0') + '.' +
         d.getMilliseconds().toString().padStart(3, '0');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function highlightJson(json) {
  var escaped = escapeHtml(json);
  return escaped.replace(
    /(&quot;(?:[^&]|&(?!quot;))*?&quot;)(\s*:)?|(\b(?:true|false|null)\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
    function (match, str, colon, kw, num) {
      if (str && colon)  return '<span class="json-key">'    + str + '</span>' + colon;
      if (str)           return '<span class="json-str">'    + str + '</span>';
      if (kw)            return '<span class="json-kw">'     + kw  + '</span>';
      if (num !== undefined) return '<span class="json-num">' + num + '</span>';
      return match;
    }
  );
}

function eventMatchesFilter(eventName) {
  if (activeFilter === 'all') return true;
  var occ = occurrencesOf(eventName);
  if (activeFilter === 'fired') return occ.length > 0;
  if (activeFilter === 'issues') return occ.some(function (e) {
    return e.validationResult && e.validationResult.status === 'fail';
  });
  return true;
}

function overallStatus(eventName) {
  var occ = occurrencesOf(eventName);
  if (occ.length === 0) return 'not-fired';
  var hasFail = occ.some(function (e) { return e.validationResult && e.validationResult.status === 'fail'; });
  if (hasFail) return 'fail';
  return 'pass';
}

function statusLabel(status) {
  if (status === 'pass') return '✓ PASS';
  if (status === 'fail') return '✗ FAIL';
  if (status === 'warn') return '⚠ WARN';
  return status.toUpperCase();
}

function featureHealthIcon(status) {
  if (status === 'healthy')      return '✓';
  if (status === 'partial')      return '◑';
  if (status === 'broken')       return '✗';
  if (status === 'not-detected') return '○';
  return '○';
}

// ─── Connection & Init ────────────────────────────────────────────────────────

function connect() {
  try {
    port = chrome.runtime.connect({ name: 'devtools-panel' });
  } catch (e) {
    console.error('[CSD PANEL] connect failed:', e);
    setTimeout(connect, 2000);
    return;
  }

  port.onMessage.addListener(function (msg) {
    if (msg.type === 'EVENTS_CLEARED') {
      clearedAt = 0; // background has processed the clear; future events are welcome
      capturedEvents = [];
      selectedEventName = null;
      selectedOccurrenceIdx = -1;
      render();
    } else if (msg.type === 'TAB_RELOADED') {
      // Use the background's navigation timestamp as the cut-off.
      // Events with timestamp >= reloadedAt belong to the new page and must survive.
      // Events with timestamp <  reloadedAt are from the previous page and are dropped.
      clearedAt = msg.timestamp || Date.now();
      capturedEvents = capturedEvents.filter(function (e) { return e.timestamp >= clearedAt; });
      if (capturedEvents.length === 0) {
        selectedEventName = null;
        selectedOccurrenceIdx = -1;
      }
      rawDataVisible = false;
      detectedSdkVersion = null;
      setSDKStatus('detecting');
      setCurrentUrl('');
      render();
    } else if (msg.type === 'SPA_NAVIGATION') {
      setCurrentUrl(msg.url);
    } else if (msg.type === 'SDK_DETECTED') {
      detectedSdkVersion = msg.sdkVersion || null;
      setSDKStatus('detected');
      renderVersionWarning();
    } else if (msg.type === 'SDK_NOT_FOUND') {
      setSDKStatus('not-found');
    }
  });

  port.onDisconnect.addListener(function () {
    console.log('[CSD PANEL] port disconnected, reconnecting...');
    setTimeout(connect, 1000);
  });

  port.postMessage({ type: 'INIT', tabId: tabId });
}

function processEvent(event) {
  if (!schema) return;
  if (clearedAt && event.timestamp < clearedAt) return; // captured before last clear
  event.id = event.eventName + '_' + event.timestamp;
  event.validationResult = Validator.validateEvent(event.eventName, event.eventInfo, schema);
  capturedEvents.push(event);

  // Auto-select first event that arrives if nothing selected
  if (!selectedEventName) {
    selectedEventName = event.eventName;
    selectedOccurrenceIdx = -1;
  }
}

function rebuildFromStorage(stored) {
  var prevSelected = selectedEventName;
  capturedEvents = [];
  selectedEventName = null;
  stored.forEach(processEvent);
  if (prevSelected && occurrencesOf(prevSelected).length > 0) {
    selectedEventName = prevSelected;
  }
  render();
}

function exportEvents() {
  if (capturedEvents.length === 0) return;
  var payload = {
    exportedAt: new Date().toISOString(),
    schemaVersion: schema ? schema.version : 'unknown',
    url: document.getElementById('status-url') ? document.getElementById('status-url').textContent : '',
    totalEvents: capturedEvents.length,
    events: capturedEvents.map(function (e) {
      return {
        eventName:        e.eventName,
        timestamp:        e.timestamp,
        url:              e.url,
        eventInfo:        e.eventInfo,
        validationStatus: e.validationResult ? e.validationResult.status : 'unknown',
        issues:           e.validationResult ? (e.validationResult.contextResults || [])
          .filter(function (cr) { return cr.status === 'fail'; })
          .map(function (cr) { return { context: cr.key, issues: cr.issues }; }) : []
      };
    })
  };
  var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  var url  = URL.createObjectURL(blob);
  var a    = document.createElement('a');
  a.href     = url;
  a.download = 'csd-export-' + Date.now() + '.json';
  a.click();
  URL.revokeObjectURL(url);
}

function setCurrentUrl(url) {
  var el = document.getElementById('status-url');
  if (!el) return;
  if (!url) { el.textContent = ''; return; }
  try { el.textContent = new URL(url).pathname; } catch (_) { el.textContent = url; }
}

function renderVersionWarning() {
  var el = document.getElementById('sdk-version-warning');
  if (!el) return;
  if (detectedSdkVersion && schema && detectedSdkVersion !== schema.version) {
    el.textContent = '⚠ SDK version mismatch: page has v' + detectedSdkVersion +
                     ', schema expects v' + schema.version +
                     ' — some validation rules may be inaccurate.';
    el.style.display = '';
  } else {
    el.style.display = 'none';
  }
}

function setSDKStatus(state) {
  var el = document.getElementById('sdk-status');
  if (!el) return;
  el.className = 'sdk-badge ' + state;
  if (state === 'detected')  el.textContent = '● SDK detected';
  if (state === 'not-found') el.textContent = '○ SDK not found';
  if (state === 'detecting') el.textContent = 'Detecting SDK...';
}

// ─── Render: Header ───────────────────────────────────────────────────────────

function renderHeader() {
  var total = schema ? schema.sidebar_groups.reduce(function (n, g) { return n + g.events.length; }, 0) : 0;
  var fired = capturedEvents.length > 0
    ? new Set(capturedEvents.map(function (e) { return e.eventName; })).size
    : 0;
  var issues = capturedEvents.filter(function (e) {
    return e.validationResult && e.validationResult.status === 'fail';
  }).length;

  var firedEl = document.getElementById('stat-fired');
  var issuesEl = document.getElementById('stat-issues');

  if (firedEl) {
    firedEl.textContent = fired > 0 ? fired + ' / ' + total + ' events fired' : '';
  }

  if (issuesEl) {
    if (issues > 0) {
      issuesEl.textContent = issues + ' issue' + (issues !== 1 ? 's' : '');
      issuesEl.style.display = '';
    } else {
      issuesEl.textContent = '';
      issuesEl.style.display = 'none';
    }
  }
}

// ─── Render: Feature Health ───────────────────────────────────────────────────

function renderFeatureHealth() {
  var el = document.getElementById('feature-health');
  if (!el || !schema) return;

  var health = Validator.computeFeatureHealth(capturedEvents, schema);

  var html = Object.keys(health).map(function (key) {
    var h = health[key];
    var icon = featureHealthIcon(h.status);
    return '<div class="feature-pill ' + h.status + '" title="' + buildHealthTooltip(h) + '">' +
             '<span class="feature-status-icon">' + icon + '</span>' +
             '<span>' + escapeHtml(h.label) + '</span>' +
           '</div>';
  }).join('');

  el.innerHTML = html;
}

function buildHealthTooltip(h) {
  if (h.status === 'not-detected') return h.label + ': No events detected';
  if (h.status === 'healthy')      return h.label + ': All required events passing';
  if (h.status === 'broken')       return h.label + ': Failed events: ' + h.failedEvents.join(', ');
  if (h.status === 'partial')      return h.label + ': Missing events: ' + h.missingEvents.join(', ');
  return h.label;
}

// ─── Render: Sidebar ──────────────────────────────────────────────────────────

function renderSidebar() {
  var el = document.getElementById('sidebar');
  if (!el || !schema) return;

  // Sync filter button active state
  document.querySelectorAll('.filter-btn').forEach(function (btn) {
    btn.classList.toggle('active', btn.dataset.filter === activeFilter);
  });

  var html = schema.sidebar_groups.map(function (group) {
    var matchingEvents = group.events.filter(eventMatchesFilter);
    if (activeFilter !== 'all' && matchingEvents.length === 0) return '';

    var isCollapsed = collapsedGroups[group.key];
    var eventsToShow = isCollapsed ? [] : (activeFilter === 'all' ? group.events : matchingEvents);

    var groupHtml = '<div class="event-group">' +
      '<div class="group-header" data-group="' + group.key + '">' +
        '<span>' + escapeHtml(group.label) + '</span>' +
        '<span class="group-toggle">' + (isCollapsed ? '▶' : '▼') + '</span>' +
      '</div>';

    if (!isCollapsed) {
      groupHtml += '<div class="group-events">' +
        eventsToShow.map(function (eventName) {
          var occ = occurrencesOf(eventName);
          var status = overallStatus(eventName);
          var eventDef = schema.events[eventName];
          var label = eventDef ? eventDef.label : eventName;
          var isSelected = selectedEventName === eventName;
          var countHtml = occ.length > 0
            ? '<span class="event-count ' + status + '">' + occ.length + 'x</span>'
            : '';

          return '<div class="event-row ' + (isSelected ? 'selected' : '') + ' ' + status + '" data-event="' + eventName + '">' +
            '<div class="event-status-dot ' + status + '"></div>' +
            '<span class="event-label">' + escapeHtml(label) + '</span>' +
            countHtml +
          '</div>';
        }).join('') +
      '</div>';
    }

    return groupHtml + '</div>';
  }).join('');

  el.innerHTML = html;
}

// ─── Render: Schema Preview (event not yet fired) ────────────────────────────

function renderSchemaPreview(eventName) {
  var eventDef = schema.events[eventName] || {};
  var contexts = eventDef.contexts || {};

  var html =
    '<div class="detail-header">' +
      '<div class="detail-event-name">' +
        '<div class="detail-event-label">' + escapeHtml(eventDef.label || eventName) + '</div>' +
        '<div class="detail-event-string">' + escapeHtml(eventName) + '</div>' +
      '</div>' +
      '<span class="detail-status-badge not-fired">NOT FIRED</span>' +
    '</div>';

  if (eventDef.description) {
    html += '<div class="schema-description">' + escapeHtml(eventDef.description) + '</div>';
  }

  html += '<div class="detail-meta">';
  if (eventDef.features && eventDef.features.length) {
    html += '<span><span class="detail-meta-label">Features:</span> ' + escapeHtml(eventDef.features.join(', ')) + '</span>';
  }
  if (eventDef.transport && eventDef.transport.length) {
    html += '<span><span class="detail-meta-label">Transport:</span> ' + escapeHtml(eventDef.transport.join(', ')) + '</span>';
  }
  html += '</div>';

  var ctxKeys = Object.keys(contexts);
  if (ctxKeys.length > 0) {
    html += '<div class="contexts-section"><div class="section-title">Expected Contexts</div>';
    ctxKeys.forEach(function (ctxKey) {
      var config = contexts[ctxKey];
      var ctxSchema = (schema.contexts && schema.contexts[ctxKey]) || {};
      var fieldCount = ctxSchema.fields ? Object.keys(ctxSchema.fields).length : 0;
      html +=
        '<div class="context-card not-fired">' +
          '<div class="context-card-header">' +
            '<div class="context-card-label">' + escapeHtml(ctxSchema.label || ctxKey) + '</div>' +
            '<div class="context-card-status">' + (config.required ? 'Required' : 'Optional') + '</div>' +
          '</div>' +
          (fieldCount > 0
            ? '<div class="context-card-body" style="font-size:10px;color:var(--text-muted);">' + fieldCount + ' field' + (fieldCount !== 1 ? 's' : '') + ' validated</div>'
            : '') +
        '</div>';
    });
    html += '</div>';
  }

  return html;
}

// ─── Render: Detail ───────────────────────────────────────────────────────────

function renderDetail() {
  var emptyEl  = document.getElementById('empty-state');
  var detailEl = document.getElementById('detail-content');
  if (!emptyEl || !detailEl) return;

  if (!selectedEventName) {
    emptyEl.style.display = '';
    detailEl.style.display = 'none';
    return;
  }

  var occ = occurrencesOf(selectedEventName);
  if (occ.length === 0) {
    emptyEl.style.display = 'none';
    detailEl.style.display = '';
    detailEl.innerHTML = renderSchemaPreview(selectedEventName);
    return;
  }

  emptyEl.style.display = 'none';
  detailEl.style.display = '';

  var event = resolvedOccurrence(selectedEventName);
  var vr = event.validationResult || {};
  var eventDef = schema.events[selectedEventName] || {};
  var occIdx = selectedOccurrenceIdx === -1 ? occ.length - 1 : Math.min(selectedOccurrenceIdx, occ.length - 1);

  // Header
  var headerHtml =
    '<div class="detail-header">' +
      '<div class="detail-event-name">' +
        '<div class="detail-event-label">' + escapeHtml(eventDef.label || selectedEventName) + '</div>' +
        '<div class="detail-event-string">' + escapeHtml(selectedEventName) + '</div>' +
      '</div>' +
      '<span class="detail-status-badge ' + (vr.status || 'unknown') + '">' + statusLabel(vr.status || 'unknown') + '</span>' +
    '</div>';

  // Meta
  var metaHtml =
    '<div class="detail-meta">' +
      '<span><span class="detail-meta-label">Time:</span> ' + escapeHtml(formatTime(event.timestamp)) + '</span>' +
      (eventDef.features && eventDef.features.length
        ? '<span><span class="detail-meta-label">Features:</span> ' + escapeHtml(eventDef.features.join(', ')) + '</span>'
        : '') +
      (eventDef.transport && eventDef.transport.length
        ? '<span><span class="detail-meta-label">Transport:</span> ' + escapeHtml(eventDef.transport.join(', ')) + '</span>'
        : '') +
    '</div>' +
    '<div class="detail-url" title="' + escapeHtml(event.url) + '">' + escapeHtml(event.url) + '</div>';

  // Occurrence selector
  var occHtml = '';
  if (occ.length > 1) {
    var displayIdx = occIdx + 1;
    occHtml =
      '<div class="occurrence-selector">' +
        '<button class="occ-btn" id="occ-prev" ' + (occIdx === 0 ? 'disabled' : '') + '>◀</button>' +
        '<span class="occ-label">Occurrence ' + displayIdx + ' of ' + occ.length + '</span>' +
        '<span class="occ-time">' + escapeHtml(formatTime(occ[occIdx].timestamp)) + '</span>' +
        '<button class="occ-btn" id="occ-next" ' + (occIdx === occ.length - 1 ? 'disabled' : '') + '>▶</button>' +
      '</div>';
  }

  // Context cards
  var contextsHtml = '';
  if (vr.contextResults && vr.contextResults.length > 0) {
    contextsHtml =
      '<div class="contexts-section">' +
        '<div class="section-title">Context Validation</div>' +
        vr.contextResults.map(function (cr) { return renderContextCard(cr, event.eventInfo); }).join('') +
      '</div>';
  } else if (vr.known && Object.keys(eventDef.contexts || {}).length === 0) {
    contextsHtml =
      '<div class="contexts-section">' +
        '<div class="section-title">Context Validation</div>' +
        '<div style="font-size:11px;color:#666;padding:8px 0;">No context validation required for this event.</div>' +
      '</div>';
  }

  // Dashboard impact
  var impactHtml = '';
  if (vr.dashboardImpact && vr.dashboardImpact.length > 0) {
    impactHtml =
      '<div class="dashboard-impact-section">' +
        '<div class="impact-title">⚠ Dashboard Impact — these columns will have missing data</div>' +
        '<div class="impact-list">' +
          vr.dashboardImpact.map(function (d) {
            return '<span class="impact-tag">' + escapeHtml(d.feature) + ': ' + escapeHtml(d.dashboard) + '</span>';
          }).join('') +
        '</div>' +
      '</div>';
  }

  // Raw data
  var rawHtml =
    '<div class="raw-data-section">' +
      '<button class="raw-data-toggle" id="raw-toggle">' +
        '<span class="raw-data-arrow' + (rawDataVisible ? ' open' : '') + '">▶</span>' +
        'Raw Event Data' +
      '</button>' +
      '<pre class="raw-data-pre' + (rawDataVisible ? ' visible' : '') + '" id="raw-pre">' +
        highlightJson(JSON.stringify(event.eventInfo, null, 2)) +
      '</pre>' +
    '</div>';

  detailEl.innerHTML = headerHtml + metaHtml + occHtml + contextsHtml + impactHtml + rawHtml;
}

function flattenForDisplay(data, prefix, depth) {
  depth = depth || 0;
  var rows = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return rows;

  Object.keys(data).forEach(function (key) {
    var val = data[key];
    var path = prefix ? prefix + '.' + key : key;

    if (val === null || val === undefined) {
      rows.push({ path: path, displayValue: '—' });
    } else if (Array.isArray(val)) {
      rows.push({ path: path, displayValue: '[' + val.length + ' item' + (val.length !== 1 ? 's' : '') + ']' });
    } else if (typeof val === 'object') {
      if (depth < 1) {
        var nested = flattenForDisplay(val, path, depth + 1);
        if (nested.length > 0) {
          nested.forEach(function (r) { rows.push(r); });
        } else {
          rows.push({ path: path, displayValue: '{}' });
        }
      } else {
        rows.push({ path: path, displayValue: '{…}' });
      }
    } else {
      var str = String(val);
      rows.push({ path: path, displayValue: str.length > 55 ? str.slice(0, 52) + '…' : str });
    }
  });

  return rows;
}

function failedPathsFromIssues(issues) {
  var map = {};
  issues.forEach(function (issue) {
    var firstSpace = issue.indexOf(' ');
    if (firstSpace > 0) {
      var token = issue.slice(0, firstSpace);
      if (token !== 'Context') map[token] = issue;
    }
  });
  return map;
}

function renderContextCard(cr, eventInfo) {
  var contextData = eventInfo ? eventInfo[cr.key] : undefined;
  if (!contextData && cr.usedFallback && eventInfo) contextData = eventInfo[cr.usedFallback];

  var fallbackNote = cr.usedFallback
    ? ' <span class="context-fallback-note">(via ' + escapeHtml(cr.usedFallback) + ')</span>'
    : '';

  var bodyHtml = '';

  if (!cr.present || !contextData) {
    bodyHtml = '<ul class="context-issues-list">' +
      cr.issues.map(function (issue) {
        return '<li>' + escapeHtml(issue) + '</li>';
      }).join('') +
    '</ul>';
  } else {
    var failMap = failedPathsFromIssues(cr.issues);
    var rows = flattenForDisplay(contextData, '');

    // Append rows for required fields that are entirely absent from the data
    var presentPaths = {};
    rows.forEach(function (r) { presentPaths[r.path] = true; });
    Object.keys(failMap).forEach(function (path) {
      if (!presentPaths[path]) rows.push({ path: path, displayValue: '—' });
    });

    if (rows.length === 0) {
      bodyHtml = '<div class="context-pass-msg">All required fields present</div>';
    } else {
      bodyHtml = '<div class="ctx-field-table">' +
        rows.map(function (row) {
          var isFail = !!failMap[row.path];
          var rowClass = isFail ? ' fail' : (row.displayValue === '—' ? ' null-val' : '');
          var icon = isFail ? '<span class="ctx-row-icon">✗</span>' : '<span class="ctx-row-icon"></span>';
          var issueHtml = '';
          if (isFail) {
            var msg = failMap[row.path];
            if (msg.slice(0, row.path.length + 1) === row.path + ' ') msg = msg.slice(row.path.length + 1);
            issueHtml = '<div class="ctx-field-issue">' + escapeHtml(msg) + '</div>';
          }
          return '<div class="ctx-field-row' + rowClass + '">' +
            '<span class="ctx-field-path">' + escapeHtml(row.path) + '</span>' +
            '<span class="ctx-field-val">' + escapeHtml(row.displayValue) + '</span>' +
            icon +
          '</div>' + issueHtml;
        }).join('') +
      '</div>';
    }

    if (cr.usedFallback) {
      bodyHtml += '<div style="font-size:10px;color:#E68619;margin-top:6px;">Used fallback: ' + escapeHtml(cr.usedFallback) + '</div>';
    }
  }

  return '<div class="context-card ' + cr.status + '">' +
    '<div class="context-card-header" data-ctx="' + cr.key + '">' +
      '<div class="context-card-label">' + escapeHtml(cr.label) + fallbackNote + '</div>' +
      '<div class="context-card-status ' + cr.status + '">' +
        (cr.status === 'pass' ? '✓ Pass' : '✗ Fail') +
      '</div>' +
    '</div>' +
    '<div class="context-card-body">' + bodyHtml + '</div>' +
  '</div>';
}

// ─── Status Bar ───────────────────────────────────────────────────────────────

function renderStatusBar() {
  var schemaEl = document.getElementById('status-schema');
  var countEl  = document.getElementById('status-count');
  if (schemaEl && schema) {
    schemaEl.textContent = 'Schema: MSE SDK v' + schema.version;
  }
  if (countEl) {
    countEl.textContent = capturedEvents.length + ' event' + (capturedEvents.length !== 1 ? 's' : '') + ' captured';
  }
}

// ─── Master Render ────────────────────────────────────────────────────────────

function render() {
  renderHeader();
  renderFeatureHealth();
  renderSidebar();
  renderDetail();
  renderStatusBar();
  attachInteractionListeners();
}

// ─── Interaction Listeners ────────────────────────────────────────────────────

function attachInteractionListeners() {
  // Filter buttons
  document.querySelectorAll('.filter-btn').forEach(function (btn) {
    btn.onclick = function () {
      activeFilter = btn.dataset.filter;
      renderSidebar();
      attachInteractionListeners();
    };
  });

  // Theme toggle
  var themeBtn = document.getElementById('btn-theme');
  if (themeBtn) {
    themeBtn.onclick = function () {
      var isLight = document.body.classList.toggle('light-mode');
      themeBtn.textContent = isLight ? '◑' : '☀';
      localStorage.setItem('csd-theme', isLight ? 'light' : 'dark');
    };
    themeBtn.textContent = document.body.classList.contains('light-mode') ? '◑' : '☀';
  }

  // Export button
  var exportBtn = document.getElementById('btn-export');
  if (exportBtn) {
    exportBtn.disabled = capturedEvents.length === 0;
    exportBtn.onclick = exportEvents;
  }

  // Clear button
  var clearBtn = document.getElementById('btn-clear');
  if (clearBtn) {
    clearBtn.onclick = function () {
      clearedAt = Date.now();
      capturedEvents = [];
      selectedEventName = null;
      selectedOccurrenceIdx = -1;
      rawDataVisible = false;
      activeFilter = 'all';
      if (tabId) chrome.storage.local.set({ ['tab_events_' + tabId]: [] });
      if (port) port.postMessage({ type: 'CLEAR_EVENTS' });
      render();
    };
  }

  // Sidebar: group collapse/expand
  document.querySelectorAll('.group-header').forEach(function (el) {
    el.onclick = function () {
      var key = el.dataset.group;
      collapsedGroups[key] = !collapsedGroups[key];
      renderSidebar();
      attachInteractionListeners();
    };
  });

  // Sidebar: event row selection (fired and unfired — unfired shows schema preview)
  document.querySelectorAll('.event-row').forEach(function (el) {
    el.onclick = function () {
      var name = el.dataset.event;
      if (name) {
        selectedEventName = name;
        selectedOccurrenceIdx = -1;
        rawDataVisible = false;
        render();
      }
    };
  });

  // Occurrence navigation
  var prevBtn = document.getElementById('occ-prev');
  var nextBtn = document.getElementById('occ-next');

  if (prevBtn) {
    prevBtn.onclick = function () {
      var occ = occurrencesOf(selectedEventName);
      var current = selectedOccurrenceIdx === -1 ? occ.length - 1 : selectedOccurrenceIdx;
      if (current > 0) {
        selectedOccurrenceIdx = current - 1;
        renderDetail();
        attachInteractionListeners();
      }
    };
  }

  if (nextBtn) {
    nextBtn.onclick = function () {
      var occ = occurrencesOf(selectedEventName);
      var current = selectedOccurrenceIdx === -1 ? occ.length - 1 : selectedOccurrenceIdx;
      if (current < occ.length - 1) {
        selectedOccurrenceIdx = current + 1 === occ.length - 1 ? -1 : current + 1;
        renderDetail();
        attachInteractionListeners();
      }
    };
  }

  // Raw data toggle
  var rawToggle = document.getElementById('raw-toggle');
  var rawPre    = document.getElementById('raw-pre');
  if (rawToggle && rawPre) {
    rawToggle.onclick = function () {
      rawDataVisible = !rawDataVisible;
      rawPre.classList.toggle('visible', rawDataVisible);
      var arrow = rawToggle.querySelector('.raw-data-arrow');
      if (arrow) arrow.classList.toggle('open', rawDataVisible);
    };
  }
}

// ─── Boot ─────────────────────────────────────────────────────────────────────

function readLocalStorage() {
  if (!schema || !tabId) return;
  var eventsKey   = 'tab_events_' + tabId;
  var sdkKey      = 'sdk_status_' + tabId;
  var versionKey  = 'sdk_version_' + tabId;
  chrome.storage.local.get([eventsKey, sdkKey, versionKey], function (result) {
    if (chrome.runtime.lastError) return;
    rebuildFromStorage(result[eventsKey] || []);
    if (result[sdkKey]) setSDKStatus(result[sdkKey]);
    if (result[versionKey]) {
      detectedSdkVersion = result[versionKey];
      renderVersionWarning();
    }
  });
}

fetch(chrome.runtime.getURL('schema.json'))
  .then(function (r) { return r.json(); })
  .then(function (s) {
    schema = s;
    tabId = chrome.devtools.inspectedWindow.tabId;

    render();

    // Primary: watch chrome.storage.local for event and SDK status writes by the background
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local') return;
      var eventsKey  = 'tab_events_' + tabId;
      var sdkKey     = 'sdk_status_' + tabId;
      var versionKey = 'sdk_version_' + tabId;
      if (changes[eventsKey]) rebuildFromStorage(changes[eventsKey].newValue || []);
      if (changes[sdkKey] && changes[sdkKey].newValue) setSDKStatus(changes[sdkKey].newValue);
      if (changes[versionKey]) {
        detectedSdkVersion = changes[versionKey].newValue || null;
        renderVersionWarning();
      }
    });

    // Load events already stored before panel opened
    readLocalStorage();

    // Show current page URL in status bar
    chrome.devtools.inspectedWindow.eval('location.href', function (result, err) {
      if (!err && result) setCurrentUrl(result);
    });

    // Port for SDK status signals (best effort)
    connect();
  })
  .catch(function (err) {
    console.error('[Commerce Storefront Debugger] Failed to load schema.json:', err);
  });
