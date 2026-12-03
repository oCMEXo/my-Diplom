| Model | Accuracy | Macro F1 |
|---|---|---|
| Naive Bayes (chosen, in the app) | 88.0% | 87.9% |
| Logistic regression, same features (C = 0.3, tuned on validation) | 90.9% | 91.5% |
| Baseline: always the most common language | 12.2% | 2.0% |

| Language | Precision | Recall | F1 | Test snippets |
|---|---|---|---|---|
| python | 92.8% | 93.8% | 93.3% | 289 |
| javascript | 62.6% | 83.4% | 71.5% | 271 |
| typescript | 69.9% | 52.9% | 60.2% | 206 |
| java | 97.8% | 93.3% | 95.5% | 238 |
| c | 89.8% | 88.4% | 89.1% | 249 |
| cpp | 86.7% | 91.2% | 88.9% | 250 |
| html | 89.2% | 89.2% | 89.2% | 37 |
| css | 98.3% | 84.1% | 90.6% | 138 |
| markdown | 94.6% | 89.8% | 92.2% | 295 |
| json | 98.6% | 96.4% | 97.5% | 302 |
| shell | 98.5% | 99.0% | 98.7% | 198 |

| Snippet length | Test snippets | Accuracy |
|---|---|---|
| 4-10 lines | 542 | 86.5% |
| 11-20 lines | 747 | 87.6% |
| 21-40 lines | 1184 | 89.0% |

| Probabilities | Answers with probability >= 0.65 | Of them correct | Log loss |
|---|---|---|---|
| Raw Naive Bayes | 99.4% | 88.4% | 2.103 |
| After length-aware temperature scaling (T = 0.3584, power 1.0) | 80.4% | 97.5% | 0.341 |

| Features | Best validation macro F1 |
|---|---|
| words | 84.8% |
| words + pairs | 86.6% |
| words + pairs + line starts | 88.5% |
