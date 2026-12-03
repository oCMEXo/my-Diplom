import re

MAX_CHARS = 6000
MIN_CHARS = 40
KINDS = ("w", "b", "s")

SPACE = "\t\n\v\f\r    -     　﻿"
TOKEN = re.compile(rf"[A-Za-z_$][A-Za-z0-9_$]*|[0-9]+|[^{SPACE}A-Za-z0-9_$]{{1,2}}")
NOT_SPACE = re.compile(rf"[^{SPACE}]")


def code_tokens(text: str) -> list[str]:
    return TOKEN.findall(text[:MAX_CHARS])


def code_features(text: str, kinds: tuple[str, ...] = KINDS) -> list[str]:
    features: list[str] = []
    for line in text[:MAX_CHARS].split("\n"):
        tokens = TOKEN.findall(line)
        if not tokens:
            continue
        if "s" in kinds:
            features.append(f"s:{tokens[0]}")
        for i, token in enumerate(tokens):
            if "w" in kinds:
                features.append(f"w:{token}")
            if i > 0 and "b" in kinds:
                features.append(f"b:{tokens[i - 1]} {token}")
    return features


def long_enough(text: str) -> bool:
    return len(NOT_SPACE.findall(text)) >= MIN_CHARS
