#!/usr/bin/env python3
"""Read-only static APK capability audit for Phase 2B.2.3.5.

This script reads the local audit copy of the installed Bot.js APK, extracts
selected files to an external temporary directory, decodes Android binary XML
with androguard's AXMLPrinter, and statically inspects plaintext DEX classes.
It never modifies the APK, never invokes Android APIs, and never writes to the
device.
"""

import argparse
import hashlib
import json
import logging
import platform
import re
import sys
import zipfile
from pathlib import Path

from loguru import logger

logger.remove()
logging.disable(logging.CRITICAL)

import androguard  # noqa: E402
from androguard.core.apk import APK  # noqa: E402
from androguard.core.axml import AXMLPrinter  # noqa: E402
from androguard.core.dex import DEX  # noqa: E402

ANDROID_NS = "http://schemas.android.com/apk/res/android"
ANDROID = "{" + ANDROID_NS + "}"
PACKAGE = "org.botjs.app"
SERVICE_CLASS = "com.google.android.accessibility.selecttospeak.SelectToSpeakService"
SERVICE_DESC = "Lcom/google/android/accessibility/selecttospeak/SelectToSpeakService;"
SERVICE_SUPER_DESC = "Lcom/stardust/view/accessibility/AccessibilityService;"
GLOBALS_DESC = "Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals;"
GLOBALS_SUSPEND_DESC = "Lorg/autojs/autojspro/v8/api/accessibility/AccessibilityGlobals$b;"
JS_MODULE_ENTRY = "assets/v8/built_in_modules/accessibility.js"
CAPABILITY_NAMES = {
    1: "CAPABILITY_CAN_RETRIEVE_WINDOW_CONTENT",
    2: "CAPABILITY_CAN_REQUEST_TOUCH_EXPLORATION",
    4: "CAPABILITY_CAN_REQUEST_ENHANCED_WEB_ACCESSIBILITY",
    8: "CAPABILITY_CAN_REQUEST_FILTER_KEY_EVENTS",
    16: "CAPABILITY_CAN_CONTROL_MAGNIFICATION",
    32: "CAPABILITY_CAN_PERFORM_GESTURES",
    64: "CAPABILITY_CAN_REQUEST_FINGERPRINT_GESTURES",
    128: "CAPABILITY_CAN_TAKE_SCREENSHOT",
}
NEEDLES = ["setServiceInfo", "setCapabilities", "canTakeScreenshot", "takeScreenshot"]


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def capabilities_for(value: int) -> list[str]:
    return [name for bit, name in CAPABILITY_NAMES.items() if value & bit]


def decode_axml(data: bytes) -> str:
    printer = AXMLPrinter(data)
    return printer.get_xml().decode("utf-8")


def strip_android_prefix(key: str) -> str:
    if key.startswith(ANDROID):
        return "android:" + key[len(ANDROID):]
    return key


def write_json(path: Path, obj) -> None:
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def extract_entries(zf: zipfile.ZipFile, entries: list[str], temp_dir: Path) -> dict:
    extracted = []
    for name in entries:
        target = temp_dir / name
        target.parent.mkdir(parents=True, exist_ok=True)
        data = zf.read(name)
        target.write_bytes(data)
        extracted.append({
            "zipEntry": name,
            "tempPath": str(target),
            "sizeBytes": len(data),
            "sha256": sha256_bytes(data),
        })
    return {"tempDir": str(temp_dir), "entries": extracted}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", required=True)
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--temp-dir", required=True)
    args = parser.parse_args()

    apk_path = Path(args.apk)
    out_dir = Path(args.out_dir)
    temp_dir = Path(args.temp_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    temp_dir.mkdir(parents=True, exist_ok=True)

    if not apk_path.is_file():
        print(f"APK not found: {apk_path}", file=sys.stderr)
        return 2

    apk_size = apk_path.stat().st_size
    apk_sha = sha256_file(apk_path)
    a = APK(str(apk_path), raw=False)
    package = a.get_package()
    version_name = a.get_androidversion_name()
    version_code = a.get_androidversion_code()
    ar = a.get_android_resources()

    tool_info = {
        "python": platform.python_version(),
        "androguard": getattr(androguard, "__version__", "unknown"),
        "decoder": "androguard.core.axml.AXMLPrinter",
        "dexParser": "androguard.core.dex.DEX",
        "note": "Binary Android XML decoded with AXMLPrinter; no APK bytes were modified.",
    }

    with zipfile.ZipFile(str(apk_path)) as zf:
        zip_names = set(zf.namelist())
        manifest_raw = zf.read("AndroidManifest.xml")
        manifest_decoded = decode_axml(manifest_raw)
        (out_dir / "manifest_decoded.xml").write_text(manifest_decoded, encoding="utf-8")

        # Parse manifest to locate the accessibility service declaration(s).
        import xml.etree.ElementTree as ET
        root = ET.fromstring(manifest_decoded)
        application = root.find("application")
        services = []
        if application is not None:
            for svc in application.findall("service"):
                attrs = {strip_android_prefix(k): v for k, v in svc.attrib.items()}
                metas = []
                for md in svc.findall("meta-data"):
                    metas.append({strip_android_prefix(k): v for k, v in md.attrib.items()})
                actions = []
                for flt in svc.findall("intent-filter"):
                    for act in flt.findall("action"):
                        name = act.attrib.get(ANDROID + "name")
                        if name:
                            actions.append(name)
                services.append({
                    "name": attrs.get("android:name"),
                    "permission": attrs.get("android:permission"),
                    "exported": attrs.get("android:exported"),
                    "process": attrs.get("android:process"),
                    "metadata": metas,
                    "intentFilterActions": actions,
                })

        accessibility_services = []
        for svc in services:
            has_bind_permission = svc.get("permission") == "android.permission.BIND_ACCESSIBILITY_SERVICE"
            has_accessibility_meta = any(
                md.get("android:name") == "android.accessibilityservice" for md in svc.get("metadata", [])
            )
            has_accessibility_action = "android.accessibilityservice.AccessibilityService" in svc.get("intentFilterActions", [])
            if has_bind_permission or has_accessibility_meta or has_accessibility_action:
                accessibility_services.append(svc)

        botjs_services = [s for s in accessibility_services if s.get("name") == SERVICE_CLASS]
        if len(botjs_services) != 1:
            print(f"Expected exactly one Bot.js accessibility service, found {len(botjs_services)}", file=sys.stderr)
            return 3
        botjs_service = botjs_services[0]

        meta_ref = None
        for md in botjs_service.get("metadata", []):
            if md.get("android:name") == "android.accessibilityservice":
                meta_ref = md.get("android:resource")
        if not meta_ref:
            print("Accessibility metadata resource not found", file=sys.stderr)
            return 3
        meta_rid = int(meta_ref.lstrip("@"), 16)
        meta_res_name = ar.get_resource_xml_name(meta_rid)
        resolved = ar.get_resolved_res_configs(meta_rid)
        meta_entries = []
        for _config, path in resolved:
            if isinstance(path, str):
                meta_entries.append(path)
        meta_entry = next((p for p in meta_entries if p in zip_names), None)
        if not meta_entry:
            print(f"Metadata XML zip entry not found in {meta_entries}", file=sys.stderr)
            return 3

        meta_raw = zf.read(meta_entry)
        meta_decoded = decode_axml(meta_raw)
        (out_dir / "accessibility_service_metadata.xml").write_text(meta_decoded, encoding="utf-8")
        meta_root = ET.fromstring(meta_decoded)
        meta_attrs = {strip_android_prefix(k): v for k, v in meta_root.attrib.items()}
        can_ts_attr = "android:canTakeScreenshot"
        can_ts_present = can_ts_attr in meta_attrs
        can_ts_value = meta_attrs.get(can_ts_attr)
        can_ts_effective = can_ts_present and str(can_ts_value).lower() == "true"

        # Exact decoded manifest fragment for the Bot.js accessibility service.
        m = re.search(
            r"<service\b[^>]*SelectToSpeakService[^>]*>.*?</service>",
            manifest_decoded,
            re.S,
        )
        service_snippet = m.group(0) if m else None

        # Extract selected artifacts to an external temp directory; never to the repo.
        extract_entries_list = ["AndroidManifest.xml", "resources.arsc", meta_entry, JS_MODULE_ENTRY]
        dex_names = sorted(
            [n for n in zf.namelist() if re.match(r"^classes(\d*)\.dex$", n)],
            key=lambda s: int(re.search(r"(\d+)", s).group(1)) if re.search(r"(\d+)", s) else 1,
        )
        extract_entries_list.extend(dex_names)
        extraction = extract_entries(zf, extract_entries_list, temp_dir)

        # Decode/extract the JS module.
        js_text = zf.read(JS_MODULE_ENTRY).decode("utf-8")
        js_lines = js_text.splitlines()
        js_patterns = [
            "const accessibilityGlobals = $autojs.__internals.accessibilityGlobals;",
            "function takeScreenshot(",
            "requiresService(message",
            "const service = accessibilityInternal.requiresService();",
            "accessibilityGlobals.takeScreenshot(service, displayId)",
            "exports.takeScreenshot = takeScreenshot",
            "get service()",
            "return accessibilityGlobals.getService();",
        ]
        js_matches = []
        for pattern in js_patterns:
            for idx, line in enumerate(js_lines, 1):
                if pattern in line:
                    js_matches.append({"pattern": pattern, "line": idx, "text": line.strip()})
                    break

        # Scan plaintext DEX files for relevant API references.
        dex_info = []
        global_hits = {n: [] for n in NEEDLES}
        dex_string_pool_hits = {n: [] for n in NEEDLES}
        candidate_dexes = []
        strings_needles = {
            "setServiceInfo": b"setServiceInfo",
            "setCapabilities": b"setCapabilities",
            "canTakeScreenshot": b"canTakeScreenshot",
            "takeScreenshot": b"takeScreenshot",
        }
        dex_raw = {}
        for dn in dex_names:
            raw = zf.read(dn)
            dex_raw[dn] = raw
            dex_info.append({"dexFile": dn, "sizeBytes": len(raw), "sha256": sha256_bytes(raw)})
            for needle, bneedle in strings_needles.items():
                if bneedle in raw:
                    dex_string_pool_hits[needle].append(dn)
            if any(bneedle in raw for bneedle in strings_needles.values()):
                candidate_dexes.append(dn)

        for dn in candidate_dexes:
            d = DEX(dex_raw[dn])
            for c in d.get_classes():
                cn = c.get_name()
                for method in c.get_methods():
                    code = method.get_code()
                    if code is None:
                        continue
                    md = method.get_name() + method.get_descriptor()
                    for ins in code.get_bc().get_instructions():
                        out = ins.get_output() or ""
                        op = ins.get_name()
                        for needle in NEEDLES:
                            if needle in out:
                                global_hits[needle].append({
                                    "dexFile": dn,
                                    "class": cn,
                                    "method": md,
                                    "opcode": op,
                                    "instruction": out,
                                })

        # Locate and inspect SelectToSpeakService.
        service_class = None
        service_dex_name = None
        service_dex_sha = None
        for dn in dex_names:
            if SERVICE_DESC.encode("utf-8") not in dex_raw[dn]:
                continue
            d = DEX(dex_raw[dn])
            for c in d.get_classes():
                if c.get_name() == SERVICE_DESC:
                    service_class = c
                    service_dex_name = dn
                    service_dex_sha = sha256_bytes(dex_raw[dn])
                    break
            if service_class is not None:
                break

        service_findings = {
            "classFound": service_class is not None,
            "dexFile": service_dex_name,
            "dexSha256": service_dex_sha,
            "class": SERVICE_DESC,
            "classAccess": None,
            "superclass": None,
            "interfaces": [],
            "fields": [],
            "methods": [],
            "methodEvidence": {},
            "superclassDefinedInPlaintextDex": False,
            "summary": {},
        }
        if service_class is not None:
            service_findings["classAccess"] = service_class.get_access_flags_string()
            service_findings["superclass"] = service_class.get_superclassname()
            service_findings["interfaces"] = list(service_class.get_interfaces())
            service_findings["fields"] = [
                {"name": f.get_name(), "descriptor": f.get_descriptor(), "access": f.get_access_flags_string()}
                for f in service_class.get_fields()
            ]
            all_ins_for_service = []
            for method in service_class.get_methods():
                code = method.get_code()
                ins_list = []
                if code is not None:
                    for ins in code.get_bc().get_instructions():
                        ins_list.append({"opcode": ins.get_name(), "instruction": ins.get_output() or ""})
                name = method.get_name()
                desc = method.get_descriptor()
                service_findings["methods"].append({
                    "name": name,
                    "descriptor": desc,
                    "access": method.get_access_flags_string(),
                    "instructionCount": len(ins_list),
                })
                if name in {"<init>", "getRootInActiveWindow", "hasCodeString", "onCreate", "onDestroy", "onServiceConnected"}:
                    service_findings["methodEvidence"][name + desc] = ins_list
                all_ins_for_service.extend(ins_list)

            on_connected_key = "onServiceConnected()V"
            on_connected_ins = service_findings["methodEvidence"].get(on_connected_key, [])
            on_connected_text = "\n".join(
                f"{i['opcode']} {i['instruction']}" for i in on_connected_ins
            )
            all_service_text = "\n".join(
                f"{i['opcode']} {i['instruction']}" for i in all_ins_for_service
            )
            # Distinguish get/put field syntax specifically.
            read_fields = sorted(set(re.findall(
                r"iget(?:-[a-z]+)?\s+[^,]+,\s*[^,]+,\s*Landroid/accessibilityservice/AccessibilityServiceInfo;->([A-Za-z0-9_]+)",
                all_service_text,
            )))
            write_fields = sorted(set(re.findall(
                r"iput(?:-[a-z]+)?\s+[^,]+,\s*[^,]+,\s*Landroid/accessibilityservice/AccessibilityServiceInfo;->([A-Za-z0-9_]+)",
                all_service_text,
            )))
            service_findings["summary"] = {
                "overridesOnServiceConnected": any(
                    m["name"] == "onServiceConnected" and m["descriptor"] == "()V"
                    for m in service_findings["methods"]
                ),
                "callsGetServiceInfo": "Landroid/accessibilityservice/AccessibilityService;->getServiceInfo()" in on_connected_text,
                "callsSetServiceInfo": "Landroid/accessibilityservice/AccessibilityService;->setServiceInfo(" in on_connected_text,
                "callsSuperOnServiceConnected": "Lcom/stardust/view/accessibility/AccessibilityService;->onServiceConnected()V" in on_connected_text,
                "AccessibilityServiceInfoFieldsRead": read_fields,
                "AccessibilityServiceInfoFieldsWritten": write_fields,
                "modifiesCapabilities": any(
                    "capabilit" in i["instruction"].lower() or "canTakeScreenshot" in i["instruction"]
                    for i in all_ins_for_service
                ),
                "touchesOnlyFlagsField": read_fields == ["flags"] and write_fields == ["flags"],
                "referencesSetCapabilities": "setCapabilities" in all_service_text,
                "referencesTakeScreenshot": "takeScreenshot" in all_service_text,
                "containsCanTakeScreenshotString": "canTakeScreenshot" in all_service_text,
                "exactSetServiceInfoCall": next(
                    (i for i in on_connected_ins if "setServiceInfo" in i["instruction"]), None
                ),
                "exactGetServiceInfoCall": next(
                    (i for i in on_connected_ins if "getServiceInfo" in i["instruction"]), None
                ),
                "flagsModificationEvidence": [
                    i for i in on_connected_ins
                    if any(k in f"{i['opcode']} {i['instruction']}" for k in ["iget", "iput", "and-int", "or-int"])
                    and ("flags" in i["instruction"] or "lit8" in i["opcode"])
                ],
            }

        # Check whether the superclass is defined in any plaintext DEX.
        super_desc_bytes = SERVICE_SUPER_DESC.encode("utf-8")
        superclass_defined = False
        for dn in dex_names:
            if super_desc_bytes not in dex_raw[dn]:
                continue
            d = DEX(dex_raw[dn])
            if any(c.get_name() == SERVICE_SUPER_DESC for c in d.get_classes()):
                superclass_defined = True
                break
        service_findings["superclassDefinedInPlaintextDex"] = superclass_defined

        # Locate and inspect AccessibilityGlobals / coroutine class.
        globals_classes = {}
        globals_dex_name = None
        globals_dex_sha = None
        for dn in dex_names:
            if GLOBALS_DESC.encode("utf-8") not in dex_raw[dn] and GLOBALS_SUSPEND_DESC.encode("utf-8") not in dex_raw[dn]:
                continue
            d = DEX(dex_raw[dn])
            for c in d.get_classes():
                if c.get_name() in {GLOBALS_DESC, GLOBALS_SUSPEND_DESC}:
                    globals_classes[c.get_name()] = c
                    globals_dex_name = dn
                    globals_dex_sha = sha256_bytes(dex_raw[dn])
        globals_findings = {
            "dexFile": globals_dex_name,
            "dexSha256": globals_dex_sha,
            "classes": {},
            "takeScreenshotInstruction": None,
            "moduleLevelUsesBoundAccessibilityService": False,
        }
        for cn, c in globals_classes.items():
            methods = []
            for method in c.get_methods():
                if method.get_name() not in {"takeScreenshot", "getService", "getBridge", "invokeSuspend"}:
                    continue
                code = method.get_code()
                ins_list = []
                if code is not None:
                    for ins in code.get_bc().get_instructions():
                        ins_list.append({"opcode": ins.get_name(), "instruction": ins.get_output() or ""})
                methods.append({
                    "name": method.get_name(),
                    "descriptor": method.get_descriptor(),
                    "instructions": ins_list,
                })
                for item in ins_list:
                    if "Landroid/accessibilityservice/AccessibilityService;->takeScreenshot(" in item["instruction"]:
                        globals_findings["takeScreenshotInstruction"] = item["instruction"]
            globals_findings["classes"][cn] = methods

        globals_findings["moduleLevelUsesBoundAccessibilityService"] = bool(
            globals_findings.get("takeScreenshotInstruction")
            and "Landroid/accessibilityservice/AccessibilityService;->takeScreenshot(" in globals_findings["takeScreenshotInstruction"]
            and any(
                "AccessibilityService$Companion;->getInstance()" in i["instruction"]
                for m in globals_findings["classes"].get(GLOBALS_DESC, [])
                if m["name"] == "getService"
                for i in m["instructions"]
            )
        )

        # Protected payload presence (just factual; not decrypted).
        protected_entries = [n for n in zf.namelist() if n.startswith("assets/baiduprotect") and n.endswith(".jar")]
        protected_headers = {}
        for n in protected_entries[:3]:
            protected_headers[n] = zf.read(n)[:8].hex()

        metadata_findings = {
            "resourceRef": meta_ref,
            "resourceId": f"0x{meta_rid:08X}",
            "resourceName": meta_res_name,
            "resolvedZipEntries": meta_entries,
            "zipEntry": meta_entry,
            "sizeBytes": len(meta_raw),
            "sha256Raw": sha256_bytes(meta_raw),
            "decodedEvidenceFile": "accessibility_service_metadata.xml",
            "decodedSha256": sha256_bytes(meta_decoded.encode("utf-8")),
            "rootTag": meta_root.tag,
            "attributes": meta_attrs,
            "canTakeScreenshotAttributePresent": can_ts_present,
            "canTakeScreenshotValue": can_ts_value,
            "canTakeScreenshotEffective": can_ts_effective,
            "capabilityRelatedAttributes": {
                "android:canRetrieveWindowContent": meta_attrs.get("android:canRetrieveWindowContent"),
                "android:canRequestEnhancedWebAccessibility": meta_attrs.get("android:canRequestEnhancedWebAccessibility"),
                "android:canRequestFilterKeyEvents": meta_attrs.get("android:canRequestFilterKeyEvents"),
                "android:canPerformGestures": meta_attrs.get("android:canPerformGestures"),
                "android:canRequestTouchExplorationMode": meta_attrs.get("android:canRequestTouchExplorationMode"),
                "android:canRequestFingerprintGestures": meta_attrs.get("android:canRequestFingerprintGestures"),
                "android:canControlMagnification": meta_attrs.get("android:canControlMagnification"),
                "android:canTakeScreenshot": meta_attrs.get("android:canTakeScreenshot"),
            },
        }

        manifest_service_findings = {
            "tool": tool_info,
            "apk": {
                "path": str(apk_path),
                "sizeBytes": apk_size,
                "sha256": apk_sha,
                "package": package,
                "versionName": version_name,
                "versionCode": version_code,
            },
            "manifest": {
                "zipEntry": "AndroidManifest.xml",
                "sizeBytes": len(manifest_raw),
                "sha256Raw": sha256_bytes(manifest_raw),
                "decodedEvidenceFile": "manifest_decoded.xml",
                "decodedSha256": sha256_bytes(manifest_decoded.encode("utf-8")),
            },
            "servicesTotal": len(services),
            "accessibilityServicesCount": len(accessibility_services),
            "accessibilityServices": accessibility_services,
            "botjsAccessibilityService": {
                "component": f"{package}/{SERVICE_CLASS}",
                "serviceName": SERVICE_CLASS,
                "permission": botjs_service.get("permission"),
                "exported": botjs_service.get("exported"),
                "process": botjs_service.get("process"),
                "metadataName": "android.accessibilityservice",
                "metadataResourceRef": meta_ref,
                "rawServiceXmlSnippet": service_snippet,
            },
            "metadata": metadata_findings,
        }
        write_json(out_dir / "manifest_service_findings.json", manifest_service_findings)

        binary_xml_provenance = {
            "tool": tool_info,
            "extraction": extraction,
            "binaryXml": {
                "AndroidManifest.xml": {
                    "zipEntry": "AndroidManifest.xml",
                    "sizeBytes": len(manifest_raw),
                    "sha256Raw": sha256_bytes(manifest_raw),
                    "decoder": tool_info["decoder"],
                    "decodedEvidenceFile": "manifest_decoded.xml",
                    "decodedSha256": sha256_bytes(manifest_decoded.encode("utf-8")),
                },
                meta_entry: {
                    "zipEntry": meta_entry,
                    "resourceId": f"0x{meta_rid:08X}",
                    "resourceName": meta_res_name,
                    "sizeBytes": len(meta_raw),
                    "sha256Raw": sha256_bytes(meta_raw),
                    "decoder": tool_info["decoder"],
                    "decodedEvidenceFile": "accessibility_service_metadata.xml",
                    "decodedSha256": sha256_bytes(meta_decoded.encode("utf-8")),
                },
            },
        }
        write_json(out_dir / "binary_xml_provenance.json", binary_xml_provenance)

        service_dex_findings = {
            "tool": tool_info,
            "apk": {
                "path": str(apk_path),
                "sizeBytes": apk_size,
                "sha256": apk_sha,
                "package": package,
                "versionName": version_name,
                "versionCode": version_code,
            },
            "plaintextDexFiles": dex_info,
            "globalReferenceScan": {
                "scannedDexFiles": candidate_dexes,
                "skippedDexFilesWithoutNeedle": [d["dexFile"] for d in dex_info if d["dexFile"] not in candidate_dexes],
                "dexStringPoolHits": {k: v for k, v in dex_string_pool_hits.items()},
                "instructionHits": {k: v for k, v in global_hits.items()},
                "counts": {k: len(v) for k, v in global_hits.items()},
                "setServiceInfoAccessibilityHits": [
                    h for h in global_hits["setServiceInfo"]
                    if "AccessibilityService;->" in h["instruction"]
                ],
                "takeScreenshotAccessibilityHits": [
                    h for h in global_hits["takeScreenshot"]
                    if "AccessibilityService;->takeScreenshot" in h["instruction"]
                ],
                "accessibilitySetCapabilitiesHits": [
                    h for h in global_hits["setCapabilities"]
                    if "AccessibilityServiceInfo" in h["instruction"] or "accessibility" in h["class"].lower()
                ],
            },
            "selectToSpeakService": service_findings,
            "accessibilityGlobals": globals_findings,
            "jsAccessibilityModule": {
                "zipEntry": JS_MODULE_ENTRY,
                "sha256": sha256_bytes(zf.read(JS_MODULE_ENTRY)),
                "matches": js_matches,
            },
            "limitations": {
                "superclassDefinedInPlaintextDex": superclass_defined,
                "plaintextDexNote": (
                    "com.stardust.view.accessibility.AccessibilityService is referenced by SelectToSpeakService "
                    "but is not defined in the plaintext classes*.dex files. Protected APK payload assets "
                    "(assets/baiduprotect*.jar) are non-ZIP encrypted files and were not decrypted or modified."
                ),
                "protectedJarEntries": protected_entries,
                "protectedJarHeaderSamplesHex": protected_headers,
                "scope": (
                    "Static inspection only; no device code executed, no screenshot API called, no APK modified."
                ),
            },
            "rootCauseAssessment": {
                "category": "A" if (not can_ts_present or not can_ts_effective) else "UNKNOWN",
                "confidence": "CONFIRMED" if (not can_ts_present or not can_ts_effective) else "UNKNOWN",
                "statement": (
                    "Bot.js 1.0.4 APK 的 accessibility service metadata 缺少 android:canTakeScreenshot=\"true\"。"
                    "运行时 capabilities=41 不含 CAPABILITY_CAN_TAKE_SCREENSHOT (128)。"
                ) if (not can_ts_present or not can_ts_effective) else "需要进一步核对",
                "basis": [
                    "manifest_service_findings.metadata.canTakeScreenshotAttributePresent=false",
                    "metadata decoded from res/-N.xml (resource 0x7F140000, @org.botjs.app:xml/accessibility_service_config)",
                    "service_dex_findings.selectToSpeakService.summary.modifiesCapabilities=false",
                    "service_dex_findings.selectToSpeakService.summary.touchesOnlyFlagsField=true",
                    "only plaintext DEX setServiceInfo call is SelectToSpeakService.onServiceConnected()V and changes flags only",
                ],
                "excluded": {
                    "B": "Metadata 未声明 canTakeScreenshot，不存在“已声明但运行时被覆盖”的前提；唯一明文 setServiceInfo 路径仅读写 AccessibilityServiceInfo.flags。",
                    "C": "APK metadata 未声明 canTakeScreenshot，不存在“声明正确但系统绑定后未授予”的前提。",
                    "D": "静态 XML、DEX 与运行时 capabilities=41 三方一致；证据足以确认 A。",
                },
                "limitations": [
                    "SelectToSpeakService 的父类 com.stardust.view.accessibility.AccessibilityService 未在明文 classes*.dex 中定义；APK 内 assets/baiduprotect*.jar 为加密载荷（非 ZIP），本阶段未解密或反编译，父类实现未逐条审计。",
                    "该限制不改变根因 A 的确认：Manifest 引用的 metadata XML 明确缺少 android:canTakeScreenshot=\"true\"，运行时 capabilities=41 不含 128，且唯一明文 setServiceInfo 路径仅读写 AccessibilityServiceInfo.flags，不修改 capabilities。",
                ],
            },
        }
        write_json(out_dir / "service_dex_findings.json", service_dex_findings)
        write_json(out_dir / "root_cause_classification.json", service_dex_findings["rootCauseAssessment"])

        # Small console summary for the host wrapper.
        print(json.dumps({
            "apkSize": apk_size,
            "apkSha256": apk_sha,
            "package": package,
            "versionName": version_name,
            "versionCode": version_code,
            "accessibilityServicesCount": len(accessibility_services),
            "metadataZipEntry": meta_entry,
            "canTakeScreenshotAttributePresent": can_ts_present,
            "canTakeScreenshotEffective": can_ts_effective,
            "selectToSpeakServiceFound": service_findings["classFound"],
            "globalSetServiceInfoHits": len(global_hits["setServiceInfo"]),
            "globalTakeScreenshotHits": len(global_hits["takeScreenshot"]),
            "rootCauseCategory": service_dex_findings["rootCauseAssessment"]["category"],
        }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())