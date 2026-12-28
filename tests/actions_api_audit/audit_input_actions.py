#!/usr/bin/env python3
"""Static audit evidence collector for Phase 2B.3.1.

Reads only the local audit copy of the Bot.js 1.0.4 APK. It does not invoke
ADB, MCP, accessibility, MediaProjection, ScreenCapturer, or any input action.
"""
from __future__ import annotations

import hashlib
import json
import logging
import sys
import zipfile
from pathlib import Path

try:
    from loguru import logger
    logger.remove()
except Exception:
    pass
logging.disable(logging.CRITICAL)

from androguard.core.dex import DEX

EXPECTED_SHA256 = "07e947d7ae2a22226842e316e29d9962afd031a725ee211bd527ded74e974175"
EXPECTED_SIZE = 199859307
SCRIPT_DIR = Path(__file__).resolve().parent
DEFAULT_APK = Path(r"D:\botjs\audit\org.botjs.app-1.0.4-base.apk")
OUT_DIR = SCRIPT_DIR / "evidence" / "run1"

ACCESSIBILITY = "assets/v8/built_in_modules/accessibility.js"
SHELL = "assets/v8/built_in_modules/shell.js"
ROOT_AUTO = "assets/v8/built_in_modules/root_automator.js"
LAZY_UI = "assets/v8/built_in_modules/lazy_ui_object.js"
UI_OBJECT = "assets/v8/built_in_modules/ui_object.js"
UI_SELECTOR = "assets/v8/built_in_modules/ui_selector.js"
DEVICE = "assets/v8/built_in_modules/device.js"
TYPES = "assets/flutter_assets/assets/project_templates/nodejs_empty/node_modules/@autojs/types-pro9/libautojs9.d.ts"
API_INDEX = "assets/docs/api_index.json"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def line_snippet(text: str, start: int, end: int) -> dict:
    lines = text.splitlines()
    start = max(1, start)
    end = min(len(lines), end)
    chunk = "\n".join(lines[start - 1:end])
    return {
        "start_line": start,
        "end_line": end,
        "sha256": sha256_bytes(chunk.encode("utf-8")),
        "text": chunk,
    }


def collect_snippets(z: zipfile.ZipFile) -> dict:
    ranges = {
        ACCESSIBILITY: [(40, 80), (350, 370), (409, 545), (548, 610), (611, 820), (900, 1030), (1115, 1207)],
        SHELL: [(100, 230), (430, 616)],
        ROOT_AUTO: [(142, 315), (317, 415), (455, 615)],
        LAZY_UI: [(125, 140), (310, 425)],
        UI_OBJECT: [(13, 89)],
        UI_SELECTOR: [(48, 62), (236, 280), (400, 485)],
        DEVICE: [(775, 850)],
    }
    out = {}
    for path, rr in ranges.items():
        text = z.read(path).decode("utf-8", "replace")
        out[path] = {"file_sha256": sha256_bytes(text.encode("utf-8")), "snippets": [line_snippet(text, a, b) for a, b in rr]}
    return out


def collect_types(z: zipfile.ZipFile) -> dict:
    text = z.read(TYPES).decode("utf-8", "replace")
    ranges = [
        (678, 700), (1225, 1265), (1360, 1395), (1470, 1510),
        (6549, 6560), (6670, 6881),
        (6970, 7000), (7040, 7075),
        (7210, 7358), (7358, 7530), (7580, 7735),
        (3983, 4000), (4137, 4205), (4240, 4465),
        (10817, 10930), (11055, 11280), (11315, 11395),
    ]
    return {"path": TYPES, "file_sha256": sha256_bytes(text.encode("utf-8")), "snippets": [line_snippet(text, a, b) for a, b in ranges]}


def collect_api_index(z: zipfile.ZipFile) -> dict:
    raw = z.read(API_INDEX)
    idx = json.loads(raw)
    engines = []
    for e in idx.get("engines", []):
        pages = [p.get("module") for p in e.get("pages", [])]
        engines.append({
            "id": e.get("id"),
            "label": e.get("label"),
            "recommended": e.get("recommended"),
            "executableByMcp": e.get("executableByMcp"),
            "page_count": len(pages),
            "pages": pages,
        })
    node_pages = next((e["pages"] for e in engines if e["id"] == "node"), [])
    rhino_pages = next((e["pages"] for e in engines if e["id"] == "rhino"), [])
    return {
        "path": API_INDEX,
        "file_sha256": sha256_bytes(raw),
        "engines": engines,
        "node_engine_checks": {
            "accessibility_page": "accessibility" in node_pages,
            "shell_page": "shell" in node_pages,
            "ui_object_page": "ui_object" in node_pages,
            "ui_selector_page": "ui_selector" in node_pages,
            "device_page": "device" in node_pages,
            "input_page": "input" in node_pages,
            "keys_page": "keys" in node_pages,
            "root_automator_page": "root_automator" in node_pages,
        },
        "rhino_engine_checks": {
            "input_page": any(p == "input" or p.startswith("input/") for p in rhino_pages),
            "keys_page": any(p == "keys" or p.startswith("keys/") for p in rhino_pages),
            "automator_page": "auto/automator" in rhino_pages,
        },
        "tool_modules": idx.get("toolModules"),
    }


def collect_source_inventory(z: zipfile.ZipFile) -> dict:
    names = z.namelist()
    built_in = sorted(n.split("/")[-1] for n in names if n.startswith("assets/v8/built_in_modules/") and n.endswith(".js") and n.count("/") == 3)
    wanted = ["accessibility.js", "shell.js", "root_automator.js", "ui_object.js", "lazy_ui_object.js", "ui_selector.js", "device.js", "media_projection.js"]
    samples = sorted(n for n in names if n.startswith("assets/sample/English/Node.js/") and n.endswith(".js") and any(k in n.lower() for k in ["access", "root", "shell", "gesture", "click"]))
    mcp_docs = sorted(n for n in names if n.startswith("assets/mcp/mcp_docs/tools/") and n.endswith(".md"))
    return {
        "built_in_module_count": len(built_in),
        "built_in_modules": built_in,
        "presence": {w: (w in built_in) for w in wanted},
        "absent_modules": {k: (k not in built_in) for k in ["input.js", "keys.js", "automator.js"]},
        "node_samples_relevant": samples,
        "mcp_doc_files": mcp_docs,
        "source_hashes": {p: sha256_bytes(z.read(p)) for p in [ACCESSIBILITY, SHELL, ROOT_AUTO, LAZY_UI, UI_OBJECT, UI_SELECTOR, DEVICE, TYPES, API_INDEX]},
    }


def dex_classes_for(z: zipfile.ZipFile, dex_name: str, cache: dict):
    if dex_name not in cache:
        data = z.read(dex_name)
        dx = DEX(data)
        cache[dex_name] = (dx, {c.get_name(): c for c in dx.get_classes()}, sha256_bytes(data))
    return cache[dex_name]


def method_summary(cls, only_names=None):
    out = []
    for m in cls.get_methods():
        name = m.get_name()
        if only_names and name not in only_names:
            continue
        entry = {
            "name": name,
            "descriptor": m.get_descriptor(),
            "access": m.get_access_flags_string(),
            "has_code": m.get_code() is not None,
            "key_instructions": [],
        }
        if m.get_code():
            try:
                for ins in m.get_code().get_bc().get_instructions():
                    o = f"{ins.get_name()} {ins.get_output()}"
                    if any(k in o for k in ["Gesture", "dispatchGesture", "IGestureResultCallback", "RootAutomator2", "ShellOptions", "getAsync", "Accessibility", "Ll1", "perform"]):
                        entry["key_instructions"].append(o[:260])
            except Exception as e:  # pragma: no cover
                entry["decode_error"] = str(e)
        out.append(entry)
    return out


def collect_dex(z: zipfile.ZipFile) -> dict:
    top_dex = sorted([n for n in z.namelist() if "/" not in n and n.endswith(".dex")], key=lambda s: (len(s), s))
    cache = {}
    evidence = {"top_level_dex": [], "classes": [], "target_definition_scan": []}
    for n in top_dex:
        data = z.read(n)
        evidence["top_level_dex"].append({"name": n, "size": len(data), "sha256": sha256_bytes(data)})

    def add_class(dex_name, class_name, method_names=None):
        dx, cmap, dex_sha = dex_classes_for(z, dex_name, cache)
        c = cmap.get(class_name)
        if not c:
            evidence["classes"].append({"dex": dex_name, "class": class_name, "found": False})
            return
        evidence["classes"].append({
            "dex": dex_name,
            "dex_sha256": dex_sha,
            "class": class_name,
            "found": True,
            "superclass": c.get_superclassname(),
            "interfaces": c.get_interfaces(),
            "method_count": len(c.get_methods()),
            "methods": method_summary(c, method_names),
        })

    add_class("classes7.dex", "Lorg/autojs/autojspro/v8/api/accessibility/GestureResultCallback;")
    add_class("classes7.dex", "Lorg/autojs/autojspro/v8/api/accessibility/IGestureResultCallback;")
    add_class("classes6.dex", "Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;")
    add_class("classes6.dex", "Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper$a;", {"invokeSuspend", "create"})
    add_class("classes8.dex", "Lorg/botjs/api/core/accessibility/Accessibility;", {"touchDown", "touchMove", "touchUp", "takeScreenshot"})
    add_class("classes7.dex", "Lorg/botjs/api/core/input/Input;")

    targets = [
        "Lcom/stardust/view/accessibility/AccessibilityService;",
        "Lcom/stardust/autojs/core/inputevent/RootAutomator2;",
        "Lcom/stardust/autojs/core/inputevent/RootAutomator2$Companion;",
        "Lcom/stardust/autojs/core/accessibility/AccessibilityBridge;",
        "Lcom/stardust/autojs/core/shell/Shell;",
        "Lorg/botjs/api/core/accessibility/Accessibility;",
        "Lorg/botjs/api/core/input/Input;",
        "Lorg/autojs/autojspro/v8/api/accessibility/GestureResultCallback;",
        "Lorg/autojs/autojspro/v8/api/automator/RootAutomator2Helper;",
    ]
    raw = {n: z.read(n) for n in top_dex}
    for t in targets:
        tb = t.encode()
        candidates = [n for n in top_dex if tb in raw[n]]
        defined = []
        for n in candidates:
            _, cmap, _ = dex_classes_for(z, n, cache)
            if t in cmap:
                defined.append(n)
        evidence["target_definition_scan"].append({
            "class": t,
            "raw_descriptor_present_in_dex": candidates,
            "defined_in_plaintext_dex": defined,
            "plaintext_definition_found": bool(defined),
        })
    return evidence


def main():
    apk = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_APK
    if not apk.exists():
        raise SystemExit(f"APK not found: {apk}")
    data = apk.read_bytes()
    actual_sha = sha256_bytes(data)
    if actual_sha != EXPECTED_SHA256 or len(data) != EXPECTED_SIZE:
        raise SystemExit(f"APK identity mismatch: size={len(data)} sha256={actual_sha}")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(apk) as z:
        identity = {
            "apk_filename": apk.name,
            "package": "org.botjs.app",
            "version_name": "1.0.4",
            "version_code": 10004,
            "min_sdk": 24,
            "target_sdk": 33,
            "size_bytes": len(data),
            "sha256": actual_sha,
            "expected_sha256_phase_2b_2_3_5": EXPECTED_SHA256,
            "hash_matches_expected": True,
            "t1_reference": "Phase 2B.2.3.5 runtime_capabilities.json and Phase 2B.3.1 read-only T1 check; device serial emulator-5554, Android 12 / SDK 32",
            "note": "Local audit copy only; no APK, DEX binary, screenshot, or token is copied into this repository.",
        }
        files = {
            "apk_identity.json": identity,
            "api_index_node_engine.json": collect_api_index(z),
            "source_inventory.json": collect_source_inventory(z),
            "source_snippets.json": collect_snippets(z),
            "type_declarations.json": collect_types(z),
            "dex_callchain_audit.json": collect_dex(z),
        }
    for name, obj in files.items():
        (OUT_DIR / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    # Hash all evidence files present (including the separately authored API inventory).
    hash_entries = {}
    for p in sorted(OUT_DIR.glob("*.json")):
        if p.name == "script_hashes.json":
            continue
        hash_entries[p.name] = sha256_bytes(p.read_bytes())
    script_hashes = {
        "phase": "Phase 2B.3.1",
        "script": {"path": "tests/actions_api_audit/audit_input_actions.py", "sha256": sha256_bytes(Path(__file__).read_bytes())},
        "evidence_sha256": hash_entries,
        "note": "Hashes cover static audit artifacts only; no APK/DEX binary, screenshot, personal file or token is stored here.",
    }
    (OUT_DIR / "script_hashes.json").write_text(json.dumps(script_hashes, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Wrote evidence:", ", ".join(sorted(list(files.keys()) + ["api_inventory.json", "script_hashes.json"])))


if __name__ == "__main__":
    main()