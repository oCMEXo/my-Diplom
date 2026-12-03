import json
from pathlib import Path

from .features import NOT_SPACE

LANGUAGES = ["python", "javascript", "typescript", "java", "c", "cpp", "html", "css", "markdown", "json", "shell"]
ROOT = Path(__file__).resolve().parent.parent
DATASET = ROOT / "data" / "dataset.jsonl"
MANIFEST = ROOT / "data" / "manifest.json"
RESULTS = ROOT / "results"
MODEL = ROOT.parent / "apps" / "web" / "public" / "language-model.json"


def snippets_of(text: str, count: int, rng, min_lines: int, max_lines: int, min_chars: int) -> list[tuple[str, int]]:
    lines = text.replace("\r\n", "\n").split("\n")
    result: list[tuple[str, int]] = []
    for _ in range(count * 3):
        if len(result) >= count:
            break
        length = min(len(lines), rng.randint(min_lines, max_lines))
        start = rng.randint(0, len(lines) - length)
        snippet = "\n".join(lines[start : start + length]).strip()
        real_lines = snippet.count("\n") + 1
        if real_lines < min_lines or len(NOT_SPACE.findall(snippet)) < min_chars:
            continue
        result.append((snippet, real_lines))
    return result


def load_dataset(path: Path = DATASET) -> list[dict]:
    with path.open(encoding="utf-8") as file:
        return [json.loads(line) for line in file if line.strip()]


def group_of(key: str) -> str:
    parts = key.split("/")
    if parts[0] == "node-packages" and "node_modules" in parts[:-2]:
        inner = len(parts) - 1 - parts[::-1].index("node_modules")
        name = "/".join(parts[inner + 1 : inner + 3]) if parts[inner + 1].startswith("@") else parts[inner + 1]
        return f"node-packages/{name}"
    if parts[0] == "node-packages" and len(parts) > 1:
        folder = parts[1]
        name = "@" + folder[1:].split("@")[0] if folder.startswith("@") else folder.split("@")[0]
        return f"node-packages/{name}"
    return key
