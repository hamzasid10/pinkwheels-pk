#!/usr/bin/env python3
"""Static (not compiler) checks of generated sources, test samples and Xcode metadata."""
import json, plistlib, re
from pathlib import Path
from xml.etree import ElementTree
root = Path(__file__).resolve().parents[1]
app = root / "PinkWheelNative"
spec = json.loads((root.parent / "docs/api-v1.openapi.json").read_text())
ops = {o["operationId"]:(m.upper(),p) for p,methods in spec["paths"].items() for m,o in methods.items() if any(s.startswith("2") for s in o["responses"])}
gen = (app / "Contract.generated.swift").read_text()
actual = {name:(m,path) for m,path,name in re.findall(r"// (GET|POST|PATCH|DELETE) (\S+)\s+func (\w+)\(",gen)}
assert actual == ops, "API bindings differ from OpenAPI"
samples = json.loads((root / "Tests/Samples.json").read_text())
assert set(samples) == set(ops)
for sample in samples.values():
    assert set(sample) == {"data","requestId"} and re.fullmatch(r"[a-f0-9-]{36}",sample["requestId"],re.I)
sources = "\n".join(p.read_text() for p in app.glob("*.swift") if p.name != "Contract.generated.swift")
calls = set(re.findall(r"(?:model\.api|self\.api|api)\.(\w+)\(",sources))
assert calls <= (set(ops)|{"restore","signIn","signOut","hasSession"}), calls-set(ops)
assert "WKWebView" not in sources and "Capacitor" not in sources
assert "http://127.0.0.1:8787/api/v1" in sources and "https://" not in sources
assert "NSAllowsArbitraryLoads" not in (app/"Info.plist").read_text()
info=plistlib.loads((app/"Info.plist").read_bytes())
assert set(info["NSAppTransportSecurity"]["NSExceptionDomains"])=={"127.0.0.1"}
assert "NSLocationWhenInUseUsageDescription" not in info
project = (root/"PinkWheelNative.xcodeproj/project.pbxproj").read_text()
assert "com.pinkwheelpk.native.fixture" in project and "com.pinkwheelpk.app.test" not in project
assert re.search(r"SUPPORTED_PLATFORMS = iphonesimulator;",project)
assert re.search(r"CODE_SIGNING_ALLOWED = NO;",project)
for file in [*app.glob("*.swift"),*(root/"Tests").glob("*.swift")]:
    assert re.search(r'path = '+re.escape(file.name)+r';',project), file
# Every generated PBX object reference resolves.
defined=set(re.findall(r"^\s*([A-F0-9]{24}) = \{",project,re.M))
all_ids=set(re.findall(r"\b[A-F0-9]{24}\b",project))
assert all_ids<=defined, all_ids-defined
scheme=ElementTree.parse(root/"PinkWheelNative.xcodeproj/xcshareddata/xcschemes/PinkWheelNative.xcscheme")
assert all(x.attrib["BlueprintIdentifier"] in defined for x in scheme.findall(".//BuildableReference"))
assert scheme.find(".//TestableReference") is not None
print(f"Static checks passed: {len(ops)} operations, {len(samples)} response samples, {len(defined)} Xcode objects, isolated target/ATS and scheme")
