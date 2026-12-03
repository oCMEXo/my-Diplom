import gzip
import hashlib
import json
import os
import random
import re
import sys
from pathlib import Path

from langdetect.data import DATASET, LANGUAGES, MANIFEST, ROOT, group_of, snippets_of

SETTINGS = {
    "seed": 20261203,
    "max_files_per_language": 700,
    "max_files_per_group": 6,
    "val_share": 0.15,
    "test_share": 0.15,
    "snippets_per_language": 1500,
    "max_snippets_per_file": 25,
    "min_lines": 4,
    "max_lines": 40,
    "min_chars": 40,
    "min_file_bytes": 200,
    "max_file_bytes": 300_000,
    "max_line_length": 1000,
    "max_average_line_length": 150,
}

EXTENSIONS = {
    "python": [".py"],
    "javascript": [".js", ".mjs", ".cjs"],
    "typescript": [".ts", ".tsx", ".mts"],
    "java": [".java"],
    "c": [".c", ".h"],
    "cpp": [".cpp", ".cc", ".cxx", ".hpp", ".hh"],
    "html": [".html", ".htm"],
    "css": [".css"],
    "markdown": [".md", ".markdown"],
    "json": [".json"],
    "shell": [".sh", ".bash"],
}
SHEBANG = re.compile(r"^#!\s*(/usr)?/bin/(env\s+)?(ba|da)?sh\b")
SKIP_DIRS = {".git", "__pycache__", ".cache"}
CACHE = ROOT / "data" / "scan-cache.json.gz"
SCAN_SETTINGS = ("min_file_bytes", "max_file_bytes", "max_line_length", "max_average_line_length")
SCAN_VERSION = 2


def is_link(path: str) -> bool:
    return os.path.islink(path) or os.path.isjunction(path)


def files_in(folder: str):
    for current, dirs, names in os.walk(folder):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS and not is_link(os.path.join(current, d))]
        for name in names:
            path = os.path.join(current, name)
            if not is_link(path):
                yield Path(path)


def wanted(path: Path, source: dict, head: str) -> bool:
    name = path.name.lower()
    if ".min." in name or name.endswith((".d.ts", ".d.mts")):
        return False
    if name.endswith(tuple(source.get("extensions") or EXTENSIONS[source["language"]])):
        return True
    return source["language"] == "shell" and "." not in name and bool(SHEBANG.match(head))


def readable(text: str) -> bool:
    if "\x00" in text:
        return False
    lines = text.split("\n")
    if any(len(line) > SETTINGS["max_line_length"] for line in lines):
        return False
    return len(text) / len(lines) <= SETTINGS["max_average_line_length"]


def assign_splits(files: list[tuple[str, str]], rng: random.Random) -> dict[str, str]:
    sizes: dict[str, int] = {}
    for key, _ in files:
        group = group_of(key)
        sizes[group] = sizes.get(group, 0) + 1
    groups = sorted(sizes)
    rng.shuffle(groups)
    groups.sort(key=lambda group: -sizes[group])
    total = len(files)
    targets = {
        "train": total * (1 - SETTINGS["val_share"] - SETTINGS["test_share"]),
        "val": total * SETTINGS["val_share"],
        "test": total * SETTINGS["test_share"],
    }
    taken = {split: 0 for split in targets}
    splits: dict[str, str] = {}
    for group in groups:
        split = max(targets, key=lambda name: (targets[name] - taken[name]) / targets[name])
        splits[group] = split
        taken[split] += sizes[group]
    return splits


def read_text(path: Path) -> str | None:
    try:
        size = path.stat().st_size
        if not SETTINGS["min_file_bytes"] <= size <= SETTINGS["max_file_bytes"]:
            return None
        return path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return None


def scan(sources: list[dict], rescan: bool) -> dict[str, list[tuple[str, str]]]:
    fingerprint = hashlib.sha1(json.dumps([SCAN_VERSION, sources, {name: SETTINGS[name] for name in SCAN_SETTINGS}], sort_keys=True).encode("utf-8")).hexdigest()
    if CACHE.exists() and not rescan:
        with gzip.open(CACHE, "rt", encoding="utf-8") as file:
            cached = json.load(file)
        if cached["fingerprint"] == fingerprint:
            print("using the cached file scan (python collect.py --rescan to scan again)")
            return {language: [tuple(pair) for pair in pairs] for language, pairs in cached["files"].items()}
    result: dict[str, list[tuple[str, str]]] = {}
    for language in LANGUAGES:
        seen: set[str] = set()
        files: list[tuple[str, str]] = []
        for source in (s for s in sources if s["language"] == language):
            for path in files_in(source["dir"]):
                text = read_text(path)
                if text is None or not wanted(path, source, text[:120]) or not readable(text):
                    continue
                digest = hashlib.sha1(text.encode("utf-8")).hexdigest()
                if digest in seen:
                    continue
                seen.add(digest)
                relative = path.relative_to(source["dir"]).as_posix()
                files.append((f"{source['name']}/{relative}", text))
        result[language] = files
        print(f"scanned {language}: {len(files)} files")
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(CACHE, "wt", encoding="utf-8") as file:
        json.dump({"fingerprint": fingerprint, "files": result}, file)
    return result


def main() -> None:
    names = [arg for arg in sys.argv[1:] if not arg.startswith("--")]
    config_path = ROOT / (names[0] if names else "sources.json")
    if not config_path.exists():
        sys.exit(f"No {config_path.name}: copy sources.example.json and set the folders.")
    sources = json.loads(config_path.read_text(encoding="utf-8"))["sources"]
    rng = random.Random(SETTINGS["seed"])
    samples: list[dict] = []
    manifest: dict = {}

    scanned = scan(sources, rescan="--rescan" in sys.argv)
    for language in LANGUAGES:
        chosen_sources = [s for s in sources if s["language"] == language]
        files = sorted(scanned[language])
        rng.shuffle(files)
        per_group: dict[str, int] = {}
        chosen: list[tuple[str, str]] = []
        for key, text in files:
            group = group_of(key)
            if per_group.get(group, 0) >= SETTINGS["max_files_per_group"]:
                continue
            per_group[group] = per_group.get(group, 0) + 1
            chosen.append((key, text))
            if len(chosen) >= SETTINGS["max_files_per_language"]:
                break
        splits = assign_splits(chosen, rng)
        per_file = min(SETTINGS["max_snippets_per_file"], max(1, -(-SETTINGS["snippets_per_language"] // max(len(chosen), 1))))
        files_per_split = {"train": 0, "val": 0, "test": 0}
        snippets_per_split = {"train": 0, "val": 0, "test": 0}
        unique: set[str] = set()
        for key, text in chosen:
            split = splits[group_of(key)]
            files_per_split[split] += 1
            for snippet, lines in snippets_of(text, per_file, rng, SETTINGS["min_lines"], SETTINGS["max_lines"], SETTINGS["min_chars"]):
                if snippet in unique:
                    continue
                unique.add(snippet)
                samples.append({"language": language, "split": split, "source": key, "lines": lines, "text": snippet})
                snippets_per_split[split] += 1
        groups_per_split = {split: len({g for g, s in splits.items() if s == split}) for split in ("train", "val", "test")}
        manifest[language] = {
            "sources": sorted({s["name"] for s in chosen_sources}),
            "files_found": len(files),
            "files": files_per_split,
            "groups": groups_per_split,
            "snippets": snippets_per_split,
        }
        print(f"{language:<11} files {len(chosen):>4} of {len(files):>5}  snippets {snippets_per_split}")

    DATASET.parent.mkdir(parents=True, exist_ok=True)
    with DATASET.open("w", encoding="utf-8", newline="\n") as file:
        for sample in samples:
            file.write(json.dumps(sample, ensure_ascii=False) + "\n")
    MANIFEST.write_text(json.dumps({"settings": SETTINGS, "total": len(samples), "languages": manifest}, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(f"\n{len(samples)} snippets in data/dataset.jsonl")


if __name__ == "__main__":
    main()
