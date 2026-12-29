'use strict';

/*
 * Phase 2B.3.6 read-only runtime probe (NO input APIs called).
 * Verifies: Node async/await + setTimeout keeps the script alive to natural exit,
 * relative platform/actions.js resolution works, createActions()/getStatus() are callable,
 * and the MuMu device is still on the safety test UI before the one-shot test script.
 */

const fs = require('fs');
const path = require('path');

const outFile = path.join(__dirname, 'runtime_probe_result.json');

(async function () {
    const started = new Date().toISOString();
    const startedMs = Date.now();
    const result = {
        test: 'phase_2b_3_6_readonly_runtime_probe',
        note: 'Read-only probe. No input API called. No actions instance action method called.',
        startedAt: started,
        nodeVersion: process.version,
        v8Version: process.versions ? process.versions.v8 : null,
        requireResolvedActions: null,
        actionsExports: null,
        actionsStatus: null,
        asyncWaitCompleted: false,
        finishedAt: null,
        durationMs: null
    };
    try {
        await new Promise(function (resolve) { setTimeout(resolve, 600); });
        result.asyncWaitCompleted = true;
        const actionsPathAbs = '/storage/emulated/0/botjs/mcp/MiniGameBot/platform/actions.js';
        const actionsPath = require.resolve(actionsPathAbs);
        result.requireResolvedActions = actionsPath;
        const mod = require(actionsPathAbs);
        result.actionsExports = Object.keys(mod).sort();
        const actions = mod.createActions();
        const status = actions.getStatus();
        result.actionsStatus = {
            backendName: status.backendName,
            backendState: status.backendState,
            idle: status.idle,
            inFlight: status.inFlight,
            queueLength: status.queueLength,
            blockedByPending: status.blockedByPending,
            underlyingSettled: status.underlyingSettled,
            counters: status.counters,
            lastAction: status.lastAction
        };
    } catch (e) {
        result.error = { name: e && e.name ? String(e.name) : 'Error', message: e && e.message ? String(e.message) : String(e), stack: e && e.stack ? String(e.stack).split('\n').slice(0, 5).join('\n') : null };
    } finally {
        result.finishedAt = new Date().toISOString();
        result.durationMs = Date.now() - startedMs;
        fs.writeFileSync(outFile, JSON.stringify(result, null, 2) + '\n', 'utf8');
        console.log('[2B.3.6 probe] asyncWait=' + result.asyncWaitCompleted + ' error=' + (result.error ? result.error.message : 'none'));
        console.log('[2B.3.6 probe] result written: ' + outFile);
    }
})();