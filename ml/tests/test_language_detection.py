import json
import random

import pytest

from collect import assign_splits
from langdetect.data import MODEL, group_of, snippets_of
from langdetect.features import code_features, code_tokens, long_enough
from langdetect.model import predict_exported


def test_tokens_keep_words_numbers_and_short_symbol_runs():
    assert code_tokens("def f(x):\n    return x => 42") == ["def", "f", "(", "x", "):", "return", "x", "=>", "42"]
    assert code_tokens("#include <stdio.h>") == ["#", "include", "<", "stdio", ".", "h", ">"]


def test_features_have_words_pairs_and_line_starts():
    features = code_features("import os\nprint(os)")
    assert "s:import" in features and "s:print" in features
    assert "w:os" in features and "b:import os" in features
    assert "b:os print" not in features


def test_feature_kinds_can_be_switched_off():
    assert all(feature.startswith("w:") for feature in code_features("int main() {}", ("w",)))


def test_short_text_is_not_enough():
    assert not long_enough("x = 1")
    assert long_enough("for item in items:\n    print(item, len(items), sum(items))")


def test_snippets_are_windows_of_the_file():
    text = "\n".join(f"line_number_{i} = {i} * value" for i in range(100))
    snippets = snippets_of(text, 5, random.Random(1), 4, 10, 40)
    assert len(snippets) == 5
    for snippet, lines in snippets:
        assert snippet in text and 4 <= lines <= 10


def test_package_versions_share_a_group():
    assert group_of("node-packages/zod@3.25.0/node_modules/zod/a.ts") == group_of("node-packages/zod@3.24.1/node_modules/zod/b.ts")
    assert group_of("node-packages/@babel+core@7.26.0/node_modules/@babel/core/x.js") == "node-packages/@babel/core"
    assert group_of("python-stdlib/asyncio/tasks.py") == "python-stdlib/asyncio/tasks.py"


def test_the_group_is_the_package_that_holds_the_file():
    key = "node-packages/@vitejs+plugin-react@4.7.0_x/node_modules/vite/dist/node/index.js"
    assert group_of(key) == "node-packages/vite"


def test_snippet_length_is_counted_after_trimming():
    text = "\n\n\n" + "\n".join(f"value_{i} = compute(item_{i}, factor={i})" for i in range(30)) + "\n\n\n"
    for snippet, lines in snippets_of(text, 20, random.Random(5), 4, 40, 40):
        assert lines == snippet.count("\n") + 1 >= 4


def test_length_check_stops_early_on_huge_text():
    assert long_enough("x" * 5_000_000)


def test_a_package_never_lands_in_two_splits():
    files = [(f"node-packages/pkg{i % 30}@1.{i}.0/f{i}.js", "") for i in range(300)]
    splits = assign_splits(files, random.Random(3))
    assert set(splits.values()) == {"train", "val", "test"}
    assert len(splits) == 30


@pytest.mark.skipif(not MODEL.exists(), reason="train the model first")
@pytest.mark.parametrize(
    ("language", "code"),
    [
        ("python", "def total(items):\n    result = 0\n    for item in items:\n        result += item.price\n    return result\n"),
        ("java", "public class Order {\n    private final List<Item> items = new ArrayList<>();\n    public int total() { return items.size(); }\n}\n"),
        ("json", '{\n  "name": "collab",\n  "version": "1.0.0",\n  "private": true,\n  "scripts": { "dev": "vite" }\n}\n'),
        ("shell", '#!/bin/sh\nset -e\nif [ -z "$1" ]; then\n  echo "usage: $0 file" >&2\n  exit 1\nfi\n'),
        ("css", ".button {\n  display: inline-flex;\n  padding: 8px 12px;\n  border-radius: 6px;\n  color: #fff;\n}\n"),
    ],
)
def test_the_trained_model_knows_typical_code(language, code):
    exported = json.loads(MODEL.read_text(encoding="utf-8"))
    probabilities, known = predict_exported(exported, [code])
    assert known[0]
    assert exported["languages"][probabilities[0].argmax()] == language
