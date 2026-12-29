#!/usr/bin/env python3
"""Static-only evidence collector for Phase 2B.3.6.1.

Reads local APK/DEX/JS assets and existing Phase 2B.3.6 / Phase 2B.3.5 files.
Never contacts ADB, a device, Bot.js runtime, or any input API.
"""
import hashlib
import io
import json
import logging
import re
import struct
import zipfile
from pathlib import Path

logging.disable(logging.CRITICAL)
from loguru import logger  # noqa: E402
logger.remove()
from androguard.core.dex import DEX  # noqa: E402
from androguard.core.axml import AXMLPrinter  # noqa: E402

ROOT = Path(r"D:\MiniGameBot")
PHASE_DIR = ROOT / "tests" / "actions" / "device_input_test" / "phase_2b_3_6_1"
EVIDENCE_DIR = PHASE_DIR / "evidence"
PHASE36_DIR = ROOT / "tests" / "actions" / "device_input_test" / "phase_2b_3_6"
PHASE35_DIR = ROOT / "tests" / "actions" / "device_readiness_audit" / "phase_2b_3_5"
APK_PATH = Path(r"D:\botjs\audit\org.botjs.app-1.0.4-base.apk")
PRIOR_ASSET_COPY = Path(r"D:\botjs\audit\binding\accessibility.js")
BASELINE_COMMIT = "830a2a783c5abfc985818b27edd34829d43e849e"
BOTJS_APK_SHA256 = "07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175"
TARGET_POINT = (360, 240)


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def sha256_file(path):
    return sha256_bytes(Path(path).read_bytes())


def write_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def class_method(m):
    code = m.get_code()
    result = {
        "name": m.get_name(),
        "descriptor": m.get_descriptor(),
        "access": str(m.get_access_flags_string()),
        "instruction_count": 0,
        "instructions": [],
    }
    if code is not None:
        ins = []
        for idx, i in enumerate(code.get_bc().get_instructions()):
            ins.append({
                "index": idx,
                "opcode": i.get_name(),
                "output": i.get_output(),
            })
        result["instruction_count"] = len(ins)
        result["instructions"] = ins
    return result


def class_record(c, dex_name, include_all_methods=True, include_bytecode_names=None):
    methods = {}
    for m in c.get_methods():
        key = m.get_name() + m.get_descriptor()
        if include_all_methods or (include_bytecode_names is not None and m.get_name() in include_bytecode_names):
            methods[key] = class_method(m)
        elif include_all_methods:
            methods[key] = {
                "name": m.get_name(),
                "descriptor": m.get_descriptor(),
                "access": str(m.get_access_flags_string()),
                "instruction_count": len(list(m.get_code().get_bc().get_instructions())) if m.get_code() else 0,
            }
    return {
        "dex_file": dex_name,
        "class": c.get_name(),
        "superclass": c.get_superclassname(),
        "methods": methods,
    }


def parse_class_file(data):
    """Minimal JVM class parser for public static final int fields + method access flags."""
    p = 8
    n = struct.unpack_from(">H", data, p)[0]
    p += 2
    cp = [None] * n
    i = 1
    while i < n:
        tag = data[p]
        p += 1
        if tag == 1:
            l = struct.unpack_from(">H", data, p)[0]
            p += 2
            cp[i] = ("U", data[p:p + l].decode("utf-8", "replace"))
            p += l
        elif tag in (3, 4):
            cp[i] = ("N", struct.unpack_from(">i" if tag == 3 else ">f", data, p)[0])
            p += 4
        elif tag in (5, 6):
            cp[i] = ("N", struct.unpack_from(">q" if tag == 5 else ">d", data, p)[0])
            p += 8
            i += 2
            continue
        elif tag in (7, 8, 16, 19, 20):
            cp[i] = ("X", struct.unpack_from(">H", data, p)[0])
            p += 2
        elif tag in (9, 10, 11, 12, 17, 18):
            cp[i] = ("R", struct.unpack_from(">HH", data, p))
            p += 4
        elif tag == 15:
            cp[i] = ("M", data[p:p + 3])
            p += 3
        else:
            raise ValueError(("unexpected class tag", tag, i, p))
        i += 1
    access, this_class, super_class, icnt = struct.unpack_from(">HHHH", data, p)
    p += 8
    p += 2 * icnt

    def skip_attrs(cnt):
        nonlocal p
        res = []
        for _ in range(cnt):
            ni, l = struct.unpack_from(">HI", data, p)
            p += 6
            val = data[p:p + l]
            p += l
            res.append((cp[ni][1], val))
        return res

    fields = []
    fcnt = struct.unpack_from(">H", data, p)[0]
    p += 2
    for _ in range(fcnt):
        acc, ni, di, ac = struct.unpack_from(">HHHH", data, p)
        p += 8
        at = skip_attrs(ac)
        cv = None
        for an, av in at:
            if an == "ConstantValue":
                cv = cp[struct.unpack_from(">H", av, 0)[0]][1]
        fields.append({"name": cp[ni][1], "descriptor": cp[di][1], "access": acc, "constant": cv})

    methods = []
    mcnt = struct.unpack_from(">H", data, p)[0]
    p += 2
    for _ in range(mcnt):
        acc, ni, di, ac = struct.unpack_from(">HHHH", data, p)
        p += 8
        skip_attrs(ac)
        methods.append({"name": cp[ni][1], "descriptor": cp[di][1], "access": acc})
    return fields, methods


def line_excerpt(text, start, end):
    lines = text.splitlines()
    return "\n".join(f"{i}: {lines[i - 1]}" for i in range(start, min(end, len(lines)) + 1))


def window_contains(w, x, y):
    b = w.get("bounds") or {}
    return b.get("left", 0) <= x < b.get("right", 0) and b.get("top", 0) <= y < b.get("bottom", 0)


def main():
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    apk_bytes = APK_PATH.read_bytes()
    apk_sha = sha256_bytes(apk_bytes)
    assert apk_sha == BOTJS_APK_SHA256, apk_sha
    z = zipfile.ZipFile(io.BytesIO(apk_bytes))

    asset_entry = "assets/v8/built_in_modules/accessibility.js"
    asset_bytes = z.read(asset_entry)
    asset_text = asset_bytes.decode("utf-8", "replace")
    asset_sha = sha256_bytes(asset_bytes)

    # 1. asset excerpts
    ranges = [
        ("globals_and_callback_class", 33, 36),
        ("GestureResultCallback_lookup", 57, 59),
        ("root/service/requiresService", 330, 366),
        ("TAB_TIMEOUT_and_click", 412, 433),
        ("longClick_and_press", 434, 480),
        ("swipe_performGesture_performGestures", 504, 573),
        ("performGlobalAction", 589, 597),
        ("StrokeDescription", 1176, 1205),
    ]
    excerpt_lines = [
        "Static excerpts from Bot.js APK asset: assets/v8/built_in_modules/accessibility.js",
        f"APK SHA-256: {apk_sha}",
        f"Asset bytes: {len(asset_bytes)}; Asset SHA-256: {asset_sha}",
        "Full asset is read-only from the APK; only selected line-numbered excerpts are reproduced here.",
        "",
    ]
    for title, a, b in ranges:
        excerpt_lines.append(f"=== {title} (lines {a}-{b}) ===")
        excerpt_lines.append(line_excerpt(asset_text, a, b))
        excerpt_lines.append("")
    (EVIDENCE_DIR / "botjs_asset_excerpts.txt").write_text("\n".join(excerpt_lines), encoding="utf-8")

    # 2. DEX scan of Bot.js root classes*.dex
    root_dex_names = sorted(
        [n for n in z.namelist() if re.match(r"^classes\d*\.dex$", n)],
        key=lambda s: (s != "classes.dex", int(re.search(r"classes(\d+)", s).group(1)) if re.search(r"classes(\d+)", s) else 0),
    )
    root_scan = {
        "dex_files": [],
        "classes_defining_dispatchGesture": [],
        "classes_defining_stardust_AccessibilityService": [],
        "dex_entries_referencing_stardust_AccessibilityService": [],
        "classes_defining_GestureResultCallback": [],
        "classes_defining_NoMemoryLeakAccessibilityService": [],
    }
    interesting = {}
    descriptors = {
        "GestureResultCallback": "Lorg/autojs/autojspro/v8/api/accessibility/GestureResultCallback;",
        "IGestureResultCallback": "Lorg/autojs/autojspro/v8/api/accessibility/IGestureResultCallback;",
        "AccessibilityGlobals": "Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals;",
        "NoMemoryLeakAccessibilityService": "Landroid/accessibilityservice/NoMemoryLeakAccessibilityService;",
        "SelectToSpeakService": "Lcom/google/android/accessibility/selecttospeak/SelectToSpeakService;",
    }
    stardust_desc = "Lcom/stardust/view/accessibility/AccessibilityService;"
    for dex_name in root_dex_names:
        dex_bytes = z.read(dex_name)
        dex_sha = sha256_bytes(dex_bytes)
        d = DEX(dex_bytes)
        classes = d.get_classes()
        root_scan["dex_files"].append({
            "dex": dex_name,
            "size_bytes": len(dex_bytes),
            "sha256": dex_sha,
            "class_count": len(classes),
        })
        if stardust_desc.encode() in dex_bytes:
            root_scan["dex_entries_referencing_stardust_AccessibilityService"].append(dex_name)
        for c in classes:
            cn = c.get_name()
            for m in c.get_methods():
                if m.get_name() == "dispatchGesture":
                    root_scan["classes_defining_dispatchGesture"].append({
                        "dex": dex_name, "class": cn, "method": m.get_descriptor(),
                    })
            if cn == stardust_desc:
                root_scan["classes_defining_stardust_AccessibilityService"].append(dex_name)
            if cn == descriptors["GestureResultCallback"]:
                root_scan["classes_defining_GestureResultCallback"].append(dex_name)
            if cn == descriptors["NoMemoryLeakAccessibilityService"]:
                root_scan["classes_defining_NoMemoryLeakAccessibilityService"].append(dex_name)
            if cn in descriptors.values():
                key = next(k for k, v in descriptors.items() if v == cn)
                if key not in interesting:
                    if key in ("GestureResultCallback", "IGestureResultCallback", "NoMemoryLeakAccessibilityService"):
                        interesting[key] = class_record(c, dex_name, include_bytecode_names=None)
                    elif key == "SelectToSpeakService":
                        interesting[key] = class_record(c, dex_name, include_all_methods=True)
                    elif key == "AccessibilityGlobals":
                        interesting[key] = class_record(c, dex_name, include_all_methods=False,
                                                        include_bytecode_names={"getService"})
    # Ensure AccessibilityGlobals.getService has bytecode (class_record with false only captures selected names)
    # Rebuild AccessibilityGlobals separately for clarity.
    d6 = DEX(z.read("classes6.dex"))
    for c in d6.get_classes():
        if c.get_name() == descriptors["AccessibilityGlobals"]:
            interesting["AccessibilityGlobals"] = class_record(c, "classes6.dex", include_all_methods=False,
                                                              include_bytecode_names={"getService"})
            break

    # 3. Template APK (bundled; only used for class absent from unencrypted root DEX)
    template_entry = "assets/template/template.apk"
    template_bytes = z.read(template_entry)
    template_sha = sha256_bytes(template_bytes)
    tz = zipfile.ZipFile(io.BytesIO(template_bytes))
    template_info = {
        "entry": template_entry,
        "size_bytes": len(template_bytes),
        "sha256": template_sha,
        "note": "Bundled template APK (version 1.0.1) is not the Bot.js 1.0.4 base DEX; "
                "used only as supporting evidence for the stardust runtime superclass absent from the unencrypted base root DEX.",
    }
    t_manifest = AXMLPrinter(tz.read("AndroidManifest.xml")).get_xml().decode("utf-8", "replace")
    m_pkg = re.search(r'package="([^"]+)"', t_manifest)
    m_ver = re.search(r'android:versionName="([^"]+)"', t_manifest)
    template_info["package"] = m_pkg.group(1) if m_pkg else None
    template_info["versionName"] = m_ver.group(1) if m_ver else None
    t_dex_names = sorted([n for n in tz.namelist() if re.match(r"^classes\d*\.dex$", n)])
    template_class = None
    for t_dex in t_dex_names:
        tdb = tz.read(t_dex)
        if stardust_desc.encode() not in tdb:
            continue
        td = DEX(tdb)
        for c in td.get_classes():
            if c.get_name() == stardust_desc:
                rec = class_record(c, t_dex, include_all_methods=True)
                template_class = rec
                rec["dex_sha256"] = sha256_bytes(tdb)
                break
        if template_class:
            break
    template_info["stardust_AccessibilityService"] = template_class
    template_info["stardust_defines_dispatchGesture"] = bool(
        template_class and any(m["name"] == "dispatchGesture" for m in template_class["methods"].values())
    )

    dex_evidence = {
        "apk_sha256": apk_sha,
        "root_dex": root_scan,
        "classes": interesting,
        "template_apk": template_info,
        "notes": [
            "Only apk classes*.dex root files are used for absence checks.",
            "com.stardust.view.accessibility.AccessibilityService is referenced in root DEX but not defined there; "
            "exact definition in the protected Bot.js runtime is not present in unencrypted root DEX.",
            "The bundled template APK definition is labeled as supporting evidence, not exact Bot.js 1.0.4 protected bytecode.",
        ],
    }
    write_json(EVIDENCE_DIR / "botjs_dex_evidence.json", dex_evidence)

    # 4. Android compile stub capabilities + method final flags
    jar = zipfile.ZipFile(io.BytesIO(z.read("assets/aapt/android.jar")))
    jar_bytes = z.read("assets/aapt/android.jar")
    fields_info, _ = parse_class_file(jar.read("android/accessibilityservice/AccessibilityServiceInfo.class"))
    capabilities = {f["name"]: f["constant"] for f in fields_info
                    if f["name"].startswith("CAPABILITY_") and isinstance(f["constant"], int)}
    fields_as, methods_as = parse_class_file(jar.read("android/accessibilityservice/AccessibilityService.class"))
    gesture_methods = {}
    for m in methods_as:
        if "Gesture" in m["name"] or m["name"] in ("performGlobalAction", "getRootInActiveWindow"):
            gesture_methods[m["name"] + m["descriptor"]] = {
                "access_flags_hex": hex(m["access"]),
                "final": bool(m["access"] & 0x10),
            }
    pre_dumpsys_path = PHASE36_DIR / "evidence" / "run1" / "pre_dumpsys_accessibility_relevant.txt"
    pre_dumpsys_lines = pre_dumpsys_path.read_text(encoding="utf-8", errors="replace").splitlines()
    botjs_line = next((l for l in pre_dumpsys_lines if "label=Bot.js" in l), None)
    m_cap = re.search(r"capabilities=(\d+)", botjs_line or "")
    capabilities_decimal = int(m_cap.group(1)) if m_cap else None
    cap_perform = capabilities.get("CAPABILITY_CAN_PERFORM_GESTURES")
    android_api = {
        "androidJarEntry": "assets/aapt/android.jar",
        "androidJarSizeBytes": len(jar_bytes),
        "androidJarSha256": sha256_bytes(jar_bytes),
        "note": "Capability constants and final method flags are parsed from the APK-bundled compile stub android.jar.",
        "AccessibilityServiceInfo_capabilities": capabilities,
        "AccessibilityService_gesture_related_methods": gesture_methods,
        "dumpsys_phase_2b_3_6": {
            "source": str(pre_dumpsys_path.relative_to(ROOT)),
            "source_sha256": sha256_file(pre_dumpsys_path),
            "botjs_line": botjs_line,
            "botjs_capabilities_decimal": capabilities_decimal,
            "botjs_capabilities_hex": hex(capabilities_decimal) if capabilities_decimal is not None else None,
            "CAPABILITY_CAN_PERFORM_GESTURES_constant": cap_perform,
            "capabilities_has_canPerformGestures": (capabilities_decimal is not None and cap_perform is not None
                                                    and bool(capabilities_decimal & cap_perform)),
        },
    }
    write_json(EVIDENCE_DIR / "android_api_evidence.json", android_api)

    # 5. Phase 2B.3.6 recorded state extraction
    raw_path = PHASE36_DIR / "evidence" / "run1" / "device_single_tap_raw.result.json"
    raw = json.loads(raw_path.read_text(encoding="utf-8"))
    pre_windows = raw["preflight"]["uiTree"]["windows"]["list"]
    final_windows = raw["finalUiTree"]["windows"]["list"]
    def window_summary(w):
        return {
            "index": w.get("index"), "id": w.get("id"), "title": w.get("title"),
            "type": w.get("type"), "typeName": w.get("typeName"), "active": w.get("active"),
            "layer": w.get("layer"), "bounds": w.get("bounds"),
            "contains_target_point": window_contains(w, *TARGET_POINT),
        }
    snapshots = raw["observation"]["snapshots"]
    snap_summary = []
    for s in snapshots:
        snap_summary.append({
            "observationIndex": s.get("observationIndex"),
            "actualOffsetMs": s.get("actualOffsetMs"),
            "ok": s.get("ok"),
            "clickCount": s.get("parsed", {}).get("clickCount"),
            "clickCountMin": s.get("parsed", {}).get("clickCountMin"),
            "clickCountMax": s.get("parsed", {}).get("clickCountMax"),
            "lastEventText": s.get("parsed", {}).get("lastEventText"),
            "lastEventDesc": s.get("parsed", {}).get("lastEventDesc"),
            "bPass": s.get("checks", {}).get("bPass"),
            "otherZero": s.get("checks", {}).get("otherZero"),
            "noClickOver1": s.get("checks", {}).get("noClickOverOne", s.get("checks", {}).get("noClickOver1")),
        })
    final_target_nodes = raw["finalUiTree"]["traversal"]["targetNodes"]
    recorded = {
        "source_files": {
            str(raw_path.relative_to(ROOT)): sha256_file(raw_path),
            "tests/actions/device_input_test/phase_2b_3_6/action_result.json": sha256_file(PHASE36_DIR / "action_result.json"),
            "tests/actions/device_input_test/phase_2b_3_6/action_status_before.json": sha256_file(PHASE36_DIR / "action_status_before.json"),
            "tests/actions/device_input_test/phase_2b_3_6/action_status_after.json": sha256_file(PHASE36_DIR / "action_status_after.json"),
            "tests/actions/device_input_test/phase_2b_3_6/observation_result.json": sha256_file(PHASE36_DIR / "observation_result.json"),
            "tests/actions/device_input_test/phase_2b_3_6/post_action_ui_tree.json": sha256_file(PHASE36_DIR / "post_action_ui_tree.json"),
            "tests/actions/device_input_test/phase_2b_3_6/result_summary.json": sha256_file(PHASE36_DIR / "result_summary.json"),
            "reports/phase-2b-3-6-controlled-single-tap.md": sha256_file(ROOT / "reports" / "phase-2b-3-6-controlled-single-tap.md"),
        },
        "baseline": {
            "phase2b36BaselineCommit": raw.get("baselineCommit"),
            "phase2b361AnalysisBaselineCommit": BASELINE_COMMIT,
            "runtime": raw.get("runtime"),
        },
        "preflight": {
            "accessibility_settings": raw["preflight"]["accessibility"]["settings"] if "accessibility" in raw["preflight"] else None,
            "dumpsysRelevant": raw["preflight"]["accessibility"].get("dumpsysRelevant") if raw["preflight"].get("accessibility") else None,
            "screen": raw["preflight"].get("deviceInfo", {}).get("screen"),
            "target": raw["preflight"].get("target"),
            "windows_count": raw["preflight"]["uiTree"]["windows"]["count"],
            "windows": [window_summary(w) for w in pre_windows],
        },
        "action_call": {
            "called": raw["actionCall"].get("called"),
            "callCount": raw["actionCall"].get("callCount"),
            "requested": raw["actionCall"].get("requested"),
            "callStartedAt": raw["actionCall"].get("callStartedAt"),
            "callReturnedAt": raw["actionCall"].get("callReturnedAt"),
            "callDurationMs": raw["actionCall"].get("callDurationMs"),
            "promiseResolved": raw["actionCall"].get("promiseResolved"),
            "promiseRejected": raw["actionCall"].get("promiseRejected"),
            "apiResult": raw["actionCall"].get("apiResult"),
            "error": raw["actionCall"].get("error"),
            "apiResult_ok": (raw["actionCall"].get("apiResult") or {}).get("ok"),
            "apiResult_result": (raw["actionCall"].get("apiResult") or {}).get("result"),
            "apiResult_kind": (raw["actionCall"].get("apiResult") or {}).get("kind"),
            "backendDurationMs": (raw["actionCall"].get("apiResult") or {}).get("backendDurationMs"),
            "totalDurationMs": (raw["actionCall"].get("apiResult") or {}).get("totalDurationMs"),
        },
        "status_after": {
            "actionStatusAfterCall": raw.get("actionStatusAfterCall"),
            "actionStatusFinal": raw.get("actionStatusFinal"),
        },
        "observation": {
            "summary": raw["observation"].get("summary"),
            "snapshotCount": len(snapshots),
            "snapshots": snap_summary,
            "finalUiTreeCapturedAt": raw["finalUiTree"].get("capturedAt"),
            "finalUiTreeOk": raw["finalUiTree"].get("ok"),
            "finalUiTreeParsed": raw["finalUiTree"].get("parsed"),
            "finalUiTreeChecks": raw["finalUiTree"].get("checks"),
            "finalTargetNodes": final_target_nodes,
        },
        "final_windows": {
            "count": raw["finalUiTree"]["windows"]["count"],
            "windows": [window_summary(w) for w in final_windows],
        },
        "safety": raw.get("safety"),
        "stopConditions": raw.get("stopConditions"),
        "errors": raw.get("errors"),
        "overallStatus": raw.get("overallStatus"),
    }
    write_json(EVIDENCE_DIR / "phase_2b_3_6_recorded_state.json", recorded)

    # 6. Test UI static facts and source hashes
    java_path = PHASE35_DIR / "app" / "src" / "main" / "java" / "org" / "minigamebot" / "testui" / "SafetyTestActivity.java"
    xml_path = PHASE35_DIR / "app" / "src" / "main" / "res" / "layout" / "activity_safety_test.xml"
    manifest_path = PHASE35_DIR / "app" / "src" / "main" / "AndroidManifest.xml"
    build_apk_path = PHASE35_DIR / "app" / "build" / "outputs" / "apk" / "release" / "app-release.apk"
    audit_json_path = PHASE35_DIR / "apk_manifest_audit.json"
    audit_md_path = PHASE35_DIR / "apk_static_audit.md"
    java_text = java_path.read_text(encoding="utf-8")
    xml_text = xml_path.read_text(encoding="utf-8")
    manifest_text = manifest_path.read_text(encoding="utf-8")
    audit_json = json.loads(audit_json_path.read_text(encoding="utf-8"))
    ui_facts = {
        "source_files": {
            str(java_path.relative_to(ROOT)): sha256_file(java_path),
            str(xml_path.relative_to(ROOT)): sha256_file(xml_path),
            str(manifest_path.relative_to(ROOT)): sha256_file(manifest_path),
            str(audit_json_path.relative_to(ROOT)): sha256_file(audit_json_path),
            str(audit_md_path.relative_to(ROOT)): sha256_file(audit_md_path),
            str(build_apk_path.relative_to(ROOT)): sha256_file(build_apk_path),
            "tests/actions/device_readiness_audit/phase_2b_3_5/ui_tree_readonly_result.json": sha256_file(PHASE35_DIR / "ui_tree_readonly_result.json"),
        },
        "recorded_target": {
            "id": "btnClick",
            "bounds": {"left": 48, "top": 184, "right": 672, "bottom": 296},
            "point": {"x": TARGET_POINT[0], "y": TARGET_POINT[1]},
            "pointInsideBounds": 48 <= TARGET_POINT[0] < 672 and 184 <= TARGET_POINT[1] < 296,
            "isCenter": TARGET_POINT == (360, 240),
            "preflightTarget": raw["preflight"].get("target"),
            "finalTarget": {
                "text": final_target_nodes["btnClick"]["text"],
                "contentDescription": final_target_nodes["btnClick"]["contentDescription"],
                "bounds": final_target_nodes["btnClick"]["bounds"],
                "clickable": final_target_nodes["btnClick"]["clickable"],
                "enabled": final_target_nodes["btnClick"]["enabled"],
                "visibleToUser": final_target_nodes["btnClick"]["visibleToUser"],
            },
        },
        "source_review": {
            "listener_snippet_lines_72_79": line_excerpt(java_text, 72, 79),
            "renderState_snippet_lines_276_303": line_excerpt(java_text, 276, 303),
            "xml_btnClick_lines_30_41": line_excerpt(xml_text, 30, 41),
            "manifest_lines_1_17": line_excerpt(manifest_text, 1, 17),
            "patterns": {
                "setOnClickListener_count": len(re.findall(r"setOnClickListener", java_text)),
                "setOnTouchListener_count": len(re.findall(r"setOnTouchListener", java_text)),
                "setEnabled_false_present": bool(re.search(r"setEnabled\s*\(\s*false", java_text)),
                "setVisibility_present": bool(re.search(r"setVisibility", java_text)),
                "WindowManager_present": bool(re.search(r"WindowManager|TYPE_APPLICATION_OVERLAY", java_text)),
                "dispatchGesture_present": bool(re.search(r"dispatchGesture", java_text)),
                "performAction_present": bool(re.search(r"performAction", java_text)),
                "MotionEvent_obtain_or_inject_present": bool(re.search(r"MotionEvent\.obtain|injectInputEvent|Runtime\.exec|ProcessBuilder", java_text)),
            },
            "listenerLocations": {
                "btnClick_setOnClickListener": "SafetyTestActivity.java lines 72-79",
                "btnLongPress_setOnLongClickListener": "SafetyTestActivity.java lines 81-89",
                "btnLongPress_setOnClickListener": "SafetyTestActivity.java lines 91-98",
                "viewPressPad_setOnTouchListener": "SafetyTestActivity.java lines 100-131",
                "viewGesturePad_setOnTouchListener": "SafetyTestActivity.java lines 133-221",
                "root_or_parent_touch_listener": "none in source",
            },
        },
        "apk_static_audit": {
            "apkSha256": audit_json.get("apk", {}).get("sha256"),
            "apkSizeBytes": audit_json.get("apk", {}).get("sizeBytes"),
            "overallStatus": audit_json.get("overallStatus"),
            "checks": audit_json.get("checks"),
            "manifest": audit_json.get("manifest"),
            "sourceSafetyReview": audit_json.get("sourceSafetyReview"),
        },
    }
    write_json(EVIDENCE_DIR / "test_ui_static_facts.json", ui_facts)

    # 7. Source inventory
    inventory = {
        "phase": "Phase 2B.3.6.1 — Accessibility Click Static Root-Cause Investigation",
        "analysisMode": "STATIC_ONLY_NO_DEVICE",
        "baselineCommit": BASELINE_COMMIT,
        "botjs": {
            "apkPath": str(APK_PATH),
            "apkSizeBytes": len(apk_bytes),
            "apkSha256": apk_sha,
            "versionName": "1.0.4",
            "versionCode": 10004,
            "assetEntry": asset_entry,
            "assetSizeBytes": len(asset_bytes),
            "assetSha256": asset_sha,
            "priorExtractedCopyPath": str(PRIOR_ASSET_COPY),
            "priorExtractedCopySha256": sha256_file(PRIOR_ASSET_COPY),
            "priorExtractedCopyMatchesApkAsset": sha256_file(PRIOR_ASSET_COPY) == asset_sha,
            "rootDexFiles": root_dex_names,
            "rootDexCount": len(root_dex_names),
        },
        "bundledTemplateApk": {
            "entry": template_entry,
            "sizeBytes": len(template_bytes),
            "sha256": template_sha,
            "package": template_info.get("package"),
            "versionName": template_info.get("versionName"),
        },
        "androidJar": {
            "entry": "assets/aapt/android.jar",
            "sizeBytes": len(jar_bytes),
            "sha256": sha256_bytes(jar_bytes),
        },
        "repoBaselineFileHashes": {
            "platform/actions.js": sha256_file(ROOT / "platform" / "actions.js"),
            "platform/device.js": sha256_file(ROOT / "platform" / "device.js"),
        },
        "phase2b35TestUiApk": {
            "path": str(build_apk_path.relative_to(ROOT)),
            "sizeBytes": build_apk_path.stat().st_size,
            "sha256": sha256_file(build_apk_path),
            "matchesPhase2b35Audit": sha256_file(build_apk_path) == audit_json.get("apk", {}).get("sha256"),
        },
        "generatedBy": "evidence/collect_static_evidence.py",
        "deviceAccess": "NONE",
        "inputApiCalls": "NONE",
    }
    write_json(EVIDENCE_DIR / "source_inventory.json", inventory)
    print("Wrote static evidence files to", EVIDENCE_DIR)


if __name__ == "__main__":
    main()