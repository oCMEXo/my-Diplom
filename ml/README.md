# Language detection (Python)

The report is in [docs/ml](../docs/ml/README.md): dataset, preprocessing, model, results and how to use it.

| File | What it does |
|---|---|
| `collect.py` | builds the dataset from the folders in `sources.json` |
| `train.py` | grid search, calibration, final model, results in `results/` |
| `predict.py` | guesses the language of a file or of standard input |
| `langdetect/` | features and data helpers shared by the scripts |
| `tests/` | `python -m pytest` |
