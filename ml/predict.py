import argparse
import json
import sys
from pathlib import Path

from langdetect.data import LANGUAGES, MODEL
from langdetect.features import long_enough
from langdetect.model import predict_exported


def positive(value: str) -> int:
    number = int(value)
    if not 1 <= number <= len(LANGUAGES):
        raise argparse.ArgumentTypeError(f"choose a number from 1 to {len(LANGUAGES)}")
    return number


def read_input(file: str | None) -> str:
    try:
        data = Path(file).read_bytes() if file else sys.stdin.buffer.read()
    except OSError as error:
        sys.exit(f"Cannot read {file}: {error.strerror}")
    return data.decode("utf-8", errors="replace")


def main() -> None:
    parser = argparse.ArgumentParser(description="Guess the programming language of a piece of code.")
    parser.add_argument("file", nargs="?", help="file to read; without it the code is read from standard input")
    parser.add_argument("--top", type=positive, default=3, help="how many languages to show (1 to 11)")
    args = parser.parse_args()

    text = read_input(args.file)
    if not long_enough(text):
        sys.exit("Too little code to guess: at least 40 characters that are not spaces are needed.")
    exported = json.loads(MODEL.read_text(encoding="utf-8"))
    probabilities, known = predict_exported(exported, [text])
    if not known[0]:
        sys.exit("None of the words in this text are known to the model.")
    ranking = sorted(zip(exported["languages"], probabilities[0]), key=lambda pair: -pair[1])
    for language, probability in ranking[: args.top]:
        print(f"{language:<11} {probability * 100:5.1f}%")
    if probabilities[0].max() < exported.get("suggestFrom", 0.0):
        print(f"(not sure: the app suggests a language only from {exported['suggestFrom'] * 100:.0f}%)")


if __name__ == "__main__":
    main()
