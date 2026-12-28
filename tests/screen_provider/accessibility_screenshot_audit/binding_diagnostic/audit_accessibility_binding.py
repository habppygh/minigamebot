#!/usr/bin/env python3
"""Phase 2B.2.3.1 T1 — read-only static audit of Bot.js 1.0.4 accessibility binding.

Reads the locally pulled, verified Bot.js 1.0.4 base APK copy only. It does not
modify the APK, does not call Bot.js/MCP APIs, does not call requiresService(),
takeScreenshot(), enableService(), clearCache(), or any system API. Output is a
JSON evidence document containing original JS snippets with line numbers,
manifest component declarations, and DEX bytecode excerpts.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import hashlib
import json
import logging
import os
import re
import sys
import zipfile
from typing import Any, Dict, List

logging.disable(logging.CRITICAL)
try:
    from loguru import logger
    logger.remove()
except Exception:
    pass

EXPECTED_APK_SHA256 = "07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175"
ACCESS_JS_PATH = "assets/v8/built_in_modules/accessibility.js"
TYPES_PATH = (
    "assets/flutter_assets/assets/project_templates/nodejs_empty/"
    "node_modules/@autojs/types-pro9/libautojs9.d.ts"
)
EXPECTED_ACCESS_JS_SHA256 = "47f4d62b9f25cd5457564d07fd83c6dba321880f5345e438a7656c9bbc7c0561"
EXPECTED_TYPES_SHA256 = "fce91658df321dd30d6a7a8062a4f8ac1cffecb72a7ce7a1096c3c4eb80be3ab"
TARGET_DEX_CLASS = "Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals;"
SELECT_TO_SPEAK_SERVICE = "Lcom/google/android/accessibility/selecttospeak/SelectToSpeakService;"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def line_of(text: str, pos: int) -> int:
    return text.count("\n", 0, pos) + 1


def lines_snippet(text: str, start: int, end: int) -> Dict[str, Any]:
    """1-based inclusive line range snippet."""
    all_lines = text.splitlines()
    start = max(1, start)
    end = min(len(all_lines), end)
    return {
        "line_start": start,
        "line_end": end,
        "text": "\n".join(all_lines[start - 1:end]),
    }


def brace_block(text: str, marker: str) -> Dict[str, Any]:
    pos = text.find(marker)
    if pos < 0:
        return {"found": False}
    if marker.endswith("{"):
        brace = pos + len(marker) - 1
    else:
        brace = text.find("{", pos)
    if brace < 0:
        return {"found": False}
    depth = 0
    end = None
    for i in range(brace, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                end = i + 1
                break
    if end is None:
        end = len(text)
    return {
        "found": True,
        "line_start": line_of(text, pos),
        "line_end": line_of(text, end - 1),
        "text": text[pos:end],
    }


def method_block(text: str, marker: str) -> Dict[str, Any]:
    return brace_block(text, marker)


def find_js_line(text: str, needle: str) -> int | None:
    pos = text.find(needle)
    return line_of(text, pos) if pos >= 0 else None


def audit_js(text: str) -> Dict[str, Any]:
    snippets = {
        "module_binding_line_34": lines_snippet(text, 34, 36),
        "enableService": method_block(text, "enableService(options = {}) {"),
        "enableServiceInternal": method_block(text, "enableServiceInternal(options) {"),
        "service_getter": method_block(text, "get service() {"),
        "enabled_getter": method_block(text, "get enabled() {"),
        "goToSettings": method_block(text, "goToSettings() {"),
        "requiresService": method_block(text, "requiresService(message = 'accessibility service is not enabled') {"),
        "clearCache": method_block(text, "clearCache() {"),
        "singleton_assignment": lines_snippet(
            text,
            find_js_line(text, "AccessibilityImpl.instance = new AccessibilityImpl();") or 1,
            (find_js_line(text, "const accessibilityInternal = AccessibilityImpl.instance;") or 1) + 1,
        ),
        "accessibility_export": lines_snippet(
            text,
            find_js_line(text, "exports.accessibility = accessibilityInternal;") or 1,
            (find_js_line(text, "exports.accessibility = accessibilityInternal;") or 1) + 1,
        ),
        "takeScreenshot": method_block(text, "function takeScreenshot(displayId = 0) {"),
    }
    enable = snippets["enableService"].get("text", "")
    enable_internal = snippets["enableServiceInternal"].get("text", "")
    requires = snippets["requiresService"].get("text", "")
    clear_cache = snippets["clearCache"].get("text", "")

    # Search for module-namespace exports of enabled/service anywhere in the file.
    namespace_export_patterns = {
        "exports_enabled_assignment": bool(re.search(r"exports\.enabled\s*=", text)),
        "exports_service_assignment": bool(re.search(r"exports\.service\s*=", text)),
        "defineProperty_exports_enabled": bool(re.search(r"defineProperty\s*\(\s*exports\s*,\s*['\"]enabled['\"]", text)),
        "defineProperty_exports_service": bool(re.search(r"defineProperty\s*\(\s*exports\s*,\s*['\"]service['\"]", text)),
    }

    checks = {
        "module_binds_accessibilityGlobals_from_internals": "const accessibilityGlobals = $autojs.__internals.accessibilityGlobals;" in text,
        "exports_accessibility_is_instance": "exports.accessibility = accessibilityInternal;" in text,
        "module_namespace_exports_enabled_service_absent": not any(namespace_export_patterns.values()),
        "service_getter_calls_accessibilityGlobals_getService": "return accessibilityGlobals.getService();" in snippets["service_getter"].get("text", ""),
        "enabled_getter_is_service_not_null": "return this.service != null;" in snippets["enabled_getter"].get("text", ""),
        "requiresService_throws_when_service_null": bool(
            re.search(r"const service = this\.service;\s*if \(!service\) \{\s*throw new Error\(message\);", requires)
        ),
        "requiresService_only_reads_service": "this.service" in requires and "set" not in requires.lower(),
        "enableService_is_public_instance_method": snippets["enableService"].get("found", False) and "enableService(options = {})" in enable,
        "enableServiceInternal_reads_service_first": "let service = this.service;" in enable_internal,
        "enableServiceInternal_can_call_AccessibilityServiceTool": "ensureAccessibilityServiceEnabledBlocking" in enable_internal,
        "enableServiceInternal_opens_settings": "this.goToSettings();" in enable_internal,
        "enableServiceInternal_awaits_getServiceAsync": "accessibilityGlobals.getServiceAsync()" in enable_internal,
        "goToSettings_opens_ACTION_ACCESSIBILITY_SETTINGS": "ACTION_ACCESSIBILITY_SETTINGS" in snippets["goToSettings"].get("text", ""),
        "clearCache_delegates_accessibilityGlobals_clearCache": "accessibilityGlobals.clearCache();" in clear_cache,
        "takeScreenshot_requiresService_first": "accessibilityInternal.requiresService()" in snippets["takeScreenshot"].get("text", ""),
    }
    return {
        "apk_path": ACCESS_JS_PATH,
        "size_bytes": len(text.encode("utf-8")),
        "sha256": sha256(text.encode("utf-8")),
        "snippets": snippets,
        "namespace_export_patterns": namespace_export_patterns,
        "checks": checks,
    }


def audit_types(text: str) -> Dict[str, Any]:
    mod_start = text.find('declare module "accessibility"')
    mod_end = text.find("declare module", mod_start + 10) if mod_start >= 0 else -1
    block = text[mod_start:mod_end] if (mod_start >= 0 and mod_end > mod_start) else ""
    block_line = line_of(text, mod_start) if mod_start >= 0 else None
    interface_pos = block.find("export interface Accessibility extends EventEmitter")
    interface_start = line_of(text, mod_start + interface_pos) if interface_pos >= 0 else None
    checks = {
        "module_found": mod_start >= 0,
        "module_lines": [block_line, line_of(text, mod_end) if mod_start >= 0 and mod_end > 0 else None],
        "interface_accessibility_found": "export interface Accessibility extends EventEmitter" in block,
        "export_const_accessibility_found": "export const accessibility: Accessibility;" in block,
        "instance_readonly_enabled_declared": re.search(r"readonly\s+enabled\s*:\s*boolean\s*;", block) is not None,
        "instance_readonly_service_declared": re.search(r"readonly\s+service\s*:\s*android\.accessibilityservice\.AccessibilityService\s*\|\s*null\s*;", block) is not None,
        "enableService_declared": re.search(r"enableService\(options\?\s*:\s*EnableServiceOptions\)\s*:\s*Promise<android\.accessibilityservice\.AccessibilityService>", block) is not None,
        "clearCache_declared": "clearCache(): void;" in block,
        "namespace_export_enabled_or_service_absent": not bool(
            re.search(r"export\s+(const|let|var|function|get)\s+(enabled|service)\b", block)
        ),
        "takeScreenshot_export_line": find_js_line(text, "export function takeScreenshot(displayId?: number): Promise<Image>;"),
    }
    return {
        "apk_path": TYPES_PATH,
        "size_bytes": len(text.encode("utf-8")),
        "sha256": sha256(text.encode("utf-8")),
        "module_line_start": block_line,
        "interface_accessibility_line": interface_start,
        "snippet_header": lines_snippet(text, block_line or 1, (block_line or 1) + 45),
        "snippet_service_enabled": lines_snippet(text, 7078, 7103) if "7078" else {},
        "snippet_clearCache": lines_snippet(text, 7181, 7190),
        "snippet_export_accessibility_and_takeScreenshot": {
            "export_accessibility": lines_snippet(text, 7191, 7200),
            "takeScreenshot": lines_snippet(text, 7525, 7544),
        },
        "checks": checks,
    }


def audit_manifest(apk_path: str) -> Dict[str, Any]:
    try:
        from androguard.core.apk import APK
    except Exception as exc:
        return {"error": "androguard unavailable: %s" % exc}
    a = APK(apk_path, raw=False)
    root = a.get_android_manifest_xml()
    ns = "{http://schemas.android.com/apk/res/android}"
    app = root.find("application")
    services: List[Dict[str, Any]] = []
    for svc in app.findall("service") if app is not None else []:
        name = svc.get(ns + "name")
        if name and (
            "SelectToSpeakService" in name
            or name.endswith("McpService")
            or name.endswith("ScreenshotBallService")
        ):
            actions = []
            for flt in svc.findall("intent-filter"):
                actions.extend([act.get(ns + "name") for act in flt.findall("action")])
            services.append({
                "name": name,
                "process": svc.get(ns + "process"),
                "permission": svc.get(ns + "permission"),
                "exported": svc.get(ns + "exported"),
                "enabled": svc.get(ns + "enabled"),
                "intent_filter_actions": actions,
            })
    return {
        "package": a.get_package(),
        "versionName": a.get_androidversion_name(),
        "versionCode": a.get_androidversion_code(),
        "services_relevant": services,
        "checks": {
            "package_is_org_botjs_app": a.get_package() == "org.botjs.app",
            "version_is_1_0_4_10004": a.get_androidversion_name() == "1.0.4" and str(a.get_androidversion_code()) == "10004",
            "botjs_accessibility_service_declared": any(
                s["name"] == "com.google.android.accessibility.selecttospeak.SelectToSpeakService"
                and s["permission"] == "android.permission.BIND_ACCESSIBILITY_SERVICE"
                and s["process"] == ":script"
                for s in services
            ),
        },
    }


def method_instructions(method) -> List[Dict[str, Any]]:
    code = method.get_code()
    if code is None:
        return []
    out = []
    off = 0
    for ins in code.get_bc().get_instructions():
        out.append({"offset": off, "opcode": ins.get_name(), "output": ins.get_output()})
        off += ins.get_length()
    return out


def audit_dex(apk_path: str) -> Dict[str, Any]:
    try:
        import logging
        try:
            from loguru import logger
            logger.remove()
        except Exception:
            pass
        logging.disable(logging.CRITICAL)
        from androguard.core.dex import DEX
    except Exception as exc:
        return {"error": "androguard unavailable: %s" % exc}

    with zipfile.ZipFile(apk_path) as zf:
        dex_names = [n for n in zf.namelist() if n.startswith("classes") and n.endswith(".dex")]
        target_result: Dict[str, Any] = {"found": False}
        select_service: Dict[str, Any] = {"found": False}
        superclass_found = False
        for dn in sorted(dex_names, key=lambda x: (len(x), x)):
            data = zf.read(dn)
            if TARGET_DEX_CLASS.encode() not in data and SELECT_TO_SPEAK_SERVICE.encode() not in data:
                continue
            dx = DEX(data)
            for c in dx.get_classes():
                if c.get_name() == TARGET_DEX_CLASS and not target_result.get("found"):
                    fields = [
                        {"name": f.get_name(), "descriptor": f.get_descriptor(), "access": f.get_access_flags_string()}
                        for f in c.get_fields()
                    ]
                    methods = {}
                    key_methods = ["getService", "getServiceAsync", "clearCache", "takeScreenshot", "getBridge", "<init>"]
                    for m in c.get_methods():
                        if m.get_name() in key_methods:
                            methods[m.get_name() + m.get_descriptor()] = {
                                "name": m.get_name(),
                                "descriptor": m.get_descriptor(),
                                "access": m.get_access_flags_string(),
                                "instructions": method_instructions(m),
                            }
                    get_service = next((v for k, v in methods.items() if v["name"] == "getService"), None)
                    get_async = next((v for k, v in methods.items() if v["name"] == "getServiceAsync"), None)
                    clear_cache = next((v for k, v in methods.items() if v["name"] == "clearCache"), None)
                    take_ss = next((v for k, v in methods.items() if v["name"] == "takeScreenshot"), None)
                    get_service_text = "\n".join(x["output"] for x in (get_service or {}).get("instructions", []))
                    get_async_text = "\n".join(x["output"] for x in (get_async or {}).get("instructions", []))
                    clear_text = "\n".join(x["output"] for x in (clear_cache or {}).get("instructions", []))
                    take_ss_text = "\n".join(x["output"] for x in (take_ss or {}).get("instructions", []))
                    target_result = {
                        "found": True,
                        "dex_name": dn,
                        "dex_sha256": sha256(data),
                        "class": TARGET_DEX_CLASS,
                        "superclass": c.get_superclassname(),
                        "fields": fields,
                        "methods": methods,
                        "checks": {
                            "getService_calls_Companion_getInstance": "AccessibilityService$Companion;->getInstance()" in get_service_text,
                            "getService_has_no_service_cache_field": all(f["name"] not in ("service", "cachedService") for f in fields),
                            "getServiceAsync_checks_instance_then_registers_callback": (
                                "AccessibilityService$Companion;->getInstance()" in get_async_text
                                and "registerEnableCallback" in get_async_text
                            ),
                            "getServiceAsync_returns_resolved_promise_when_instance_non_null": "V8Promise;->resolve" in get_async_text,
                            "clearCache_calls_obfuscated_bot_a_b_a": "Lcom/stardust/obf/bot_a/b;->a()V" in clear_text,
                            "takeScreenshot_delegates_to_inner_callback": "Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals$b;" in take_ss_text,
                        },
                    }
                if c.get_name() == "Lcom/stardust/view/accessibility/AccessibilityService;":
                    superclass_found = True
                if c.get_name() == SELECT_TO_SPEAK_SERVICE:
                    select_service = {
                        "found": True,
                        "dex_name": dn,
                        "dex_sha256": sha256(data),
                        "class": SELECT_TO_SPEAK_SERVICE,
                        "superclass": c.get_superclassname(),
                        "method_names": sorted({m.get_name() for m in c.get_methods()}),
                    }
        # Check if clearCache target class is defined in any top-level dex.
        clear_cache_target_defined = False
        for dn in dex_names:
            data = zf.read(dn)
            if b"Lcom/stardust/obf/bot_a/b;" not in data:
                continue
            try:
                dx = DEX(data)
                if any(c.get_name() == "Lcom/stardust/obf/bot_a/b;" for c in dx.get_classes()):
                    clear_cache_target_defined = True
                    break
            except Exception:
                pass
    return {
        "dex_files_scanned": dex_names,
        "accessibility_globals": target_result,
        "select_to_speak_service": select_service,
        "superclass_accessibility_service_defined_in_top_level_dex": superclass_found,
        "clearCache_target_bot_a_b_defined_in_top_level_dex": clear_cache_target_defined,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apk", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    with open(args.apk, "rb") as f:
        apk_bytes = f.read()
    apk_hash = sha256(apk_bytes)
    with zipfile.ZipFile(args.apk) as zf:
        js_bytes = zf.read(ACCESS_JS_PATH)
        types_bytes = zf.read(TYPES_PATH)
    js_text = js_bytes.decode("utf-8")
    types_text = types_bytes.decode("utf-8")

    report: Dict[str, Any] = {
        "audit": "phase-2b-2-3-1-accessibility-binding-t1-static",
        "generated_at_utc": _dt.datetime.now(_dt.timezone.utc).isoformat(),
        "read_only": True,
        "apk": {
            "path": os.path.abspath(args.apk),
            "size_bytes": len(apk_bytes),
            "sha256": apk_hash,
            "expected_sha256": EXPECTED_APK_SHA256,
            "sha256_matches_expected": apk_hash.lower() == EXPECTED_APK_SHA256.lower(),
        },
        "assets": {
            "accessibility.js": {
                "apk_path": ACCESS_JS_PATH,
                "size_bytes": len(js_bytes),
                "sha256": sha256(js_bytes),
                "expected_sha256": EXPECTED_ACCESS_JS_SHA256,
                "sha256_matches_expected": sha256(js_bytes) == EXPECTED_ACCESS_JS_SHA256,
            },
            "libautojs9.d.ts": {
                "apk_path": TYPES_PATH,
                "size_bytes": len(types_bytes),
                "sha256": sha256(types_bytes),
                "expected_sha256": EXPECTED_TYPES_SHA256,
                "sha256_matches_expected": sha256(types_bytes) == EXPECTED_TYPES_SHA256,
            },
        },
        "manifest": audit_manifest(args.apk),
        "accessibility_js": audit_js(js_text),
        "types": audit_types(types_text),
        "dex": audit_dex(args.apk),
    }
    report["checks"] = {
        "apk_sha256_matches": report["apk"]["sha256_matches_expected"],
        "accessibility_js_sha256_matches": report["assets"]["accessibility.js"]["sha256_matches_expected"],
        "types_sha256_matches": report["assets"]["libautojs9.d.ts"]["sha256_matches_expected"],
    }
    for k, v in report["manifest"].get("checks", {}).items():
        report["checks"]["manifest_" + k] = v
    for k, v in report["accessibility_js"].get("checks", {}).items():
        report["checks"]["js_" + k] = v
    for k, v in report["types"].get("checks", {}).items():
        if isinstance(v, bool):
            report["checks"]["types_" + k] = v
    for k, v in report["dex"].get("accessibility_globals", {}).get("checks", {}).items():
        report["checks"]["dex_" + k] = v

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(json.dumps({"apk_sha256": apk_hash, "checks": report["checks"]}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())