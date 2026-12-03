# Machine learning: guessing the language of code

In Collab every file is highlighted and run by its extension. A file called `script` or `notes` shows up
as plain text, even when it is clearly Python. A small model fixes this: it reads the code and, when it
is sure, the editor offers **"Looks like Python"**. One click sets the language, and the file gets
highlighting and the Run button.

Everything about the model is in Python (scikit-learn): collecting the data, preprocessing, training and
evaluation, in [ml/](../../ml). The trained model is exported as a JSON file. The browser only applies
it, with the same features, and a test checks that it gives the same answers as scikit-learn.

## Requirements

| Requirement | Where it is | How to check |
|---|---|---|
| Dataset description | [Dataset](#dataset) below; counts per language and split in [ml/data/manifest.json](../../ml/data/manifest.json) | `python collect.py` builds it again |
| Preprocessing | [Preprocessing](#preprocessing); code in [ml/langdetect/features.py](../../ml/langdetect/features.py) and [ml/collect.py](../../ml/collect.py) | `python -m pytest` (tokenizer, feature, snippet and split tests) |
| Model architecture | [Model](#model); training in [ml/train.py](../../ml/train.py), scoring in [ml/langdetect/model.py](../../ml/langdetect/model.py) | `python train.py` |
| Evaluation on unseen data | [Results](#results); all numbers in [ml/results/metrics.json](../../ml/results/metrics.json), confusion matrix in [ml/results/confusion.png](../../ml/results/confusion.png) | `python train.py` prints the same numbers |
| Usage guide | [How to use it](#how-to-use-it) | `python predict.py some_file` |
| Installation and running | [How to use it](#how-to-use-it); pinned versions in [ml/requirements.txt](../../ml/requirements.txt) | the commands below |
| Used in the product | [apps/web/src/components/LanguageSuggestion.tsx](../../apps/web/src/components/LanguageSuggestion.tsx) and [language-guess.ts](../../apps/web/src/lib/language-guess.ts), the "Looks like …" button in the editor header | open a file named `script` with Python code in it; [e2e/tests/language-guess.spec.ts](../../e2e/tests/language-guess.spec.ts) does it in a real browser |
| Same results in the browser | [apps/web/src/lib/language-guess.test.ts](../../apps/web/src/lib/language-guess.test.ts) compares the browser with scikit-learn on 60 test snippets | `pnpm --filter @collab/web test` |
| Tests | [ml/tests](../../ml/tests) (15 tests), and a CI job `ml` in GitHub Actions | `python -m pytest` |

## Dataset

**Task:** a piece of code (4 to 40 lines) → one of 11 languages: Python, JavaScript, TypeScript, Java,
C, C++, HTML, CSS, Markdown, JSON, Shell. These are the five languages Collab can run plus the most
common languages and formats it highlights.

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

The raw dataset is not in the repository: it is about 16,800 snippets of other projects' code, under
their own licences. Only the 60 short test snippets used by the browser test are kept, in
[ml/results/parity.json](../../ml/results/parity.json), and snippets with e-mail addresses are left out of
them. [ml/sources.example.json](../../ml/sources.example.json) lists the folders, and `python collect.py`
builds the dataset again from them. Everything is seeded, so with the same source folders (the same
versions of the JDK, Visual Studio, the Windows SDK, Git for Windows and this lockfile's packages) the
result does not change.

**How snippets are made** ([collect.py](../../ml/collect.py)):

1. Walk the folders and keep files with the right extension (shell scripts also by their `#!/bin/sh`
   line). Links are not followed, so a package that pnpm links into another one is read once, where it
   really is.
2. Drop files that are minified or generated: any line longer than 1000 characters or an average line
   longer than 150; files under 200 bytes or over 300 KB; exact duplicates.
3. Take at most 700 files per language and at most 6 from one npm package, so one big package cannot
   fill a whole language.
4. Cut each file into random windows of 4 to 40 lines with at least 40 characters that are not spaces. The
   line count is taken after trimming empty lines. This is what people paste or type: often a part of a
   file, not the whole file.
5. Split into **train 70% / validation 15% / test 15% by package**: all files and all versions of one npm
   package go to the same part (the package is found from the innermost `node_modules` folder in its
   path), and each file of the other sources is in one part only. Packages are given out so that each
   part gets close to its share. So the test set has only code the model has never seen, not just new
   windows of files it trained on.

The result: **16,766 snippets from 4,485 files**.

| Language | Files found | Files used | Packages or files (train / val / test) | Train | Validation | Test |
|---|---|---|---|---|---|---|
| python | 10868 | 700 | 490 / 105 / 105 | 1364 | 295 | 289 |
| javascript | 15959 | 700 | 207 / 43 / 43 | 1329 | 269 | 271 |
| typescript | 1565 | 336 | 70 / 15 / 15 | 1056 | 234 | 206 |
| java | 545 | 545 | 381 / 82 / 82 | 1116 | 243 | 238 |
| c | 308 | 294 | 201 / 39 / 44 | 1160 | 246 | 249 |
| cpp | 368 | 360 | 247 / 54 / 54 | 1096 | 241 | 250 |
| html | 118 | 33 | 13 / 1 / 3 | 391 | 86 | 37 |
| css | 140 | 36 | 12 / 1 / 1 | 549 | 105 | 138 |
| markdown | 1412 | 700 | 411 / 87 / 87 | 1345 | 291 | 295 |
| json | 1281 | 700 | 426 / 90 / 90 | 1408 | 298 | 302 |
| shell | 81 | 81 | 56 / 13 / 12 | 968 | 203 | 198 |
| **all** | | 4485 | | 11782 | 2511 | 2473 |

HTML and CSS are the weak spot of the data: only a few packages ship them, so validation and test have
only 1 to 3 packages each, and their numbers below are less reliable than the others. The other
languages have dozens to hundreds of packages or files in each part.

## Preprocessing

The same code runs in Python ([features.py](../../ml/langdetect/features.py)) and in the browser
([language-detect.ts](../../packages/shared/src/language-detect.ts)).

1. Only the first 6000 characters are used, which is plenty to decide and keeps the browser fast. A text
   needs at least 40 characters that are not spaces; the check stops as soon as it has found them, so huge
   files cost nothing.
2. Each line is split into **tokens**: names and keywords (`def`, `public`, `className`), numbers, and runs
   of one or two symbols (`=>`, `::`, `</`, `{`, `#`). Case is kept: `None` and `null` are different
   signals.
3. Three kinds of features are counted:
   - `w:` each token (`w:def`, `w:=>`);
   - `b:` each pair of neighbouring tokens on a line (`b:import os`, `b:# include`);
   - `s:` the first token of each line (`s:def`, `s:$`, `s:<`), because languages differ most at the
     start of a line.
4. Features that appear in fewer than 3 training snippets are dropped.
5. The **chi-squared test** keeps the features that tell languages apart best (2,000, 5,000 or 10,000;
   the number is chosen on the validation set).

## Model

**Multinomial Naive Bayes** over feature counts (scikit-learn `MultinomialNB`).

For a snippet with feature counts *n*<sub>f</sub>, the score of a language *c* is

  score(c) = log P(c) + Σ<sub>f</sub> *n*<sub>f</sub> · log P(f | c)

where P(f | c) is the share of feature *f* among all features of language *c* in training, with additive
smoothing α. The language with the highest score wins, and a calibrated softmax of the scores gives the
probability shown to the user.

Why this model:

- it learns from counts of tokens, which is exactly what tells programming languages apart;
- it is small enough to run in the browser (a JSON file of weights) and answers in about 0.2 ms;
- every weight means something: "how typical is this token for this language", so wrong answers are
  easy to explain;
- it was compared with logistic regression on the same features and with a trivial baseline (see
  [Results](#results)).

**Choosing the settings.** A grid search on the validation set over the feature kinds (words; words and
pairs; words, pairs and line starts), the number of features (2,000, 5,000, 10,000) and α (0.01 to 1),
45 combinations, by macro F1. Among the settings within 0.5 points of the best one, the smallest model is
taken. Then the model is trained again on train + validation and measured **once** on the test set.

**Chosen:** words + pairs + line starts, 5,000 features, α = 0.03 (validation macro F1 88.5%, which is also the best setting).

**Calibrating the probabilities.** Naive Bayes is far too sure of itself: on the test set it gave 0.65 or more to
99.4% of snippets, but only 88.4% of those answers were right. Because the scores grow with the length
of the text, one temperature does not fit both short and long snippets, so the scores are divided by
*T* · *n*<sup>*p*</sup>, where *n* is the number of known features in the snippet. *T* and *p* are fitted
on the validation set (with the model trained without it) by the lowest log loss: **T = 0.3584,
p = 1**. This changes only the probabilities, never which language wins.

**The threshold for the button** is chosen on the same validation set: the lowest probability at which
at least 95% of the answers are right. It came out as **0.65**. It is saved in the model file
(`suggestFrom`), so the app takes it from the training run.

## Results

All numbers are on the test set: 2,473 snippets from packages and files the model never saw.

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

![Confusion matrix](../../ml/results/confusion.png)

What the numbers say:

- **88.0% accuracy, macro F1 87.9%**, against 12.2% for always answering the most common language.
- Most mistakes are **TypeScript taken for JavaScript** (86 of 206 TypeScript snippets) and the other way round
  (31): TypeScript without type annotations is the same text as JavaScript. Next come C and C++ (20 C
  snippets taken for C++, 14 the other way).
- **Every feature kind helps**: words alone 84.8%, with pairs 86.6%, with line starts 88.5% on validation.
- **Logistic regression** on the same features, with C tuned on validation (C = 0.3), reached 86.6% macro F1
  on validation, below Naive Bayes, so by the rule set before testing Naive Bayes was kept. On the test set,
  though, logistic regression did better (90.9% accuracy, 91.5% macro F1). The two parts disagree because each
  has only about 2,500 snippets; a next step would be to choose the model by cross-validation over packages.
- **The button can be trusted:** after calibration the app suggests a language for 80.4% of test snippets,
  and 97.5% of these suggestions are right (the target, set on validation, was 95%).
- In the browser a guess for a 40-line snippet takes about **0.2 ms** (measured in Node 22 on a laptop).
  The model file is 522 KB.

## How to use it

### In the app

Create a code file without a known extension (for example `script`) and type or paste code. Half a second
after you stop typing, the header shows **"Looks like Python"** when the calibrated probability reaches
the threshold chosen in training (`suggestFrom` in the model file). Click it to set the language: the file
gets highlighting, and Run if the language can run. Viewers do not see the button, because they cannot
change files, and files with a known extension (including `.txt`) never get it. The model file is loaded
only when such a file is opened, and it is cached for offline use.

### From the command line

You need Python 3.12.

```bash
cd ml
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python predict.py path/to/file
```

The third line is for PowerShell. In Git Bash use `source .venv/Scripts/activate`, on Linux and macOS
`source .venv/bin/activate`. Code can also come from standard input:

```bash
echo 'const total = items.reduce((sum, item) => sum + item.price, 0); console.log(total);' | python predict.py --top 5
```

`predict.py` uses the same exported model as the app and prints the most likely languages with their
probabilities. It says so when it is less sure than the app's threshold.

### Training again

```bash
cp sources.example.json sources.json   # then set the folders for this computer
python collect.py                       # about 7 minutes the first time: data/dataset.jsonl and data/manifest.json
python train.py                         # grid search, calibration, final model, results (about 1 minute)
python -m pytest
```

`collect.py` keeps the file scan in `data/scan-cache.json.gz`, so changing only the split settings takes
seconds; `python collect.py --rescan` reads the folders again. `train.py` writes the model to
`apps/web/public/language-model.json`, the numbers to `ml/results/metrics.json` and `metrics.md`, the
confusion matrix to `ml/results/confusion.png`, and the 60 snippets for the browser test to
`ml/results/parity.json`.

## Limitations

- Only 11 languages. Code in another language still gets one of them, which is why the app suggests a
  language only above the calibrated threshold.
- HTML and CSS are tested on 1 to 3 packages each (see [Dataset](#dataset)), so their scores are rough.
- Python, Java and Shell each come from one source, and some Java and C++ snippets contain the same licence
  headers. The model can partly learn the style of a source, not only of a language, so code written by
  students may score a little lower.
- TypeScript without types looks exactly like JavaScript, and C++ that uses only the C part looks like C.
  Most of the remaining mistakes are these pairs.
- The dataset can be rebuilt exactly only on a computer with the same source folders (it was made on
  Windows with Visual Studio Build Tools, the Windows SDK and Git for Windows).
