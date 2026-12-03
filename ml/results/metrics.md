| Model | Accuracy | Macro F1 |
|---|---|---|
| Naive Bayes (chosen, in the app) | 87.6% | 87.2% |
| Logistic regression, same features | 89.4% | 89.0% |
| Baseline: always the most common language | 11.8% | 1.9% |

| Language | Precision | Recall | F1 | Test snippets |
|---|---|---|---|---|
| python | 99.3% | 92.9% | 96.0% | 294 |
| javascript | 57.7% | 82.3% | 67.8% | 282 |
| typescript | 75.5% | 45.5% | 56.8% | 244 |
| java | 95.4% | 93.4% | 94.4% | 244 |
| c | 92.1% | 94.3% | 93.2% | 211 |
| cpp | 92.6% | 93.8% | 93.2% | 240 |
| html | 98.2% | 62.5% | 76.4% | 88 |
| css | 95.5% | 100.0% | 97.7% | 148 |
| markdown | 84.8% | 91.8% | 88.1% | 291 |
| json | 98.0% | 98.7% | 98.3% | 301 |
| shell | 99.0% | 95.3% | 97.1% | 212 |

| Snippet length | Test snippets | Accuracy |
|---|---|---|
| 4-10 lines | 499 | 85.4% |
| 11-20 lines | 768 | 85.4% |
| 21-40 lines | 1288 | 89.7% |

| Probabilities | Answers with probability >= 0.6 | Of them correct | Log loss |
|---|---|---|---|
| Raw Naive Bayes | 99.6% | 87.8% | 2.631 |
| After length-aware temperature scaling (T = 0.9461, power 0.75) | 90.2% | 92.0% | 0.425 |

| Features | Best validation macro F1 |
|---|---|
| words | 84.6% |
| words + pairs | 87.4% |
| words + pairs + line starts | 89.2% |
