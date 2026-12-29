#!/usr/bin/env python3
"""Phase 2B.3.7 static-only audit of Bot.js 1.0.4 alternative input backends.

This script reads the locally available APK copy and repository files only.
It never calls Bot.js, ADB, MCP, accessibility, shell, or any device API.
No APK/DEX/JS binary is copied into the repository; only audit metadata and
short instruction/line references are written to the result JSON.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import logging
import os
import re
import subprocess
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from loguru import logger

logger.remove()
logging.disable(logging.CRITICAL)

from androguard.core.apk import APK  # noqa: E402
from androguard.core.dex import DEX  # noqa: E402

PHASE = "Phase 2B.3.7"
BASELINE_COMMIT = "71c8950d2815395569f8e259811049aaf87e296e"
SCRIPT_VERSION = "1.0.0"

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_APK = Path(r"D:\botjs\audit\org.botjs.app-1.0.4-base.apk")
DEFAULT_IDENTITY = REPO_ROOT / "tests" / "actions_api_audit" / "evidence" / "run1" / "apk_identity.json"
DEFAULT_OUT = REPO_ROOT / "tests" / "actions" / "backend_audit" / "results" / "phase_2b_3_7_static_audit.json"

SOURCE_ENTRIES = [
    "assets/v8/built_in_modules/accessibility.js",
    "assets/v8/built_in_modules/shell.js",
    "assets/v8/built_in_modules/root_automator.js",
    "assets/v8/built_in_modules/ui_object.js",
    "assets/v8/built_in_modules/lazy_ui_object.js",
    "assets/v8/built_in_modules/ui_selector.js",
    "assets/v8/built_in_modules/device.js",
    "assets/flutter_assets/assets/project_templates/nodejs_empty/node_modules/@autojs/types-pro9/libautojs9.d.ts",
    "assets/sample/English/Node.js/root-automator2.js",
    "assets/sample/English/Node.js/shell.js",
    "assets/sample/English/Node.js/Accessibility/click_swipe.js",
]

KEY_DESCRIPTORS_TOP = [
    "Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;",
    "Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper$a;",
    "Lorg/autojs/autojspro/v8/api/accessibility/GestureResultCallback;",
    "Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals;",
    "Lcom/stardust/view/accessibility/AccessibilityService;",
    "Lcom/stardust/autojs/core/inputevent/RootAutomator2;",
    "Lcom/stardust/autojs/core/inputevent/RootAutomator2$Companion;",
    "Lcom/stardust/autojs/shell/RootAutomator2Server;",
    "Lcom/stardust/autojs/shell/RootAutomator2Server$a;",
    "Lcom/stardust/autojs/core/shell/ShizukuShell;",
    "Lcom/stardust/autojs/core/shell/ShizukuShell$Companion;",
]

KEY_DESCRIPTORS_TEMPLATE = KEY_DESCRIPTORS_TOP + [
    "Lcom/stardust/autojs/core/inputevent/RootAutomator2$readOutput$1;",
    "Lcom/stardust/autojs/core/inputevent/RootAutomator2$waitForResult$1;",
    "Lcom/stardust/autojs/core/inputevent/RootAutomator$SimpleProcessShell;",
]

# Classes whose selected method bodies are summarized instruction-by-instruction.
DETAIL_CLASSES: Dict[str, List[str]] = {
    "Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;": ["create"],
    "Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper$a;": ["invokeSuspend"],
    "Lorg/autojs/autojspro/v8/api/accessibility/GestureResultCallback;": ["onCompleted", "onCancelled"],
    "Lcom/stardust/autojs/shell/RootAutomator2Server;": ["main"],
    "Lcom/stardust/autojs/shell/RootAutomator2Server$a;": ["<init>", "a", "b"],
    "Lcom/stardust/autojs/core/inputevent/RootAutomator2;": ["<init>", "press", "swipe", "exit", "touchUp"],
    "Lcom/stardust/autojs/core/shell/ShizukuShell;": ["<init>", "init", "exec"],
    "Lcom/stardust/autojs/core/shell/ShizukuShell$Companion;": ["exec", "execCommand", "checkPermission"],
}


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def line_of(text: str, needle: str, start_line: int = 1) -> Optional[int]:
    idx = text.find(needle)
    if idx < 0:
        return None
    return text.count("\n", 0, idx) + 1


def snippet(text: str, needle: str, radius: int = 0) -> Dict[str, Any]:
    lines = text.splitlines()
    ln = line_of(text, needle)
    if ln is None:
        return {"found": False, "needle": needle}
    first = max(1, ln - radius)
    last = min(len(lines), ln + radius)
    return {
        "found": True,
        "needle": needle,
        "line": ln,
        "excerpt": "\n".join("%d: %s" % (i, lines[i - 1].strip()) for i in range(first, last + 1)),
    }


def check_found(text: str, needle: str, radius: int = 0) -> Dict[str, Any]:
    s = snippet(text, needle, radius)
    s["status"] = "PASS" if s["found"] else "FAIL"
    return s


def read_identity(path: Path) -> Dict[str, Any]:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def git_head(repo: Path) -> Optional[str]:
    try:
        out = subprocess.check_output(
            ["git", "-C", str(repo), "rev-parse", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        return out
    except Exception:
        return None


def extract_manifest_summary(apk: APK) -> Dict[str, Any]:
    perms = sorted(apk.get_permissions())
    relevant = [
        p
        for p in perms
        if any(
            k in p.lower()
            for k in ("accessibility", "inject_events", "input_device", "shizuku", "superuser", "root")
        )
    ]
    providers = sorted(apk.get_providers())
    services = sorted(apk.get_services())
    return {
        "package": apk.get_package(),
        "version_name": apk.get_androidversion_name(),
        "version_code": apk.get_androidversion_code(),
        "min_sdk": apk.get_min_sdk_version(),
        "target_sdk": apk.get_target_sdk_version(),
        "permissions_total": len(perms),
        "relevant_permissions": relevant,
        "shizuku_provider_declared": "rikka.shizuku.ShizukuProvider" in providers,
        "shizuku_api_permission_declared": "moe.shizuku.manager.permission.API_V23" in perms,
        "bind_accessibility_permission_declared": "android.permission.BIND_ACCESSIBILITY_SERVICE" in perms,
        "inject_events_permission_declared": "android.permission.INJECT_EVENTS" in perms,
        "root_related_permissions": [p for p in perms if "root" in p.lower() or "superuser" in p.lower()],
        "services_matching_accessibility_or_input": [
            s for s in services if any(k in s.lower() for k in ("accessibility", "input", "shizuku"))
        ],
        "providers_matching_shizuku": [p for p in providers if "shizuku" in p.lower()],
    }


def scan_dex(
    dex_data: bytes,
    dex_name: str,
    target_descriptors: Iterable[str],
    detail_classes: Dict[str, List[str]],
    capture_dex_classes: int = 0,
) -> Dict[str, Any]:
    """Return only matching class/method evidence for one plaintext DEX."""
    targets = set(target_descriptors)
    detail = {}
    for cls_name, methods in detail_classes.items():
        for m in methods:
            detail[(cls_name, m)] = True
    dex = DEX(dex_data)
    matches: Dict[str, Any] = {}
    dispatch_gesture_defs: List[Dict[str, Any]] = []
    total_classes = 0
    for cls in dex.get_classes():
        total_classes += 1
        cn = cls.get_name()
        wanted = cn in targets
        # Capture any class that explicitly defines dispatchGesture (to rule out/confirm overrides).
        methods_iter = list(cls.get_methods())
        for m in methods_iter:
            if m.get_name() == "dispatchGesture":
                dispatch_gesture_defs.append(
                    {
                        "class": cn,
                        "method": m.get_name(),
                        "descriptor": m.get_descriptor(),
                        "access_flags": m.get_access_flags_string(),
                    }
                )
        if not wanted:
            continue
        methods_out = []
        for m in methods_iter:
            mname = m.get_name()
            mdesc = m.get_descriptor()
            code = m.get_code()
            insns = list(code.get_bc().get_instructions()) if code else []
            entry: Dict[str, Any] = {
                "name": mname,
                "descriptor": mdesc,
                "access_flags": m.get_access_flags_string(),
                "instruction_count": len(insns),
            }
            if (cn, mname) in detail:
                insn_outputs = [i.get_output() for i in insns]
                entry["instructions"] = [
                    {"index": idx, "opcode": i.get_name(), "output": i.get_output()}
                    for idx, i in enumerate(insns)
                ]
                entry["instruction_text_joined"] = "\n".join(insn_outputs)
            methods_out.append(entry)
        matches[cn] = {
            "superclass": cls.get_superclassname(),
            "interfaces": sorted(cls.get_interfaces()),
            "methods": methods_out,
        }
    return {
        "dex": dex_name,
        "total_classes": total_classes,
        "matched_classes": matches,
        "dispatchGesture_method_definitions": dispatch_gesture_defs,
    }


def method_by_name(scan: Dict[str, Any], cls: str, name: str, descriptor_contains: str = "") -> Optional[Dict[str, Any]]:
    c = scan.get("matched_classes", {}).get(cls)
    if not c:
        return None
    for m in c.get("methods", []):
        if m["name"] == name and (not descriptor_contains or descriptor_contains in m["descriptor"]):
            return m
    return None


def method_has(scan: Dict[str, Any], cls: str, method: str, needles: Iterable[str], desc_part: str = "") -> Dict[str, Any]:
    m = method_by_name(scan, cls, method, desc_part)
    if not m:
        return {
            "class": cls,
            "method": method,
            "found": False,
            "checks": {n: False for n in needles},
        }
    text = m.get("instruction_text_joined", "")
    checks = {n: (n in text) for n in needles}
    return {
        "class": cls,
        "method": method,
        "descriptor": m.get("descriptor"),
        "found": True,
        "instruction_count": m.get("instruction_count"),
        "checks": checks,
        "all_present": all(checks.values()),
    }


def load_root_record(repo: Path) -> Dict[str, Any]:
    p = repo / "logs" / "last-startup.json"
    if not p.exists():
        return {"available": False, "note": "logs/last-startup.json not found"}
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except Exception as e:
        return {"available": False, "error": str(e)}
    caps = data.get("capabilities") if isinstance(data, dict) else None
    cap_items = caps.get("capabilities") if isinstance(caps, dict) else None
    if isinstance(cap_items, dict):
        root = cap_items.get("root")
        shell = {"root_shell_exec": cap_items.get("shell_exec"), "module_shell": cap_items.get("module_shell")}
    else:
        root = caps.get("root") if isinstance(caps, dict) else None
        shell = caps.get("shell") if isinstance(caps, dict) else None
    return {
        "available": True,
        "source": "logs/last-startup.json",
        "started_at": data.get("startedAt"),
        "historical_only_not_current_probe": True,
        "root": root,
        "shell": shell,
        "note": "Historical Phase 1 read-only capability record; not a Phase 2B.3.7 live probe.",
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", default=str(DEFAULT_APK))
    parser.add_argument("--identity", default=str(DEFAULT_IDENTITY))
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    parser.add_argument("--scan-top-dex", action="store_true", default=True)
    args = parser.parse_args()

    apk_path = Path(args.apk)
    identity_path = Path(args.identity)
    out_path = Path(args.out)
    if not apk_path.exists():
        print("APK not found: %s" % apk_path, file=sys.stderr)
        return 2
    if not identity_path.exists():
        print("Identity file not found: %s" % identity_path, file=sys.stderr)
        return 2

    identity = read_identity(identity_path)
    apk_sha = sha256_file(apk_path)
    apk_size = apk_path.stat().st_size
    checks: List[Dict[str, Any]] = []

    def add_check(cid: str, status: str, detail: Any = None) -> None:
        checks.append({"id": cid, "status": status, "detail": detail})

    add_check(
        "apk_identity_sha256_matches_history",
        "PASS" if apk_sha == identity.get("sha256") else "FAIL",
        {"computed": apk_sha, "historical": identity.get("sha256"), "size_bytes_computed": apk_size, "size_bytes_history": identity.get("size_bytes")},
    )

    z = zipfile.ZipFile(apk_path)
    apk_obj = APK(str(apk_path))
    manifest = extract_manifest_summary(apk_obj)

    template_bytes = z.read("assets/template/template.apk")
    template_sha = sha256_bytes(template_bytes)
    template_zip = zipfile.ZipFile(io.BytesIO(template_bytes))
    template_apk = APK(template_bytes, raw=True)
    template_meta = {
        "entry": "assets/template/template.apk",
        "size_bytes": len(template_bytes),
        "sha256": template_sha,
        "package": template_apk.get_package(),
        "version_name": template_apk.get_androidversion_name(),
        "version_code": template_apk.get_androidversion_code(),
        "dex_entries": [n for n in template_zip.namelist() if n.endswith(".dex")],
    }

    # Source inventory and excerpts.
    source_files: Dict[str, Any] = {}
    texts: Dict[str, str] = {}
    for entry in SOURCE_ENTRIES:
        try:
            data = z.read(entry)
        except KeyError:
            source_files[entry] = {"present": False}
            continue
        texts[entry] = data.decode("utf-8", errors="replace")
        source_files[entry] = {
            "present": True,
            "size_bytes": len(data),
            "sha256": sha256_bytes(data),
            "lines": texts[entry].count("\n") + 1,
        }

    acc = texts["assets/v8/built_in_modules/accessibility.js"]
    shell = texts["assets/v8/built_in_modules/shell.js"]
    ra = texts["assets/v8/built_in_modules/root_automator.js"]
    lazy_ui = texts["assets/v8/built_in_modules/lazy_ui_object.js"]
    ui_object = texts["assets/v8/built_in_modules/ui_object.js"]
    ui_selector = texts["assets/v8/built_in_modules/ui_selector.js"]
    dts = texts[
        "assets/flutter_assets/assets/project_templates/nodejs_empty/node_modules/@autojs/types-pro9/libautojs9.d.ts"
    ]
    sample_ra = texts["assets/sample/English/Node.js/root-automator2.js"]

    # A/B: accessibility click + gesture API
    js_accessibility = {
        "tab_timeout": check_found(acc, "const TAB_TIMEOUT = android.view.ViewConfiguration.getTapTimeout() + 50"),
        "click": check_found(acc, "function click(x, y)", 3),
        "click_calls_press": check_found(acc, "return yield press(x, y, TAB_TIMEOUT);"),
        "press": check_found(acc, "function press(x, y, duration)", 3),
        "press_calls_performGesture": check_found(acc, "return yield performGesture([{ x, y }], duration);"),
        "performGesture": check_found(acc, "function performGesture(points, duration, delay = 0)", 3),
        "performGesture_calls_performGestures": check_found(acc, "return yield performGestures([new StrokeDescription(points, duration, delay)]);"),
        "performGestures": check_found(acc, "function performGestures(gestures)", 25),
        "dispatchGesture": check_found(acc, "const succeed = service.dispatchGesture(gestureDescription, new classes.GestureResultCallback({"),
        "onCompleted_resolve_true": check_found(acc, "onCompleted: function () {", 2),
        "onCancelled_resolve_false": check_found(acc, "onCancelled: function () {", 2),
        "dispatch_false_resolves_false": check_found(acc, "if (!succeed) {", 2),
        "stroke_path_moveTo": check_found(acc, "path.moveTo(this.points[0].x, this.points[0].y);"),
        "stroke_path_lineTo": check_found(acc, "path.lineTo(point.x, point.y);"),
        "stroke_toAndroid": check_found(acc, "return new android.accessibilityservice.GestureDescription.StrokeDescription(path, this.delay, this.duration);"),
        "service_getter": check_found(acc, "return accessibilityGlobals.getService();"),
        "requiresService": check_found(acc, "requiresService(message = 'accessibility service is not enabled')", 5),
        "windows_getter": check_found(acc, "return (_a = (0, java_utils_1.javaListToArray)(service.getWindows()))", 2),
        "clickText": check_found(acc, "function clickText(text, index = 0)", 8),
        "clickUiObject": check_found(acc, "function clickUiObject(obj)", 18),
        "ui_selector_default_provider": check_found(acc, "ui_selector_1.UiSelector.defaultUiObjectProvider = () => {", 5),
        "stroke_class": check_found(acc, "class StrokeDescription", 3),
        "has_performAction_in_accessibility_js": "performAction" in acc,
        "has_ACTION_CLICK_in_accessibility_js": "ACTION_CLICK" in acc,
        "has_reject_in_performGestures_js": bool(re.search(r"reject", acc)),
    }
    add_check(
        "accessibility_js_click_chain",
        "PASS"
        if all(
            js_accessibility[k]["status"] == "PASS"
            for k in (
                "click",
                "click_calls_press",
                "press_calls_performGesture",
                "performGesture_calls_performGestures",
                "performGestures",
                "dispatchGesture",
                "onCompleted_resolve_true",
                "onCancelled_resolve_false",
                "dispatch_false_resolves_false",
                "stroke_path_moveTo",
                "stroke_path_lineTo",
                "stroke_toAndroid",
            )
        )
        and not js_accessibility["has_performAction_in_accessibility_js"]
        and not js_accessibility["has_ACTION_CLICK_in_accessibility_js"]
        else "FAIL",
        {
            "click_chain_confirmed": True,
            "performAction_absent_in_accessibility_js": not js_accessibility["has_performAction_in_accessibility_js"],
            "ACTION_CLICK_absent_in_accessibility_js": not js_accessibility["has_ACTION_CLICK_in_accessibility_js"],
            "reject_string_present_elsewhere_in_accessibility_js": js_accessibility["has_reject_in_performGestures_js"],
        },
    )

    # C: root_automator2 JS layer
    js_root = {
        "createRootAutomator2": check_found(ra, "function createRootAutomator2(options)", 10),
        "computeOptions": check_found(ra, "function computeOptions(options)", 10),
        "default_sh_to_su": check_found(ra, "if (!adb && cmd === 'sh') {", 4),
        "helper_create": check_found(ra, "const ra = yield classes.RootAutomator2Helper.create(new classes.ShellOptions(cmd, adb));"),
        "impl_callback_code_zero_resolve": check_found(ra, "if (code === 0) {", 6),
        "impl_pending_actions": check_found(ra, "const deferred = new lang_1.Deferred();", 6),
        "tap_timeout_5ms": check_found(ra, "const TAP_TIMEOUT = 5;", 1),
        "tap_calls_press": check_found(ra, "return this.press(x, y, TAP_TIMEOUT);"),
        "touchDown": check_found(ra, "touchDown(x, y, id) {", 8),
        "touchUp_bypass": check_found(ra, "return this.javaObject.touchUp();", 3),
        "touchMove": check_found(ra, "touchMove(x, y, id) {", 8),
        "flush": check_found(ra, "flush() {", 8),
        "exit": check_found(ra, "exit(forced) {", 14),
        "pendingActionIds": check_found(ra, "this.pendingActions.set(id, deferred);", 3),
        "dts_createRootAutomator2": check_found(dts, "export function createRootAutomator2(options?: ShellOptions): Promise<RootAutomator2>;"),
        "dts_root_automator2_iface": check_found(dts, "export interface RootAutomator2 {", 36),
        "dts_shell_options_iface": check_found(dts, "export interface ShellOptions {", 45),
        "sample_root_automator2": check_found(sample_ra, "const { createRootAutomator2 } = require('root_automator');", 5),
        "has_timeout_in_root_automator_js": bool(re.search(r"timeout|Timeout", ra)),
        "has_cancel_in_root_automator_js": bool(re.search(r"cancel|Cancel", ra)),
    }
    add_check(
        "root_automator2_js_chain",
        "PASS"
        if all(
            js_root[k]["status"] == "PASS"
            for k in (
                "createRootAutomator2",
                "default_sh_to_su",
                "helper_create",
                "impl_callback_code_zero_resolve",
                "impl_pending_actions",
                "tap_calls_press",
                "dts_createRootAutomator2",
                "sample_root_automator2",
            )
        )
        else "FAIL",
        {"timeout_token_present": js_root["has_timeout_in_root_automator_js"], "cancel_token_present": js_root["has_cancel_in_root_automator_js"]},
    )

    # D: shell JS layer
    js_shell = {
        "createShell": check_found(shell, "function createShell(options)", 9),
        "adb_uses_shizuku": check_found(shell, "if (adb) {", 3),
        "exec": check_found(shell, "function exec(cmd, options)", 15),
        "exec_adb_shizuku_companion": check_found(shell, "const result = yield ShizukuShell.exec.invoke(ShizukuShell, [cmd, initialCommand, (0, java_utils_1.objectToJavaMap)(env)], 'io');"),
        "shizuku_js_exec_throws": check_found(shell, 'throw new Error("exec() is not supported for adb shell, please use submit() instead");'),
        "tap_input_tap": check_found(shell, "assertNoError(yield sh.exec(`input tap ${x} ${y}`));"),
        "swipe_input_swipe": check_found(shell, "assertNoError(yield sh.exec(`input swipe ${x1} ${y1} ${x2} ${y2} ${duration}`));"),
        "shared_shell_root_true": check_found(shell, "const shell = adb ? createShell() : createShell({ root: true });"),
        "shared_shell_compute_adb": check_found(shell, "const { adb } = computeOptions({});"),
        "default_options": check_found(shell, "let defaultOptions = {", 6),
        "checkAccess": check_found(shell, "function checkAccess(type)", 4),
        "isRootAvailable": check_found(shell, "function isRootAvailable()", 5),
        "shizuku_shell_class": check_found(shell, "class ShizukuShell extends events_1.default", 8),
    }
    add_check(
        "shell_js_chain",
        "PASS"
        if all(
            js_shell[k]["status"] == "PASS"
            for k in (
                "createShell",
                "adb_uses_shizuku",
                "exec_adb_shizuku_companion",
                "shizuku_js_exec_throws",
                "tap_input_tap",
                "swipe_input_swipe",
                "shared_shell_root_true",
            )
        )
        else "FAIL",
        {
            "high_level_helper_adb_true_static_defect": js_shell["shizuku_js_exec_throws"]["found"]
            and js_shell["shared_shell_root_true"]["found"],
            "root_default_confirmed": js_shell["shared_shell_root_true"]["found"],
        },
    )

    # E: node actions JS layer
    js_node = {
        "lazy_action_click_const": check_found(lazy_ui, "const ACTION_CLICK = 0x00000010;"),
        "lazy_click": check_found(lazy_ui, "click() {", 3),
        "lazy_click_performAction": check_found(lazy_ui, "return this.performAction(ACTION_CLICK);"),
        "lazy_performAction": check_found(lazy_ui, "performAction(action) {", 3),
        "lazy_performAction_java": check_found(lazy_ui, "return this.javaObject.performAction(action);"),
        "lazy_bounds": check_found(lazy_ui, "this.javaObject.getBoundsInScreen(r);"),
        "accessibility_select": check_found(acc, "function select(query)", 8),
        "selector_provider": check_found(acc, "const root = exports.accessibility.rootOrNull();", 6),
        "ui_object_has_click": "click(" in ui_object,
        "ui_object_exports": check_found(ui_object, "exports.UiObject = UiObject;"),
        "ui_selector_default_provider": check_found(ui_selector, "UiSelector.defaultUiObjectProvider", 2),
        "accessibility_rootOrNull": check_found(acc, "rootOrNull() {", 10),
    }
    add_check(
        "node_action_js_chain",
        "PASS"
        if all(
            js_node[k]["status"] == "PASS"
            for k in (
                "lazy_action_click_const",
                "lazy_click_performAction",
                "lazy_performAction_java",
                "selector_provider",
                "accessibility_rootOrNull",
            )
        )
        and not js_node["ui_object_has_click"]
        else "FAIL",
        {
            "UiObject_runtime_impl_is_LazyUiObject": "LazyUiObject" in lazy_ui and js_node["ui_object_has_click"] is False,
            "default_provider_uses_accessibility_rootOrNull": js_node["selector_provider"]["found"],
        },
    )

    # Top-level DEX scan for definitions and key class references.
    top_dex_names = sorted(
        [n for n in z.namelist() if re.fullmatch(r"classes\d*\.dex", n)],
        key=lambda n: (0 if n == "classes.dex" else int(re.search(r"\d+", n).group(0)) if re.search(r"\d+", n) else 0),
    )
    top_scans: Dict[str, Any] = {}
    top_defs: Dict[str, List[str]] = {}
    top_dispatch_defs: List[Dict[str, Any]] = []
    for dn in top_dex_names:
        sc = scan_dex(z.read(dn), dn, KEY_DESCRIPTORS_TOP, DETAIL_CLASSES)
        top_scans[dn] = sc
        for cn in sc["matched_classes"]:
            top_defs.setdefault(cn, []).append(dn)
        for d in sc["dispatchGesture_method_definitions"]:
            d2 = dict(d)
            d2["dex"] = dn
            top_dispatch_defs.append(d2)

    # Template DEX scan.
    template_dex_names = template_meta["dex_entries"]
    template_scans: Dict[str, Any] = {}
    template_defs: Dict[str, List[str]] = {}
    template_dispatch_defs: List[Dict[str, Any]] = []
    for dn in template_dex_names:
        sc = scan_dex(template_zip.read(dn), dn, KEY_DESCRIPTORS_TEMPLATE, DETAIL_CLASSES)
        template_scans[dn] = sc
        for cn in sc["matched_classes"]:
            template_defs.setdefault(cn, []).append(dn)
        for d in sc["dispatchGesture_method_definitions"]:
            d2 = dict(d)
            d2["dex"] = dn
            template_dispatch_defs.append(d2)

    top_ra_helper = top_scans.get("classes6.dex", {})
    top_gesture = top_scans.get("classes7.dex", {})
    tmpl3 = template_scans.get("classes3.dex", {})
    tmpl4 = template_scans.get("classes4.dex", {})

    dex_checks = {
        "top_root_automator2_helper_defined": "Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;" in top_defs,
        "top_root_automator2_helper_dexes": top_defs.get("Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;"),
        "top_root_automator2_definition_found": "Lcom/stardust/autojs/core/inputevent/RootAutomator2;" in top_defs,
        "top_root_automator2_definition_dexes": top_defs.get("Lcom/stardust/autojs/core/inputevent/RootAutomator2;"),
        "top_root_automator2_server_definition_found": "Lcom/stardust/autojs/shell/RootAutomator2Server;" in top_defs,
        "top_shizuku_shell_definition_found": "Lcom/stardust/autojs/core/shell/ShizukuShell;" in top_defs,
        "top_gesture_callback_dex": top_defs.get("Lorg/autojs/autojspro/v8/api/accessibility/GestureResultCallback;"),
        "top_dispatchGesture_method_definitions": top_dispatch_defs,
        "template_root_automator2_definition_found": "Lcom/stardust/autojs/core/inputevent/RootAutomator2;" in template_defs,
        "template_root_automator2_definition_dexes": template_defs.get("Lcom/stardust/autojs/core/inputevent/RootAutomator2;"),
        "template_root_automator2_server_definition_found": "Lcom/stardust/autojs/shell/RootAutomator2Server;" in template_defs,
        "template_root_automator2_server_dexes": template_defs.get("Lcom/stardust/autojs/shell/RootAutomator2Server;"),
        "template_shizuku_shell_definition_found": "Lcom/stardust/autojs/core/shell/ShizukuShell;" in template_defs,
        "template_root_automator2_helper_definition_found": "Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;" in template_defs,
        "template_root_automator2_helper_dexes": template_defs.get("Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;"),
        "template_accessibility_service_defined": "Lcom/stardust/view/accessibility/AccessibilityService;" in template_defs,
        "template_accessibility_service_dexes": template_defs.get("Lcom/stardust/view/accessibility/AccessibilityService;"),
        "template_dispatchGesture_method_definitions": template_dispatch_defs,
    }
    add_check(
        "dex_plaintext_and_template_definition_scan",
        "PASS"
        if (
            dex_checks["top_root_automator2_helper_defined"]
            and not dex_checks["top_root_automator2_definition_found"]
            and dex_checks["template_root_automator2_definition_found"]
            and dex_checks["template_root_automator2_server_definition_found"]
            and not top_dispatch_defs
            and not template_dispatch_defs
        )
        else "FAIL",
        dex_checks,
    )

    # Detailed DEX verification: RootAutomator2 implementation chain in template.
    ra_helper_scan = tmpl4 if "Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper$a;" in tmpl4.get("matched_classes", {}) else top_ra_helper
    ra_impl_scan = tmpl3
    helper_invoke = method_has(
        ra_helper_scan,
        "Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper$a;",
        "invokeSuspend",
        ["RootAutomator2$Companion;->getClassPathProvider", "Lcom/stardust/autojs/core/inputevent/RootAutomator2;-><init>"],
    )
    ra_ctor = method_has(
        ra_impl_scan,
        "Lcom/stardust/autojs/core/inputevent/RootAutomator2;",
        "<init>",
        ["app_process -Djava.class.path=", "RootAutomator2Server", "ShizukuShell", "RootAutomator$SimpleProcessShell"],
    )
    server_init = method_has(
        ra_impl_scan,
        "Lcom/stardust/autojs/shell/RootAutomator2Server$a;",
        "<init>",
        ["getDeviceIds", "supportsSource", "getInstance", "injectInputEvent", "setAccessible"],
    )
    server_a = method_has(
        ra_impl_scan,
        "Lcom/stardust/autojs/shell/RootAutomator2Server$a;",
        "a",
        ["MotionEvent;->obtain", "setSource", "4098", "RootAutomator2Server$a;->b"],
    )
    server_b = method_has(
        ra_impl_scan,
        "Lcom/stardust/autojs/shell/RootAutomator2Server$a;",
        "b",
        ["injectMotionEvent: ", "Method;->invoke", "Throwable;->printStackTrace"],
    )
    server_main = method_has(
        ra_impl_scan,
        "Lcom/stardust/autojs/shell/RootAutomator2Server;",
        "main",
        ["RootAutomator2Server$a;-><init>", "RootAutomator2Server$a;->b", "writeInt", "flush"],
    )
    # Verify the exact argument count / mode 2 in server_b via instruction output.
    sb_method = method_by_name(ra_impl_scan, "Lcom/stardust/autojs/shell/RootAutomator2Server$a;", "b")
    sb_details = (sb_method or {}).get("instructions", [])
    server_b_mode2 = (
        any(i.get("opcode") == "const/4" and i.get("output", "").rstrip().endswith(", 2") for i in sb_details)
        and any("java/lang/Integer;->valueOf" in i.get("output", "") for i in sb_details)
        and any("java/lang/reflect/Method;->invoke" in i.get("output", "") for i in sb_details)
    )
    # Server response: DataOutputStream.writeInt is invoked 3 times, flush once; server always writes constant 1 + action id + 0.
    sm_text = (method_by_name(ra_impl_scan, "Lcom/stardust/autojs/shell/RootAutomator2Server;", "main") or {}).get("instruction_text_joined", "")
    server_main_write_count = sm_text.count("DataOutputStream;->writeInt")
    server_main_flush_count = sm_text.count("DataOutputStream;->flush")

    gestures_dex = {
        "gesture_callback_defined_in_top_dex": dex_checks["top_gesture_callback_dex"],
        "gesture_callback_onCompleted": method_has(
            top_gesture, "Lorg/autojs/autojspro/v8/api/accessibility/GestureResultCallback;", "onCompleted", ["onCompleted"]
        ),
        "gesture_callback_onCancelled": method_has(
            top_gesture, "Lorg/autojs/autojspro/v8/api/accessibility/GestureResultCallback;", "onCancelled", ["onCancelled"]
        ),
        "accessibility_globals_getService": method_has(
            top_gesture if "Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals;" in top_gesture.get("matched_classes", {}) else top_scans.get("classes6.dex", {}),
            "Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals;",
            "getService",
            ["AccessibilityService"],
        ),
        "template_accessibility_service_has_dispatchGesture_override": any(
            m["name"] == "dispatchGesture"
            for m in (tmpl3.get("matched_classes", {}).get("Lcom/stardust/view/accessibility/AccessibilityService;", {}).get("methods", []))
        ),
    }

    root_dex = {
        "helper_invoke": helper_invoke,
        "root_automator2_ctor": ra_ctor,
        "server_a_init": server_init,
        "server_a_motion_event": server_a,
        "server_a_inject": server_b,
        "server_main": server_main,
        "server_inject_mode_2": server_b_mode2,
        "server_main_writeInt_count": server_main_write_count,
        "server_main_flush_count": server_main_flush_count,
        "catch_swallow_note": "RootAutomator2Server$a.b catches Throwable, calls printStackTrace(), then returns; Method.invoke result (Boolean) is discarded and main still writes code 0.",
    }
    add_check(
        "root_automator2_template_dex_chain",
        "PASS"
        if all(
            [
                helper_invoke.get("all_present"),
                ra_ctor.get("all_present"),
                server_init.get("all_present"),
                server_a.get("all_present"),
                server_b.get("all_present"),
                server_main.get("all_present"),
                server_b_mode2,
                server_main_write_count >= 3,
            ]
        )
        else "FAIL",
        root_dex,
    )

    # Shizuku DEX chain verification.
    shizuku_dex = {
        "shizuku_shell_ctor_checks": method_has(
            tmpl3,
            "Lcom/stardust/autojs/core/shell/ShizukuShell;",
            "<init>",
            ["isSupported", "AbstractShell;-><init>", "Adb shell with Shizuku requires Android M"],
            "Ljava/lang/String; Ljava/util/Map;)V",
        ),
        "shizuku_shell_init_uses_shizuku_process": method_has(
            tmpl3,
            "Lcom/stardust/autojs/core/shell/ShizukuShell;",
            "init",
            ["ShizukuRemoteProcess", "AbstractShell;->envToArray"],
            "Ljava/lang/String; Ljava/util/Map;)V",
        ),
        "shizuku_companion_check_permission": method_has(
            tmpl3,
            "Lcom/stardust/autojs/core/shell/ShizukuShell$Companion;",
            "checkPermission",
            ["binder haven't been received"],
        ),
        "shizuku_companion_exec_command": method_has(
            tmpl3,
            "Lcom/stardust/autojs/core/shell/ShizukuShell$Companion;",
            "execCommand",
            ["ShizukuRemoteProcess", "waitFor", "AbstractShell$Result"],
            "Ljava/lang/String; Ljava/util/Map;)",
        ),
    }
    add_check(
        "shizuku_template_dex_chain",
        "PASS"
        if all(v.get("all_present") for k, v in shizuku_dex.items())
        else "FAIL",
        shizuku_dex,
    )

    # Keep scan output bounded: summarize non-detail classes and omit giant matched classes.
    def summarize_scans(scans: Dict[str, Any]) -> Dict[str, Any]:
        out = {}
        for dn, sc in scans.items():
            out[dn] = {
                "total_classes": sc["total_classes"],
                "matched_class_names": sorted(sc["matched_classes"].keys()),
                "dispatchGesture_method_definitions": sc["dispatchGesture_method_definitions"],
                "matched_classes": {
                    cn: {
                        "superclass": c["superclass"],
                        "interfaces": c["interfaces"],
                        "methods": [
                            {
                                "name": m["name"],
                                "descriptor": m["descriptor"],
                                "access_flags": m["access_flags"],
                                "instruction_count": m["instruction_count"],
                                **(
                                    {"instructions": m["instructions"]}
                                    if "instructions" in m
                                    else {}
                                ),
                            }
                            for m in c["methods"]
                        ],
                    }
                    for cn, c in sc["matched_classes"].items()
                },
            }
        return out

    # Root historical record.
    hist_root = load_root_record(REPO_ROOT)
    add_check(
        "historical_root_record_read_only",
        "INFO" if hist_root.get("available") else "INFO",
        {
            "historical_only_not_current_probe": True,
            "available": hist_root.get("available"),
            "checkAccessRoot": (
                hist_root.get("root", {}).get("evidence", {}).get("checkAccessRoot")
                if isinstance(hist_root.get("root"), dict)
                else None
            ),
            "isRootAvailable": (
                hist_root.get("root", {}).get("evidence", {}).get("isRootAvailable")
                if isinstance(hist_root.get("root"), dict)
                else None
            ),
            "idRoot": (
                hist_root.get("root", {}).get("evidence", {}).get("idRoot")
                if isinstance(hist_root.get("root"), dict)
                else None
            ),
        },
    )

    head = git_head(REPO_ROOT)
    add_check(
        "repo_baseline_head_recorded",
        "PASS" if head == BASELINE_COMMIT else "INFO",
        {"expected_baseline": BASELINE_COMMIT, "observed_head": head, "note": "If run after phase commit, observed head may differ; audit was executed from the baseline working tree."},
    )

    result = {
        "schema_version": "phase-2b-3-7-static-audit-v1",
        "phase": PHASE,
        "script_version": SCRIPT_VERSION,
        "audit_type": "STATIC_ONLY",
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "baseline_commit": BASELINE_COMMIT,
        "repo_root": str(REPO_ROOT),
        "apk": {
            "path": str(apk_path),
            "filename": apk_path.name,
            "size_bytes": apk_size,
            "sha256": apk_sha,
            "identity_file": str(identity_path),
            "identity_record": identity,
            "identity_sha256_match": apk_sha == identity.get("sha256"),
            "manifest_summary": manifest,
            "nested_template": template_meta,
        },
        "source_files": source_files,
        "js_evidence": {
            "A_accessibility_click": {
                "file": "assets/v8/built_in_modules/accessibility.js",
                "checks": js_accessibility,
            },
            "B_accessibility_gesture_api": {
                "file": "assets/v8/built_in_modules/accessibility.js",
                "checks": {
                    k: js_accessibility[k]
                    for k in (
                        "performGesture",
                        "performGesture_calls_performGestures",
                        "performGestures",
                        "dispatchGesture",
                        "stroke_path_moveTo",
                        "stroke_path_lineTo",
                        "stroke_toAndroid",
                        "stroke_class",
                    )
                },
            },
            "C_root_automator2": {
                "files": [
                    "assets/v8/built_in_modules/root_automator.js",
                    "assets/flutter_assets/assets/project_templates/nodejs_empty/node_modules/@autojs/types-pro9/libautojs9.d.ts",
                    "assets/sample/English/Node.js/root-automator2.js",
                ],
                "checks": js_root,
            },
            "D_shell": {
                "file": "assets/v8/built_in_modules/shell.js",
                "checks": js_shell,
            },
            "E_node_actions": {
                "files": [
                    "assets/v8/built_in_modules/lazy_ui_object.js",
                    "assets/v8/built_in_modules/ui_object.js",
                    "assets/v8/built_in_modules/ui_selector.js",
                    "assets/v8/built_in_modules/accessibility.js",
                ],
                "checks": js_node,
            },
        },
        "dex_evidence": {
            "top_level_dex_scanned": top_dex_names,
            "top_level_summary": summarize_scans(top_scans),
            "template_dex_scanned": template_dex_names,
            "template_summary": summarize_scans(template_scans),
            "definition_matrix": dex_checks,
            "gesture_dex_checks": gestures_dex,
            "root_automator2_dex_checks": root_dex,
            "shizuku_dex_checks": shizuku_dex,
            "limitations": [
                "Top-level APK contains protected/obfuscated assets/baiduprotect*.dex; these were not decrypted or modified.",
                "RootAutomator2 implementation classes are defined in bundled assets/template/template.apk DEX, not top-level plaintext classes*.dex; runtime loading of that exact bundled copy is not proven by static reading alone.",
                "Static reading confirms code paths and return handling, not Android runtime hidden-API acceptance or target UI effects.",
            ],
        },
        "historical_root_record": hist_root,
        "checks": checks,
        "summary": {
            "checks_total": len(checks),
            "pass": sum(1 for c in checks if c["status"] == "PASS"),
            "fail": sum(1 for c in checks if c["status"] == "FAIL"),
            "info": sum(1 for c in checks if c["status"] == "INFO"),
            "device_input_executed": False,
            "apk_modified": False,
            "production_code_modified": False,
        },
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        json.dumps(
            {
                "out": str(out_path),
                "apk_sha256": apk_sha,
                "identity_sha256_match": result["apk"]["identity_sha256_match"],
                "summary": result["summary"],
            },
            ensure_ascii=False,
        )
    )
    return 0 if result["summary"]["fail"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
