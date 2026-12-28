#!/usr/bin/env python3
"""Read-only static audit for Bot.js Pro 1.0.4 screen capture lifecycle.

This script analyzes a locally pulled copy of the installed Bot.js 1.0.4 base APK.
It NEVER modifies the APK, does not call Bot.js/MCP APIs, and does not start a
capture session. It only reads ZIP assets and DEX bytecode and prints/writes a
JSON evidence document.

Dependency: androguard (offline DEX parsing only, installed separately by the
operator). No npm/runtime dependency is added to the project.
"""
from __future__ import annotations

import argparse
import datetime as _dt
import hashlib
import json
import os
import re
import sys
from typing import Any, Dict, List

EXPECTED_APK_SHA256 = "07E947D7AE2A22226842E316E29D9962AFD031A725EE211BD527DED74E974175"

ASSET_PATHS = {
    "media_projection.js": "assets/v8/built_in_modules/media_projection.js",
    "accessibility.js": "assets/v8/built_in_modules/accessibility.js",
    "libautojs9.d.ts": (
        "assets/flutter_assets/assets/project_templates/nodejs_empty/"
        "node_modules/@autojs/types-pro9/libautojs9.d.ts"
    ),
    "api_index.json": "assets/docs/api_index.json",
}

EXPECTED_ASSET_SHA256 = {
    "media_projection.js": "cc43716e86109658b9265c1250a7ccfa5ad7a6a1d092c5056dd31aa64b96eebe",
    "libautojs9.d.ts": "fce91658df321dd30d6a7a8062a4f8ac1cffecb72a7ce7a1096c3c4eb80be3ab",
    "api_index.json": "e41bf587424d7721a66bdb149a86b64eeeee07d7fe641a1c2d7d95b370d5e916",
}

TARGET_CLASS = "Lorg/autojs/autojspro/v8/api/media/NativeMediaProjection;"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def line_of(text: str, pos: int) -> int:
    return text.count("\n", 0, pos) + 1


def method_block(text: str, marker: str) -> Dict[str, Any]:
    """Return 1-based line range and source text for a simple JS method marker."""
    pos = text.find(marker)
    if pos < 0:
        return {"found": False}
    start_line = line_of(text, pos)
    brace = text.find("{", pos)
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
    block = text[pos:end] if end is not None else text[pos:]
    end_line = line_of(text, end) if end is not None else start_line
    return {
        "found": True,
        "line_start": start_line,
        "line_end": end_line,
        "snippet": block[:2400],
    }


def analyze_assets(zf) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for key, path in ASSET_PATHS.items():
        if path not in zf.namelist():
            out[key] = {"found": False, "apk_path": path}
            continue
        data = zf.read(path)
        out[key] = {
            "found": True,
            "apk_path": path,
            "size_bytes": len(data),
            "sha256": sha256(data),
            "expected_sha256": EXPECTED_ASSET_SHA256.get(key),
            "sha256_matches_expected": (
                EXPECTED_ASSET_SHA256.get(key) is None
                or sha256(data) == EXPECTED_ASSET_SHA256[key]
            ),
        }
    return out


def analyze_media_projection_js(text: str) -> Dict[str, Any]:
    stop = method_block(text, "stop() {")
    next_image = method_block(text, "nextImage() {")
    latest = method_block(text, "latestImageOrNull() {")
    refresh = method_block(text, "refreshVirtualDisplay(orientation) {")
    init = method_block(text, "initVirtualDisplay(orientation) {")
    request = method_block(text, "function requestScreenCapture(")

    stop_snippet = stop.get("snippet", "") if stop.get("found") else ""
    next_snippet = next_image.get("snippet", "") if next_image.get("found") else ""
    request_snippet = request.get("snippet", "") if request.get("found") else ""
    refresh_snippet = refresh.get("snippet", "") if refresh.get("found") else ""

    checks = {
        "class_ScreenCapturer_found": "class ScreenCapturer extends events_1.EventEmitter" in text,
        "stop_method_found": stop.get("found", False),
        "stop_calls_mediaProjection_stop": "this.mediaProjection.stop()" in stop_snippet,
        "stop_releases_image_data": "this.mediaProjection.releaseImage(this._imageData)" in stop_snippet,
        "stop_recycles_cached_image": (
            "_a.recycle()" in stop_snippet and "this._image = undefined" in stop_snippet
        ),
        "stop_has_no_image_available_cleanup": (
            "image_available" not in stop_snippet
            and "removeAllListeners" not in stop_snippet
            and "reject" not in stop_snippet
        ),
        "nextImage_found": next_image.get("found", False),
        "nextImage_only_resolve_no_reject": (
            "new Promise((resolve)" in next_snippet
            and "reject" not in next_snippet
        ),
        "nextImage_uses_keepRunning": "$autojs.keepRunning()" in next_snippet,
        "nextImage_removes_listener_only_after_image": (
            "this.removeListener('image_available', listener)" in next_snippet
            and "resolve(img)" in next_snippet
        ),
        "latestImageOrNull_uses_acquireLatestImage": (
            "mediaProjection.acquireLatestImage()" in latest.get("snippet", "")
        ),
        "request_uses_ScreenCaptureRequester": (
            "new ScreenCaptureRequester().request" in request_snippet
        ),
        "request_uses_ScreenCapturer_fromIntent": (
            "ScreenCapturer.fromIntent(data, mergedOptions)" in request_snippet
        ),
        "constructor_uses_NativeMediaProjection_fromIntent": (
            "NativeMediaProjection.fromIntent(data)" in text
        ),
        "constructor_calls_initVirtualDisplay": (
            "initVirtualDisplay(" in text and init.get("found", False)
        ),
        "refreshVirtualDisplay_calls_native_initVirtualDisplay": (
            "this.mediaProjection.initVirtualDisplay(" in refresh_snippet
        ),
        "native_class_literal_createVirtualDisplay": (
            "com.stardust.autojs.core.image.capture.ScreenCaptureRequester" in text
            and "org.autojs.autojspro.v8.api.media.NativeMediaProjection" in text
        ),
    }
    return {
        "checks": checks,
        "methods": {
            "stop": stop,
            "nextImage": next_image,
            "latestImageOrNull": latest,
            "refreshVirtualDisplay": refresh,
            "initVirtualDisplay": init,
            "requestScreenCapture": request,
        },
    }


def analyze_types(text: str) -> Dict[str, Any]:
    start = text.find('declare module "media_projection"')
    end = text.find('declare module "notification"', start)
    block = text[start:end] if start >= 0 and end > start else ""
    start_line = line_of(text, start) if start >= 0 else None
    end_line = line_of(text, end) if end > start else None
    public_methods = []
    for name in ["latestImage", "latestImageOrNull", "nextImage", "awaitForImageAvailable", "stop"]:
        public_methods.append({"name": name, "present": bool(re.search(r"\b%s\s*\(" % name, block))})
    cancel_tokens = ["cancelNextImage", "cancelWait", "abort", "AbortSignal", "releaseVirtualDisplay", "dispose", "close"]
    cancel_hits = {t: (t in block) for t in cancel_tokens}
    return {
        "module_found": start >= 0,
        "module_lines": [start_line, end_line],
        "export_screen_capture": "export function requestScreenCapture" in block,
        "public_methods": public_methods,
        "cancel_or_release_api_tokens_in_module": cancel_hits,
        "stop_only_capture_release_api": (
            all(m["present"] for m in public_methods)
            and not any(cancel_hits.values())
        ),
        "snippet_module_header": block[:1800],
    }


def analyze_accessibility_js(text: str) -> Dict[str, Any]:
    pos = text.find("function takeScreenshot(")
    snippet = text[pos:pos + 900] if pos >= 0 else ""
    return {
        "takeScreenshot_found": pos >= 0,
        "uses_accessibilityGlobals_takeScreenshot": "accessibilityGlobals.takeScreenshot" in snippet,
        "requires_android_11": "OS.ANDROID_R" in snippet,
        "returns_image_of_bitmap": "Image.ofBitmap(bitmap)" in snippet,
        "snippet": snippet,
    }


def analyze_dex(zf) -> Dict[str, Any]:
    try:
        import logging
        try:
            from loguru import logger  # androguard 4.x dependency
            logger.remove()
        except Exception:
            pass
        logging.disable(logging.CRITICAL)
        from androguard.core.dex import DEX
    except Exception as exc:  # pragma: no cover
        raise RuntimeError("androguard is required for read-only DEX inspection: pip install androguard") from exc

    target_desc_bytes = TARGET_CLASS.encode()
    dex_name = None
    dex_bytes = None
    for name in zf.namelist():
        if "/" in name or not name.endswith(".dex"):
            continue
        data = zf.read(name)
        if target_desc_bytes in data:
            dex_name = name
            dex_bytes = data
            break
    if dex_name is None:
        raise RuntimeError("target class descriptor not found in top-level classes*.dex")

    dx = DEX(dex_bytes)
    cls = None
    for c in dx.get_classes():
        if c.get_name() == TARGET_CLASS:
            cls = c
            break
    if cls is None:
        raise RuntimeError("target class definition not found")

    fields = [
        {"name": f.get_name(), "descriptor": f.get_descriptor(), "access": f.get_access_flags_string()}
        for f in cls.get_fields()
    ]
    methods = {}
    field_refs: List[Dict[str, Any]] = []
    release_refs: List[Dict[str, Any]] = []
    create_display_window: List[Dict[str, Any]] = []
    register_callback_refs: List[Dict[str, Any]] = []
    stop_instructions: List[Dict[str, Any]] = []
    init_instructions: List[Dict[str, Any]] = []
    from_intent_instructions: List[Dict[str, Any]] = []

    for m in cls.get_methods():
        code = m.get_code()
        name = m.get_name()
        info: Dict[str, Any] = {
            "descriptor": m.get_descriptor(),
            "access": m.get_access_flags_string(),
            "has_code": code is not None,
        }
        if code is not None:
            ins_list = []
            off = 0
            for ins in code.get_bc().get_instructions():
                text = ins.get_output()
                entry = {"offset": off, "opcode": ins.get_name(), "output": text}
                ins_list.append(entry)
                if "NativeMediaProjection;->virtualDisplay" in text:
                    field_refs.append({"method": name, **entry})
                if "VirtualDisplay;->release()V" in text:
                    release_refs.append({"method": name, **entry})
                if "MediaProjection;->createVirtualDisplay" in text or "MediaProjection;->registerCallback" in text:
                    register_callback_refs.append({"method": name, **entry})
                if "MediaProjection;->createVirtualDisplay" in text:
                    create_display_window.append({"method": name, **entry})
                off += ins.get_length()
            info["instruction_count"] = len(ins_list)
            info["instructions"] = ins_list
            if name == "stop":
                stop_instructions = ins_list
            elif name == "initVirtualDisplay":
                init_instructions = ins_list
            elif name == "fromIntent":
                from_intent_instructions = ins_list
        methods[name + m.get_descriptor()] = info

    # Verify virtualDisplay has exactly one store: the null reset inside stop().
    virtual_display_writes = [r for r in field_refs if r["opcode"] == "iput-object"]
    stop_has_null_load = False
    stop_write_offset = None
    if virtual_display_writes:
        stop_write_offset = virtual_display_writes[0]["offset"]
        for e in stop_instructions:
            if e["offset"] < stop_write_offset and e["opcode"] == "const/4" and "v0, 0" in e["output"]:
                stop_has_null_load = True
    non_null_virtual_display_writes = (
        [] if (len(virtual_display_writes) == 1 and stop_has_null_load) else virtual_display_writes
    )

    # Inspect initVirtualDisplay around createVirtualDisplay to verify the return value
    # is discarded (no move-result-object / iput-object before return).
    create_idx = next(
        (i for i, e in enumerate(init_instructions) if "createVirtualDisplay" in e["output"]),
        None,
    )
    create_context = []
    if create_idx is not None:
        start = max(0, create_idx - 12)
        end = min(len(init_instructions), create_idx + 6)
        create_context = init_instructions[start:end]
    create_call = init_instructions[create_idx] if create_idx is not None else None
    next_after_create = (
        init_instructions[create_idx + 1]
        if create_idx is not None and create_idx + 1 < len(init_instructions)
        else None
    )
    # Raw bytes of initVirtualDisplay around the createVirtualDisplay call, if available.
    raw_window = None
    for m in cls.get_methods():
        if m.get_name() == "initVirtualDisplay":
            raw = bytes(m.get_code().get_raw())
            if create_call is not None:
                start = 16 + create_call["offset"]
                end = start + 12
                raw_window = {
                    "hex": raw[max(0, start):min(len(raw), end)].hex(" "),
                    "code_offset": create_call["offset"],
                }
            break

    stop_if_context = []
    release_off = release_refs[0]["offset"] if release_refs else None
    if release_off is not None:
        for i, e in enumerate(stop_instructions):
            if e["offset"] == release_off:
                stop_if_context = stop_instructions[max(0, i - 6):min(len(stop_instructions), i + 6)]
                break

    from_intent_flow = [
        e for e in from_intent_instructions
        if "getMediaProjection" in e["output"] or "NativeMediaProjection;-><init>" in e["output"]
    ]

    checks = {
        "target_class_found": True,
        "virtualDisplay_field_exists": any(f["name"] == "virtualDisplay" for f in fields),
        "only_virtualDisplay_store_is_null_in_stop": (
            len(virtual_display_writes) == 1
            and virtual_display_writes[0]["method"] == "stop"
            and stop_has_null_load
            and len(non_null_virtual_display_writes) == 0
        ),
        "initVirtualDisplay_calls_createVirtualDisplay": create_call is not None,
        "createVirtualDisplay_return_discarded": (
            next_after_create is not None
            and next_after_create["opcode"] not in ("move-result-object", "iput-object")
        ),
        "any_virtualDisplay_release_instruction_exists": len(release_refs) > 0,
        "stop_guards_release_with_field_null_check": any(
            e["opcode"] in ("if-eqz", "if-nez") for e in stop_if_context
        ),
        "mediaProjection_registerCallback_absent": not any(
            "registerCallback" in r["output"] for r in register_callback_refs
        ),
        "fromIntent_gets_MediaProjection_then_constructs": len(from_intent_flow) >= 2,
        "native_stop_calls_mediaProjection_stop": any(
            "MediaProjection;->stop()V" in e["output"] for e in stop_instructions
        ),
        "native_stop_closes_ImageReader": any(
            "ImageReader;->close()V" in e["output"] for e in stop_instructions
        ),
    }

    # Keep evidence compact: do not embed the full disassembly of every method.
    key_methods = ["stop()V", "initVirtualDisplay(IIIIII)Z", "refreshVirtualDisplay(IIIII)Z", "fromIntent(Landroid/content/Intent;)Lorg/autojs/autojspro/v8/api/media/NativeMediaProjection;"]
    compact_methods = {}
    for k in key_methods:
        if k in methods:
            compact_methods[k] = methods[k]["instructions"]

    return {
        "dex_name": dex_name,
        "dex_sha256": sha256(dex_bytes),
        "class": TARGET_CLASS,
        "superclass": cls.get_superclassname(),
        "interfaces": list(cls.get_interfaces()),
        "fields": fields,
        "field_refs": field_refs,
        "release_refs": release_refs,
        "non_null_virtualDisplay_writes": non_null_virtual_display_writes,
        "createVirtualDisplay_context": create_context,
        "createVirtualDisplay_raw_bytes": raw_window,
        "stop_release_context": stop_if_context,
        "fromIntent_flow": from_intent_flow,
        "register_callback_refs": register_callback_refs,
        "instruction_counts": {k: v["instruction_count"] for k, v in methods.items() if "instruction_count" in v},
        "key_method_instructions": compact_methods,
        "checks": checks,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apk", required=True, help="path to locally pulled Bot.js 1.0.4 base.apk (read-only)")
    ap.add_argument("--out", help="write JSON report to this path")
    ap.add_argument("--skip-dex", action="store_true", help="skip optional androguard DEX inspection")
    args = ap.parse_args()

    import zipfile

    with open(args.apk, "rb") as f:
        apk_bytes = f.read()
    apk_hash = sha256(apk_bytes)
    zf = zipfile.ZipFile(args.apk)
    assets = analyze_assets(zf)
    media_js = zf.read(ASSET_PATHS["media_projection.js"]).decode("utf-8")
    access_js = zf.read(ASSET_PATHS["accessibility.js"]).decode("utf-8")
    types = zf.read(ASSET_PATHS["libautojs9.d.ts"]).decode("utf-8")

    js_findings = analyze_media_projection_js(media_js)
    type_findings = analyze_types(types)
    access_findings = analyze_accessibility_js(access_js)

    dex_findings: Dict[str, Any] = {"skipped": True}
    if not args.skip_dex:
        dex_findings = analyze_dex(zf)
        dex_findings["skipped"] = False

    report: Dict[str, Any] = {
        "audit": "phase-2b-2-2-botjs-native-lifecycle",
        "generated_at_utc": _dt.datetime.now(_dt.timezone.utc).isoformat(),
        "read_only": True,
        "apk": {
            "path": os.path.abspath(args.apk),
            "size_bytes": len(apk_bytes),
            "sha256": apk_hash,
            "expected_sha256": EXPECTED_APK_SHA256,
            "sha256_matches_expected": apk_hash.lower() == EXPECTED_APK_SHA256.lower(),
        },
        "assets": assets,
        "media_projection_js": js_findings,
        "type_declarations": type_findings,
        "accessibility_js_takeScreenshot": access_findings,
        "dex": dex_findings,
    }
    report["checks"] = {
        "apk_sha256_matches": report["apk"]["sha256_matches_expected"],
        "media_js_sha256_matches": assets["media_projection.js"].get("sha256_matches_expected", False),
        "types_sha256_matches": assets["libautojs9.d.ts"].get("sha256_matches_expected", False),
        "api_index_sha256_matches": assets["api_index.json"].get("sha256_matches_expected", False),
    }
    if not args.skip_dex:
        report["checks"].update({("dex_" + k): v for k, v in dex_findings["checks"].items()})

    text = json.dumps(report, ensure_ascii=False, indent=2)
    if args.out:
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text + "\n")
    print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())