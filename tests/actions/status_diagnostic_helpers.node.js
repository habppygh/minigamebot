'use strict';

/**
 * Phase 2B.3.6.2 - Reusable status diagnostic checks (Node 16 compatible, no dependencies).
 *
 * Fixes the Phase 2B.3.6 retry1 display bug where a PASS for `inFlight === null`
 * reported actual="present". The check result and the serialized `actual` value are
 * produced by the same function so they cannot disagree:
 *   - null      -> PASS, actual = null (JSON null)
 *   - undefined -> FAIL, actual = "undefined" (distinct from null)
 *   - object    -> FAIL, actual = { present: true, type: "object", ... }
 *
 * Historical retry1 evidence files are hash-frozen and intentionally not edited;
 * future device test scripts must import this helper instead of copying the old logic.
 */

function readProperty(status, key) {
  if (!status || typeof status !== 'object') return undefined;
  if (!Object.prototype.hasOwnProperty.call(status, key)) return undefined;
  return status[key];
}

function describePresence(value) {
  if (value === null) {
    return { actualType: 'null', present: false, actual: null };
  }
  if (value === undefined) {
    return { actualType: 'undefined', present: false, actual: 'undefined' };
  }
  if (Array.isArray(value)) {
    return {
      actualType: 'array',
      present: true,
      actual: { present: true, type: 'array', length: value.length }
    };
  }
  if (typeof value === 'object') {
    const summary = { present: true, type: 'object' };
    if (Object.prototype.hasOwnProperty.call(value, 'actionId')) {
      summary.actionId = value.actionId === undefined ? null : value.actionId;
    }
    if (Object.prototype.hasOwnProperty.call(value, 'kind')) {
      summary.kind = value.kind === undefined ? null : value.kind;
    }
    return { actualType: 'object', present: true, actual: summary };
  }
  return { actualType: typeof value, present: true, actual: value };
}

function buildNullCheck(checkName, value) {
  const described = describePresence(value);
  const isNull = value === null;
  // Invariant: result === PASS exactly when actualType === 'null' (and actual === null).
  const consistent = isNull === (described.actualType === 'null');
  return {
    check: checkName,
    result: (isNull && consistent) ? 'PASS' : 'FAIL',
    actual: described.actual,
    actualType: described.actualType
  };
}

function checkStatusInFlightNull(status) {
  return buildNullCheck('status_inFlight_null', readProperty(status, 'inFlight'));
}

function checkStatusLastActionNull(status) {
  return buildNullCheck('status_lastAction_null', readProperty(status, 'lastAction'));
}

module.exports = {
  readProperty: readProperty,
  describePresence: describePresence,
  buildNullCheck: buildNullCheck,
  checkStatusInFlightNull: checkStatusInFlightNull,
  checkStatusLastActionNull: checkStatusLastActionNull
};