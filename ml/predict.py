import argparse
import json
import sys

from train import predict_exported
from langdetect.data import MODEL
from langdetect.features import long_enough


def main() -> None:
    parser = argparse.ArgumentParser(description="Guess the programming language of a piece of code.")
    parser.add_argument("file", nargs="?", help="file to read; without it the code is read from standard input")
    parser.add_argument("--top", type=int, default=3, help="how many languages to show")
    args = parser.parse_args()

    text = open(args.file, encoding="utf-8").read() if args.file else sys.stdin.read()
    if not long_enough(text):
        sys.exit("Too little code to guess: at least 40 characters that are not spaces are needed.")
    exported = json.loads(MODEL.read_text(encoding="utf-8"))
    probabilities, known = predict_exported(exported, [text])
    if not known[0]:
        sys.exit("None of the words in this text are known to the model.")
    ranking = sorted(zip(exported["languages"], probabilities[0]), key=lambda pair: -pair[1])
    for language, probability in ranking[: args.top]:
        print(f"{language:<11} {probability * 100:5.1f}%")


if __name__ == "__main__":
    main()
