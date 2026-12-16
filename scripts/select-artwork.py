"""Copy the catalog's icon PNGs out of the installed game's assets.zip."""

import json
import sys
import zipfile
from pathlib import Path


source_path = Path(sys.argv[1])
output_path = Path(sys.argv[2])
catalog_path = Path(__file__).resolve().parents[1] / "public" / "catalog.json"
sprites = set(json.loads(catalog_path.read_text(encoding="utf-8"))["sprites"].values())
found = set()

with zipfile.ZipFile(source_path) as source, zipfile.ZipFile(output_path, "w") as output:
    for entry in source.infolist():
        name = entry.filename
        if not name.startswith("animations/") or not name.endswith(".png"):
            continue
        sprite = name.rsplit("/", 1)[-1][:-4]
        if sprite not in sprites or entry.file_size > 2 * 1024 * 1024:
            continue
        output.writestr(name, source.read(entry))
        found.add(sprite)

if found != sprites:
    output_path.unlink(missing_ok=True)
    raise SystemExit(f"Missing {len(sprites - found)} catalog sprites in the game archive")

print(f"Selected {len(found)} icon PNGs")
