# Machine learning: guessing the language of code

In Collab every file is highlighted and run by its extension. A file called `script`, `notes` or
`main.txt` shows up as plain text, even when it is clearly Python. A small model fixes this: it reads the
code and, when it is sure, the editor offers **"Looks like Python"**. One click sets the language, and
the file gets highlighting and the Run button.

Everything about the model is in Python (scikit-learn): collecting the data, preprocessing, training and
evaluation, in [ml/](../../ml). The trained model is exported as a small JSON file. The browser only
applies it, with the same features, and a test checks that it gives the same answers as scikit-learn.

## Requirements

| Requirement | Where it is | How to check |
|---|---|---|
| Dataset description | [Dataset](#dataset) below; counts per language and split in [ml/data/manifest.json](../../ml/data/manifest.json) | `python collect.py` builds it again |
| Preprocessing | [Preprocessing](#preprocessing); code in [ml/langdetect/features.py](../../ml/langdetect/features.py) and [ml/collect.py](../../ml/collect.py) | `python -m pytest` (tokenizer and feature tests) |
| Model architecture | [Model](#model); training in [ml/train.py](../../ml/train.py) | `python train.py` |
| Evaluation on unseen data | [Results](#results); all numbers in [ml/results/metrics.json](../../ml/results/metrics.json), confusion matrix in [ml/results/confusion.png](../../ml/results/confusion.png) | `python train.py` prints the same numbers |
| Usage guide | [How to use it](#how-to-use-it) | `python predict.py some_file` |
| Used in the product | [apps/web/src/lib/language-guess.ts](../../apps/web/src/lib/language-guess.ts), the "Looks like …" button in the editor header | open a file named `script` with Python code in it |
| Same results in the browser | [apps/web/src/lib/language-guess.test.ts](../../apps/web/src/lib/language-guess.test.ts) compares the browser with scikit-learn on 60 test snippets | `pnpm --filter @collab/web test` |
| Tests | [ml/tests](../../ml/tests), and a CI job `ml` in GitHub Actions | `python -m pytest` |

## Dataset

**Task:** a piece of code (4 to 40 lines) → one of 11 languages: Python, JavaScript, TypeScript, Java,
C, C++, HTML, CSS, Markdown, JSON, Shell. These are the languages people use most in Collab, and five of
them can run.

**Where the code comes from.** Only real code written by people, from sources whose language is known
from the file extension, so no labelling by hand was needed:

| Language | Source |
|---|---|
| Python | the Python 3.12 standard library |
| Java | the JDK 25 sources (`java.base`: util, io, lang, net, time, nio) |
| C | Python 3.12's C headers, the `.c` files of the Microsoft C runtime and the Windows SDK, C files from npm packages |
| C++ | the Microsoft C++ runtime and standard library sources, C++ files from npm packages |
| JavaScript, TypeScript, HTML, CSS, Markdown, JSON | the npm packages the project installs (`node_modules`) |
| Shell | the shell scripts shipped with Git for Windows |

The raw dataset is not in the repository (about 18,000 snippets of other projects' code, under their own
licences). [ml/sources.example.json](../../ml/sources.example.json) lists the folders, and
`python collect.py` builds the same dataset again from them: everything is seeded, so the result does not
change between runs.

**How snippets are made** ([collect.py](../../ml/collect.py)):

1. Walk the folders and keep files with the right extension (shell scripts also by their `#!/bin/sh` line).
2. Drop files that are minified or generated: any line longer than 1000 characters or an average line
   longer than 150; files under 200 bytes or over 300 KB; exact duplicates.
3. Take at most 700 files per language and at most 40 from one npm package, so one big package cannot
   fill a whole language.
4. Cut each file into random windows of 4 to 40 lines, at least 40 characters that are not spaces. This is
   what people paste or type: often a part of a file, not the whole file.
5. Split into **train 70% / validation 15% / test 15% by package**: all versions and files of one npm
   package go to the same part, and each file of the other sources is in one part only. So the test set
   has only code the model has never seen, not just new windows of files it trained on.

The result: **17,322 snippets from 4,556 files**.

| Language | Files found | Files used | Train | Validation | Test |
|---|---|---|---|---|---|
| python | 10868 | 700 | 1373 | 301 | 294 |
| javascript | 16074 | 700 | 1309 | 294 | 282 |
| typescript | 1874 | 363 | 1156 | 228 | 244 |
| java | 545 | 545 | 1128 | 241 | 244 |
| c | 308 | 304 | 990 | 215 | 211 |
| cpp | 368 | 368 | 1152 | 235 | 240 |
| html | 209 | 49 | 571 | 198 | 88 |
| css | 141 | 46 | 507 | 338 | 148 |
| markdown | 1417 | 700 | 1353 | 292 | 291 |
| json | 1298 | 700 | 1417 | 301 | 301 |
| shell | 81 | 81 | 933 | 235 | 212 |
| **all** | | 4556 | 11889 | 2878 | 2555 |

HTML and CSS have fewer files, because only a few packages ship them and one package may give at most
15 files. The numbers of snippets are close enough between languages that no class weighting was needed.

## Preprocessing

The same code runs in Python ([features.py](../../ml/langdetect/features.py)) and in the browser
([language-detect.ts](../../packages/shared/src/language-detect.ts)).

1. Only the first 6000 characters are used, which is plenty to decide and keeps the browser fast.
2. Each line is split into **tokens**: names and keywords (`def`, `public`, `className`), numbers, and runs
   of one or two symbols (`=>`, `::`, `</`, `{`, `#`). Case is kept: `None` and `null` are different
   signals.
3. Three kinds of features are counted:
   - `w:` each token (`w:def`, `w:=>`);
   - `b:` each pair of neighbouring tokens on a line (`b:import os`, `b:# include`);
   - `s:` the first token of each line (`s:def`, `s:$`, `s:<`), because languages differ most at the
     start of a line.
4. Features that appear in fewer than 3 training snippets are dropped.
5. The **chi-squared test** keeps the features that tell languages apart best (from a few thousand up to
   10,000; the number is chosen on the validation set).

## Model

**Multinomial Naive Bayes** over feature counts (scikit-learn `MultinomialNB`).

For a snippet with feature counts *n*<sub>f</sub>, the score of a language *c* is

  score(c) = log P(c) + Σ<sub>f</sub> *n*<sub>f</sub> · log P(f | c)

where P(f | c) is the share of feature *f* among all features of language *c* in training, with additive
smoothing α. The language with the highest score wins, and a softmax of the scores gives the
probability shown to the user.

Why this model:

- it learns from counts of tokens, which is exactly what tells programming languages apart;
- it is small enough to run in the browser (a JSON file of weights) and answers in well under a millisecond;
- every weight means something: "how typical is this token for this language", so wrong answers are
  easy to explain;
- it was compared with logistic regression on the same features and with a trivial baseline (see
  [Results](#results)).

**Choosing the settings.** A grid search on the validation set over the feature kinds (words; words and
pairs; words, pairs and line starts), the number of features (2,000, 5,000, 10,000) and α (0.01 to 1),
45 combinations, by macro F1. Among the settings within 0.5 points of the best one, the smallest model is
taken. Then the model is trained again on train + validation and measured **once** on the test set.

**Chosen:** all three feature kinds, 5,000 features, α = 0.03 (validation macro F1 89.0%; the best
setting, 10,000 features and α = 0.3, reached 89.2%, so the model half the size was taken).

**Calibrating the probabilities.** Naive Bayes is far too sure of itself: it gave 0.6 or more to 99.6%
of test snippets, but only 88% of those answers were right. Because the scores grow with the length of
the text, one temperature does not fit both short and long snippets, so the scores are divided by
*T* · *n*<sup>*p*</sup>, where *n* is the number of known features in the snippet. *T* and *p* are fitted
on the validation set (with the model trained without it) by the lowest log loss: **T = 0.946,
p = 0.75**. This changes only the probabilities, never which language wins.

**The threshold for the button** is chosen on the same validation set: the lowest probability at which
at least 95% of the answers are right. It came out as **0.6**. It is saved in the model file
(`suggestFrom`), so the app takes it from the training run.

## Results

All numbers are on the test set: 2,555 snippets from packages and files the model never saw.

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

![Confusion matrix](../../ml/results/confusion.png)

What the numbers say:

- **87.6% accuracy, macro F1 87.2%**, against 11.8% for always answering the most common language.
- Most mistakes are **TypeScript taken for JavaScript** (128 of 244 TypeScript snippets): TypeScript
  without type annotations is the same text as JavaScript. Next, HTML snippets that are only text or only
  script look like Markdown or JavaScript, and some C++ looks like C.
- **Every feature kind helps**: words alone 84.6%, with pairs 87.4%, with line starts 89.2% on validation.
- **Logistic regression** on the same features was a little better on the test set (89.4%) but worse on
  validation (85.0%), and its weights are harder to explain. Naive Bayes stayed: the difference is
  small, and the model is simpler and fully readable.
- **The button can be trusted:** after calibration the app suggests a language for 90% of test snippets,
  and 92% of these suggestions are right (95% on validation; a small drop on unseen packages is expected).
- In the browser a guess for a 40-line snippet takes about **0.25 ms**. The model file is 520 KB and is
  loaded only when a file of unknown language is opened.

## How to use it

### In the app

Create a code file without a known extension (for example `script`) and type or paste code. After half a
second the header shows **"Looks like Python"** when the calibrated probability is at least 0.6. Click it to set the
language: the file gets highlighting, and Run if the language can run. Viewers do not see the button,
because they cannot change files.

### From the command line

```bash
cd ml
python -m venv .venv
.venv/Scripts/activate          # Linux and macOS: source .venv/bin/activate
pip install -r requirements.txt

python predict.py path/to/file
echo 'const total = items.reduce((sum, item) => sum + item.price, 0); console.log(total);' | python predict.py --top 5
```

`predict.py` uses the same exported model as the app and prints the most likely languages with their
probabilities.

### Training again

```bash
cp sources.example.json sources.json   # then set the folders for this computer
python collect.py                       # about 7 minutes: data/dataset.jsonl and data/manifest.json
python train.py                         # grid search, final model, results
python -m pytest
```

`train.py` writes the model to `apps/web/public/language-model.json`, the numbers to
`ml/results/metrics.json` and `metrics.md`, the confusion matrix to `ml/results/confusion.png`, and the
60 snippets for the browser test to `ml/results/parity.json`.

## Limitations

- Only 11 languages. Code in another language still gets one of them, so the app suggests only when the
  calibrated probability is at least 0.6.
- Short snippets (4 to 10 lines) are harder, see the table by length above.
- TypeScript without types looks exactly like JavaScript, and C++ that uses only the C part looks like C;
  most of the remaining mistakes are these pairs.
- The training code comes from libraries (standard libraries, npm packages). Students' code is simpler
  and may differ in style.
