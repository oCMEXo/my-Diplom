import json
import random
import time

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.feature_extraction.text import CountVectorizer
from sklearn.feature_selection import SelectKBest, chi2
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support
from sklearn.naive_bayes import MultinomialNB

from langdetect.data import LANGUAGES, MODEL, RESULTS, load_dataset
from langdetect.features import code_features

FEATURE_KINDS = {
    "words": ("w",),
    "words + pairs": ("w", "b"),
    "words + pairs + line starts": ("w", "b", "s"),
}
FEATURE_LIMITS = [2000, 5000, 10000]
ALPHAS = [0.01, 0.03, 0.1, 0.3, 1.0]
MIN_DOCS = 3
TEMPERATURES = np.round(np.geomspace(0.05, 200, 300), 4)
LENGTH_POWERS = [0.0, 0.25, 0.5, 0.75, 1.0]
THRESHOLDS = np.round(np.arange(0.3, 0.96, 0.05), 2)
TARGET_PRECISION = 0.95
LOGISTIC_ITERATIONS = 10000
DIGITS = 4
PARITY_SAMPLES = 60
LENGTH_BUCKETS = [("4-10 lines", 4, 10), ("11-20 lines", 11, 20), ("21-40 lines", 21, 40)]


def vectorizer(kinds: tuple[str, ...]) -> CountVectorizer:
    return CountVectorizer(analyzer=lambda text: code_features(text, kinds), lowercase=False, min_df=MIN_DOCS)


def fit(texts, labels, kinds, limit, alpha):
    vec = vectorizer(kinds)
    counts = vec.fit_transform(texts)
    selector = SelectKBest(chi2, k=min(limit, counts.shape[1])).fit(counts, labels)
    model = MultinomialNB(alpha=alpha).fit(selector.transform(counts), labels)
    return vec, selector, model


def export(vec, selector, model, calibration: dict | None = None) -> dict:
    calibration = calibration or {"temperature": 1.0, "lengthPower": 0.0, "suggestFrom": 0.8}
    features = vec.get_feature_names_out()[selector.get_support()].tolist()
    return {
        "version": 2,
        "languages": LANGUAGES,
        "features": features,
        "temperature": round(float(calibration["temperature"]), 4),
        "lengthPower": float(calibration["lengthPower"]),
        "suggestFrom": float(calibration["suggestFrom"]),
        "logPriors": np.round(model.class_log_prior_, DIGITS).tolist(),
        "logLikelihoods": np.round(model.feature_log_prob_, DIGITS).tolist(),
    }


def raw_scores(exported: dict, texts: list[str]):
    vec = CountVectorizer(analyzer=code_features, lowercase=False, vocabulary=exported["features"])
    counts = vec.transform(texts)
    scores = counts @ np.array(exported["logLikelihoods"]).T + np.array(exported["logPriors"])
    return np.asarray(scores), np.asarray(counts.sum(axis=1)).ravel().astype(float)


def calibrated(scores, sizes, temperature: float, power: float):
    scale = temperature * np.maximum(sizes, 1.0) ** power
    scaled = scores / scale[:, None]
    scaled = scaled - scaled.max(axis=1, keepdims=True)
    weights = np.exp(scaled)
    return weights / weights.sum(axis=1, keepdims=True)


def log_loss(probabilities, labels) -> float:
    return float(-np.mean(np.log(probabilities[np.arange(len(labels)), labels] + 1e-12)))


def fit_calibration(scores, sizes, labels) -> tuple[float, float]:
    pairs = [(temperature, power) for power in LENGTH_POWERS for temperature in TEMPERATURES]
    return min(pairs, key=lambda pair: log_loss(calibrated(scores, sizes, *pair), labels))


def choose_threshold(probabilities, labels) -> float:
    correct = probabilities.argmax(axis=1) == labels
    confidence = probabilities.max(axis=1)
    for threshold in THRESHOLDS:
        picked = confidence >= threshold
        if picked.any() and correct[picked].mean() >= TARGET_PRECISION:
            return float(threshold)
    return float(THRESHOLDS[-1])


def predict_exported(exported: dict, texts: list[str]):
    scores, sizes = raw_scores(exported, texts)
    return calibrated(scores, sizes, exported.get("temperature", 1.0), exported.get("lengthPower", 0.0)), sizes > 0


def percent(value: float) -> str:
    return f"{value * 100:.1f}%"


def main() -> None:
    started = time.time()
    samples = load_dataset()
    by_split = {split: [s for s in samples if s["split"] == split] for split in ("train", "val", "test")}
    texts = {split: [s["text"] for s in rows] for split, rows in by_split.items()}
    labels = {split: np.array([LANGUAGES.index(s["language"]) for s in rows]) for split, rows in by_split.items()}
    print({split: len(rows) for split, rows in by_split.items()})

    search = []
    for kinds_name, kinds in FEATURE_KINDS.items():
        vec = vectorizer(kinds)
        train_counts = vec.fit_transform(texts["train"])
        val_counts = vec.transform(texts["val"])
        for limit in FEATURE_LIMITS:
            selector = SelectKBest(chi2, k=min(limit, train_counts.shape[1])).fit(train_counts, labels["train"])
            train_x, val_x = selector.transform(train_counts), selector.transform(val_counts)
            for alpha in ALPHAS:
                predicted = MultinomialNB(alpha=alpha).fit(train_x, labels["train"]).predict(val_x)
                row = {
                    "kinds": kinds_name,
                    "limit": limit,
                    "alpha": alpha,
                    "accuracy": accuracy_score(labels["val"], predicted),
                    "macroF1": f1_score(labels["val"], predicted, average="macro"),
                }
                search.append(row)
                print(f"{kinds_name:<28} {limit:>5} features  alpha {alpha:<5} val macro-F1 {row['macroF1']:.4f}")

    best = max(search, key=lambda row: row["macroF1"])
    chosen = sorted((row for row in search if row["macroF1"] >= best["macroF1"] - 0.005), key=lambda row: (row["limit"], -row["macroF1"]))[0]
    print(f"\nbest on validation: {best}\nchosen (smallest model within 0.5 points): {chosen}")

    kinds = FEATURE_KINDS[chosen["kinds"]]
    vec, selector, train_model = fit(texts["train"], labels["train"], kinds, chosen["limit"], chosen["alpha"])
    val_scores, val_sizes = raw_scores(export(vec, selector, train_model), texts["val"])
    temperature, power = fit_calibration(val_scores, val_sizes, labels["val"])
    suggest_from = choose_threshold(calibrated(val_scores, val_sizes, temperature, power), labels["val"])
    calibration = {"temperature": temperature, "lengthPower": power, "suggestFrom": suggest_from}
    print(f"calibration fitted on validation: {calibration}")
    train_x = selector.transform(vec.transform(texts["train"]))
    val_x = selector.transform(vec.transform(texts["val"]))
    logistic = LogisticRegression(max_iter=LOGISTIC_ITERATIONS, C=1.0).fit(train_x, labels["train"])
    logistic_val = f1_score(labels["val"], logistic.predict(val_x), average="macro")
    print(f"logistic regression on the same features: val macro-F1 {logistic_val:.4f}")

    final_texts = texts["train"] + texts["val"]
    final_labels = np.concatenate([labels["train"], labels["val"]])
    vec, selector, model = fit(final_texts, final_labels, kinds, chosen["limit"], chosen["alpha"])
    exported = export(vec, selector, model, calibration)

    test_scores, test_sizes = raw_scores(exported, texts["test"])
    known = test_sizes > 0
    probabilities = calibrated(test_scores, test_sizes, exported["temperature"], exported["lengthPower"])
    uncalibrated = calibrated(test_scores, test_sizes, 1.0, 0.0)
    predicted = probabilities.argmax(axis=1)
    truth = labels["test"]
    precision, recall, f1, support = precision_recall_fscore_support(truth, predicted, labels=range(len(LANGUAGES)), zero_division=0)
    confusion = confusion_matrix(truth, predicted, labels=range(len(LANGUAGES)))
    majority = int(np.bincount(final_labels).argmax())
    baseline = np.full_like(truth, majority)
    lines = np.array([s["lines"] for s in by_split["test"]])
    confident = probabilities.max(axis=1) >= suggest_from
    confident_before = uncalibrated.max(axis=1) >= suggest_from
    logistic_final = LogisticRegression(max_iter=LOGISTIC_ITERATIONS, C=1.0).fit(selector.transform(vec.transform(final_texts)), final_labels)
    logistic_test = logistic_final.predict(selector.transform(vec.transform(texts["test"])))

    metrics = {
        "model": "Multinomial Naive Bayes on code-token counts",
        "languages": LANGUAGES,
        "samples": {split: len(rows) for split, rows in by_split.items()},
        "chosen": chosen,
        "test": {
            "accuracy": accuracy_score(truth, predicted),
            "macroF1": f1_score(truth, predicted, average="macro"),
            "perClass": [
                {"language": LANGUAGES[k], "precision": precision[k], "recall": recall[k], "f1": f1[k], "support": int(support[k])}
                for k in range(len(LANGUAGES))
            ],
            "confusion": confusion.tolist(),
            "byLength": [
                {"bucket": name, "samples": int(((lines >= low) & (lines <= high)).sum()), "accuracy": float((predicted == truth)[(lines >= low) & (lines <= high)].mean())}
                for name, low, high in LENGTH_BUCKETS
            ],
            "confident": {"threshold": suggest_from, "share": float(confident.mean()), "accuracy": float((predicted == truth)[confident].mean())},
            "calibration": {
                "temperature": exported["temperature"],
                "lengthPower": exported["lengthPower"],
                "suggestFrom": exported["suggestFrom"],
                "logLossBefore": log_loss(uncalibrated, truth),
                "logLossAfter": log_loss(probabilities, truth),
                "confidentBefore": {"share": float(confident_before.mean()), "accuracy": float((predicted == truth)[confident_before].mean())},
            },
            "noKnownFeatures": int((~known).sum()),
        },
        "comparison": {
            "baseline": {"name": "always the most common language", "accuracy": accuracy_score(truth, baseline), "macroF1": f1_score(truth, baseline, average="macro")},
            "logisticRegression": {"valMacroF1": logistic_val, "accuracy": accuracy_score(truth, logistic_test), "macroF1": f1_score(truth, logistic_test, average="macro")},
        },
        "search": search,
        "modelSize": {"features": len(exported["features"]), "bytes": 0},
        "seconds": 0,
    }

    model_json = json.dumps(exported, separators=(",", ":"))
    metrics["modelSize"]["bytes"] = len(model_json.encode("utf-8"))
    MODEL.write_text(model_json + "\n", encoding="utf-8")

    rng = random.Random(7)
    usable = [i for i in range(len(texts["test"])) if known[i]]
    parity = [
        {"text": texts["test"][i], "language": LANGUAGES[int(predicted[i])], "probability": round(float(probabilities[i].max()), 6)}
        for i in sorted(rng.sample(usable, min(PARITY_SAMPLES, len(usable))))
    ]
    RESULTS.mkdir(exist_ok=True)
    (RESULTS / "parity.json").write_text(json.dumps(parity, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    figure, axis = plt.subplots(figsize=(9, 8))
    normalized = confusion / confusion.sum(axis=1, keepdims=True)
    axis.imshow(normalized, cmap="Blues", vmin=0, vmax=1)
    axis.set_xticks(range(len(LANGUAGES)), LANGUAGES, rotation=45, ha="right")
    axis.set_yticks(range(len(LANGUAGES)), LANGUAGES)
    axis.set_xlabel("predicted")
    axis.set_ylabel("true language")
    axis.set_title("Confusion matrix on the test set (share of each row)")
    for row in range(len(LANGUAGES)):
        for column in range(len(LANGUAGES)):
            if confusion[row, column]:
                axis.text(column, row, confusion[row, column], ha="center", va="center", fontsize=8, color="white" if normalized[row, column] > 0.5 else "black")
    figure.tight_layout()
    figure.savefig(RESULTS / "confusion.png", dpi=150)

    test = metrics["test"]
    comparison = metrics["comparison"]
    report = [
        "| Model | Accuracy | Macro F1 |",
        "|---|---|---|",
        f"| Naive Bayes (chosen, in the app) | {percent(test['accuracy'])} | {percent(test['macroF1'])} |",
        f"| Logistic regression, same features | {percent(comparison['logisticRegression']['accuracy'])} | {percent(comparison['logisticRegression']['macroF1'])} |",
        f"| Baseline: {comparison['baseline']['name']} | {percent(comparison['baseline']['accuracy'])} | {percent(comparison['baseline']['macroF1'])} |",
        "",
        "| Language | Precision | Recall | F1 | Test snippets |",
        "|---|---|---|---|---|",
        *[f"| {row['language']} | {percent(row['precision'])} | {percent(row['recall'])} | {percent(row['f1'])} | {row['support']} |" for row in test["perClass"]],
        "",
        "| Snippet length | Test snippets | Accuracy |",
        "|---|---|---|",
        *[f"| {row['bucket']} | {row['samples']} | {percent(row['accuracy'])} |" for row in test["byLength"]],
        "",
        f"| Probabilities | Answers with probability >= {suggest_from} | Of them correct | Log loss |",
        "|---|---|---|---|",
        f"| Raw Naive Bayes | {percent(test['calibration']['confidentBefore']['share'])} | {percent(test['calibration']['confidentBefore']['accuracy'])} | {test['calibration']['logLossBefore']:.3f} |",
        f"| After length-aware temperature scaling (T = {test['calibration']['temperature']}, power {test['calibration']['lengthPower']}) | {percent(test['confident']['share'])} | {percent(test['confident']['accuracy'])} | {test['calibration']['logLossAfter']:.3f} |",
        "",
        "| Features | Best validation macro F1 |",
        "|---|---|",
        *[f"| {name} | {percent(max(row['macroF1'] for row in search if row['kinds'] == name))} |" for name in FEATURE_KINDS],
    ]
    metrics["seconds"] = round(time.time() - started)
    (RESULTS / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    (RESULTS / "metrics.md").write_text("\n".join(report) + "\n", encoding="utf-8")

    print(f"\ntest accuracy {percent(test['accuracy'])}, macro F1 {percent(test['macroF1'])}")
    print(f"logistic regression {percent(comparison['logisticRegression']['accuracy'])}, baseline {percent(comparison['baseline']['accuracy'])}")
    print(f"model: {len(exported['features'])} features, {metrics['modelSize']['bytes'] // 1024} KB -> {MODEL}")


if __name__ == "__main__":
    main()
