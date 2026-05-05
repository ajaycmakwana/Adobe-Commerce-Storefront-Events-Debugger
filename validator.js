'use strict';

// ─── Field Validation ────────────────────────────────────────────────────────

function validateFields(data, fieldSchema, path) {
  path = path || '';
  var issues = [];

  if (!fieldSchema || typeof fieldSchema !== 'object') return issues;

  Object.keys(fieldSchema).forEach(function (key) {
    var def = fieldSchema[key];
    var val = data ? data[key] : undefined;
    var fullKey = path ? path + '.' + key : key;

    // Required check
    if (def.required) {
      if (val === null || val === undefined || val === '') {
        issues.push(fullKey + ' is required but missing');
        return; // skip further checks for this field
      }
    }

    if (val === null || val === undefined) return; // optional and absent — skip

    // Type check
    if (def.type === 'string' && typeof val !== 'string') {
      issues.push(fullKey + ' must be a string (got ' + typeof val + ')');
      return;
    }
    if (def.type === 'number' && typeof val !== 'number') {
      issues.push(fullKey + ' must be a number (got ' + typeof val + ')');
      return;
    }

    // Enum check
    if (def.enum && !def.enum.includes(val)) {
      issues.push(fullKey + ' must be one of: ' + def.enum.join(', ') + ' (got: "' + val + '")');
    }

    // Array checks
    if (def.type === 'array') {
      if (!Array.isArray(val)) {
        issues.push(fullKey + ' must be an array');
        return;
      }
      if (def.minLength && val.length < def.minLength) {
        issues.push(fullKey + ' must not be empty');
        return;
      }
      if (def.items && val.length > 0) {
        val.forEach(function (item, i) {
          var nested = validateFields(item, def.items, fullKey + '[' + i + ']');
          nested.forEach(function (issue) { issues.push(issue); });
        });
      }
    }

    // Object checks
    if (def.type === 'object' && def.fields) {
      if (typeof val !== 'object' || Array.isArray(val)) {
        issues.push(fullKey + ' must be an object');
        return;
      }
      var nested = validateFields(val, def.fields, fullKey);
      nested.forEach(function (issue) { issues.push(issue); });
    }
  });

  return issues;
}

// ─── Context Validation ───────────────────────────────────────────────────────

function validateContext(contextKey, data, contextSchema) {
  var label = (contextSchema && contextSchema.label) || contextKey;

  if (!data) {
    return { key: contextKey, label: label, present: false, status: 'fail', issues: ['Context is missing'] };
  }

  var issues = validateFields(data, (contextSchema && contextSchema.fields) || {});

  return {
    key: contextKey,
    label: label,
    present: true,
    status: issues.length > 0 ? 'fail' : 'pass',
    issues: issues
  };
}

// ─── Dashboard Impact ─────────────────────────────────────────────────────────

function computeDashboardImpact(eventName, hasFailed, schema) {
  var impacts = [];
  var features = schema.features || {};

  Object.keys(features).forEach(function (featureKey) {
    var feature = features[featureKey];
    var dashboards = feature.dashboards || {};

    Object.keys(dashboards).forEach(function (dashKey) {
      var dash = dashboards[dashKey];
      if (dash.requiredEvents && dash.requiredEvents.indexOf(eventName) !== -1 && hasFailed) {
        impacts.push({ feature: feature.label, dashboard: dash.label });
      }
    });
  });

  return impacts;
}

// ─── Event Validation ─────────────────────────────────────────────────────────

function validateEvent(eventName, eventInfo, schema) {
  var eventDef = schema.events[eventName];

  if (!eventDef) {
    return { eventName: eventName, known: false, status: 'unknown', contextResults: [], dashboardImpact: [] };
  }

  var contextResults = [];
  var hasFailures = false;
  var contexts = eventDef.contexts || {};

  Object.keys(contexts).forEach(function (contextKey) {
    var contextConfig = contexts[contextKey];
    var contextSchema = schema.contexts[contextKey];
    var data = eventInfo ? eventInfo[contextKey] : undefined;

    // Fallback handling
    if (!data && contextConfig.fallback) {
      var fallbackData = eventInfo ? eventInfo[contextConfig.fallback] : undefined;
      if (fallbackData) {
        var fallbackSchema = schema.contexts[contextConfig.fallback] || contextSchema;
        var fallbackResult = validateContext(contextKey, fallbackData, fallbackSchema);
        fallbackResult.usedFallback = contextConfig.fallback;
        contextResults.push(fallbackResult);
        if (fallbackResult.status === 'fail') hasFailures = true;
        return;
      }
      if (contextConfig.required) {
        contextResults.push({
          key: contextKey,
          label: (contextSchema && contextSchema.label) || contextKey,
          present: false,
          status: 'fail',
          issues: ['Context missing — also checked ' + contextConfig.fallback + ' as fallback']
        });
        hasFailures = true;
        return;
      }
    }

    // Optional context not present
    if (!contextConfig.required && !data) return;

    var result = validateContext(contextKey, data, contextSchema);
    contextResults.push(result);
    if (result.status === 'fail') hasFailures = true;
  });

  var status = hasFailures ? 'fail' : 'pass';

  return {
    eventName: eventName,
    known: true,
    status: status,
    contextResults: contextResults,
    dashboardImpact: computeDashboardImpact(eventName, hasFailures, schema)
  };
}

// ─── Feature Health ───────────────────────────────────────────────────────────

function computeFeatureHealth(capturedEvents, schema) {
  var health = {};
  var features = schema.features || {};

  Object.keys(features).forEach(function (featureKey) {
    var feature = features[featureKey];
    var required = feature.events || [];
    var firedNames = capturedEvents.map(function (e) { return e.eventName; });
    var firedSet = {};
    firedNames.forEach(function (n) { firedSet[n] = true; });

    var firedEvents = required.filter(function (e) { return firedSet[e]; });
    var missingEvents = required.filter(function (e) { return !firedSet[e]; });
    var failedEvents = capturedEvents
      .filter(function (e) {
        return required.indexOf(e.eventName) !== -1 &&
               e.validationResult &&
               e.validationResult.status === 'fail';
      })
      .map(function (e) { return e.eventName; });

    var status;
    if (firedEvents.length === 0) {
      status = 'not-detected';
    } else if (failedEvents.length > 0) {
      status = 'broken';
    } else if (missingEvents.length > 0) {
      status = 'partial';
    } else {
      status = 'healthy';
    }

    health[featureKey] = {
      label: feature.label,
      status: status,
      firedEvents: firedEvents,
      missingEvents: missingEvents,
      failedEvents: failedEvents
    };
  });

  return health;
}

// ─── Exports ──────────────────────────────────────────────────────────────────

var Validator = {
  validateEvent: validateEvent,
  validateContext: validateContext,
  validateFields: validateFields,
  computeFeatureHealth: computeFeatureHealth,
  computeDashboardImpact: computeDashboardImpact
};

if (typeof module !== 'undefined') module.exports = Validator;
