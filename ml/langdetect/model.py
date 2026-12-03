import numpy as np
from sklearn.feature_extraction.text import CountVectorizer

from .features import code_features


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


def predict_exported(exported: dict, texts: list[str]):
    scores, sizes = raw_scores(exported, texts)
    return calibrated(scores, sizes, exported.get("temperature", 1.0), exported.get("lengthPower", 0.0)), sizes > 0
