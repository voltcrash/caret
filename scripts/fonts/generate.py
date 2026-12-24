"""Deterministic MANUAL generation from immutable original git blobs.

vp exec /tmp/caret-font-tools/bin/python scripts/fonts/generate.py [--check]
"""
import argparse
import hashlib
import io
import json
from pathlib import Path

import brotli
import fontTools
from fontTools import subset
from fontTools.ttLib import TTFont
from inventory import ROOT, original, inspect, ranges

assert fontTools.__version__ == "4.61.1" and brotli.__version__ == "1.2.0", "Use pinned requirements.txt"
parser = argparse.ArgumentParser(__doc__)
parser.add_argument("--check", action="store_true")
args = parser.parse_args()
inventory = json.loads((ROOT / "docs/font-evidence/baseline-inventory.json").read_text())
target = ROOT / "frontend/static/webfonts"
metadata = {}
after = {}


def encode(source, points, internal, keep_features=False):
    font = TTFont(io.BytesIO(source), recalcTimestamp=False, recalcBBoxes=False)
    options = subset.Options()
    options.legacy_kern = True
    options.hinting = True
    options.layout_features = ["*"]
    if not keep_features:
        tags = {r.FeatureTag for t in ["GSUB", "GPOS"] if t in font and font[t].table.FeatureList for r in font[t].table.FeatureList.FeatureRecord}
        options.layout_features = sorted(t for t in tags if not (t.startswith(("ss", "cv")) or t in {"salt", "dlig", "hlig", "swsh", "ornm"}))
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.name_legacy = True
    options.glyph_names = True
    options.notdef_outline = True
    options.recalc_timestamp = False
    original_uvs = {selector: {code for code, _ in entries if code in points}
                    for table in font["cmap"].tables if table.format == 14
                    for selector, entries in table.uvsDict.items()}
    original_uvs = {selector: codes for selector, codes in original_uvs.items() if codes}
    sub = subset.Subsetter(options=options)
    selectors = {selector for table in font["cmap"].tables if table.format == 14 for selector in table.uvsDict}
    sub.populate(unicodes=points | selectors)
    sub.subset(font)
    # Rename every primary internal identity, regardless of RFN status. CSS names
    # remain the application's stable public API. Notices and licenses stay intact.
    replacements = {1: internal, 2: "Regular", 3: internal + ";CaretSubset1", 4: internal,
                    6: internal.replace(" ", ""), 16: internal, 17: "Regular", 18: internal,
                    21: internal, 22: "Regular", 25: internal}
    for record in font["name"].names:
        if record.nameID in replacements:
            record.string = replacements[record.nameID].encode(record.getEncoding())
    font.flavor = "woff2"
    out = io.BytesIO()
    font.save(out, reorderTables=True)
    data = out.getvalue()
    reopened = TTFont(io.BytesIO(data), recalcTimestamp=False)
    assert set(reopened.getBestCmap()) == points, "Subset cmap differs from retained coverage"
    actual_uvs = {selector: {code for code, _ in entries}
                  for table in reopened["cmap"].tables if table.format == 14
                  for selector, entries in table.uvsDict.items()}
    assert actual_uvs == original_uvs, "Variation sequences lost"
    return data


for path, baseline in inventory["files"].items():
    if not path.startswith("frontend/"):
        continue  # Font Awesome stays unmodified and complete.
    name = Path(path).name
    data = original(name)
    assert hashlib.sha256(data).hexdigest() == baseline["sha256"]
    if name == "GallaudetRegular.woff2":
        # No modification grant found; preserve the original ASL font verbatim.
        assert (target / name).read_bytes() == data, "ASL font must remain byte-identical"
        after[name] = baseline
        continue
    source = TTFont(io.BytesIO(data), recalcTimestamp=False)
    points = set(source.getBestCmap())
    internal = "CaretSubset" + hashlib.sha256(name.encode()).hexdigest()[:12] + "Full"
    if name.startswith("Ubuntu"):
        internal = source["name"].getDebugName(1) + " derivative " + internal
    # CommitMono changed pixels even with every feature retained. Keep its original below.
    commit_mono = name == "CommitMono-Regular.woff2"
    generated = encode(data, points, internal, keep_features=commit_mono)
    candidate_bytes = len(generated)
    retained = len(generated) >= len(data) or commit_mono
    if retained:
        generated = data
    if args.check:
        assert (target / name).read_bytes() == generated, f"Non-reproducible {name}"
    else:
        (target / name).write_bytes(generated)
    record = inspect(generated)
    after[name] = record
    metadata[name] = [{"file": name, "unicodeRange": ranges(points), "bytes": len(generated), "sha256": record["sha256"], "candidateBytes": candidate_bytes, "retainedOriginal": retained, "split": False, "retainReason": ("full-face reserialization changed pixels" if commit_mono else "generated file is not smaller") if retained else None}]

meta = json.dumps(metadata, indent=2) + "\n"
report = json.dumps({"sourceRevision": inventory["revision"], "tools": inventory["tools"], "files": after}, indent=2) + "\n"
if args.check:
    assert json.loads((ROOT / "scripts/fonts/output.json").read_text()) == metadata
    assert json.loads((ROOT / "docs/font-evidence/after-inventory.json").read_text()) == json.loads(report)
else:
    (ROOT / "scripts/fonts/output.json").write_text(meta)
    (ROOT / "docs/font-evidence/after-inventory.json").write_text(report)
print(f"Verified {len(metadata)} source fonts, {len(after)} outputs; {sum(v['bytes'] for v in after.values())} bytes")
