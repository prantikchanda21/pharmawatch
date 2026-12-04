"""Train the patient-language symptom normaliser (character TF-IDF nearest alias).

v1.1 changes
- Trains on the expanded lexicon (data/symptom_synonyms.json after
  pipeline/expand_lexicon.py): lay English, Indian English, Hinglish, Devanagari.
- Noise augmentation: each training alias is indexed together with seeded
  spelling variants (deletions, transpositions, vowel doubling and common
  Hinglish transliteration swaps such as ee/i, oo/u, aa/a, w/v, z/j, kh/k).
- Hyper-parameters (n-gram range, sublinear tf, augmentation) are chosen by
  grouped cross-validation on the training aliases only; the decision
  threshold is calibrated against out-of-vocabulary non-symptom phrases.
- The held-out protocol is unchanged from v1.0 (25% of aliases per term plus a
  deletion typo of each), so the reported numbers are directly comparable.
"""
import json
import random
import unicodedata
from collections import defaultdict
from itertools import product
from pathlib import Path

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "data/models"
SEED = 1729

# Phrases a reporter writes that are not adverse events; the threshold must reject them.
NEGATIVES = [
    "after taking the tablet", "since two days", "my mother", "in the morning", "after food",
    "started yesterday", "doctor prescribed", "took two tablets", "for blood pressure",
    "for sugar", "for fever medicine", "once a day", "at night only", "kal se", "do din se",
    "dawai lene ke baad", "khana khane ke baad", "subah se", "meri maa", "doctor ne bola",
    "tablet khayi", "for my diabetes", "bought from pharmacy", "on empty stomach",
    "with milk", "second dose", "stopped the medicine", "dose badhayi", "generic version",
    "pharmacist said", "my father aged sixty", "ek hafte se", "office ja raha tha",
    "travelling by bus", "while watching tv", "after the injection", "on the left side",
    "happened again today", "not sure why", "please help", "what should i do",
]
TRANSLIT = [("ee", "i"), ("i", "ee"), ("oo", "u"), ("u", "oo"), ("aa", "a"), ("a", "aa"),
            ("w", "v"), ("v", "w"), ("z", "j"), ("j", "z"), ("ph", "f"), ("kh", "k"),
            ("sh", "s"), ("th", "t"), ("dh", "d"), ("ch", "chh"), ("e", "ai"), ("q", "k")]


def norm(s):
    return " ".join(unicodedata.normalize("NFKC", s).lower().split())


def variants(alias, rng, k):
    """Seeded spelling variants of an alias, excluding the alias itself."""
    out = set()
    letters = [i for i, c in enumerate(alias) if c.isascii() and c.isalpha()]
    if not letters:
        return []
    attempts = 0
    while len(out) < k and attempts < k * 12:
        attempts += 1
        s = alias
        op = rng.random()
        if op < 0.3 and len(letters) > 3:
            i = rng.choice(letters[1:])
            s = s[:i] + s[i + 1:]
        elif op < 0.5 and len(letters) > 3:
            i = rng.choice(letters[:-1])
            if i + 1 < len(s) and s[i + 1].isalpha():
                s = s[:i] + s[i + 1] + s[i] + s[i + 2:]
        elif op < 0.65:
            i = rng.choice(letters)
            s = s[:i] + s[i] + s[i:]
        else:
            a, b = rng.choice(TRANSLIT)
            if a in s:
                idx = [j for j in range(len(s)) if s.startswith(a, j)]
                j = rng.choice(idx)
                s = s[:j] + b + s[j + len(a):]
        if s != alias and len(s) >= 3:
            out.add(s)
    return sorted(out)


def build_index(examples, labels, cfg, rng):
    texts, rows = [], []
    for text, pt in zip(examples, labels):
        texts.append(text)
        rows.append(pt)
        for v in variants(text, rng, cfg["augment"]):
            texts.append(v)
            rows.append(pt)
    tf = TfidfVectorizer(analyzer="char_wb", ngram_range=cfg["ngram"], lowercase=True,
                         sublinear_tf=cfg["sublinear"], dtype=np.float32)
    mat = tf.fit_transform(texts).tocsr()
    return tf, mat, texts, rows


def rank(tf, mat, rows, queries):
    scores = (tf.transform(queries) @ mat.T).toarray()
    ranked = []
    for row in scores:
        order = np.argsort(-row, kind="stable")
        seen, out = set(), []
        for i in order:
            if row[i] <= 0:
                break
            if rows[i] not in seen:
                seen.add(rows[i])
                out.append((rows[i], float(row[i])))
            if len(out) == 3:
                break
        ranked.append(out)
    return ranked


def typo(s, rng):
    idx = [i for i in range(1, len(s) - 1) if s[i].isascii() and s[i].isalpha()]
    if not idx:
        return None
    i = rng.choice(idx)
    return s[:i] + s[i + 1:]


def split(aliases, rng, frac=0.25):
    groups = defaultdict(list)
    for alias, pt in aliases.items():
        groups[pt].append(alias)
    held, training = [], []
    for pt, examples in sorted(groups.items()):
        candidates = [s for s in examples if s != pt]
        rng.shuffle(candidates)
        k = max(1, int(len(candidates) * frac))
        held.extend(candidates[:k])
        training.extend([pt] + candidates[k:])
    return held, training


def queries_for(held, aliases, rng, noisy=False):
    q = [(s, aliases[s]) for s in held]
    q.extend((t, aliases[s]) for s in held if (t := typo(s, rng)) and t not in aliases)
    if noisy:
        # Reporters also transpose letters and vary Hinglish transliteration.
        noise = random.Random(rng.random())
        q.extend((v, aliases[s]) for s in held for v in variants(s, noise, 1) if v not in aliases)
    return q


def accuracy(ranked, expected):
    top1 = np.mean([bool(r) and r[0][0] == e for r, e in zip(ranked, expected)])
    top3 = np.mean([e in [p for p, _ in r] for r, e in zip(ranked, expected)])
    return float(top1), float(top3)


def evaluate(train_aliases, eval_queries, aliases, cfg, seed):
    tf, mat, _, rows = build_index(train_aliases, [aliases[a] for a in train_aliases], cfg,
                                   random.Random(seed))
    ranked = rank(tf, mat, rows, [q for q, _ in eval_queries])
    return accuracy(ranked, [e for _, e in eval_queries]), ranked


def calibrate(ranked, expected, neg_scores):
    """Pick the similarity cut-off maximising correct accepts minus false accepts."""
    best = (-1e9, 0.6)
    for t in np.arange(0.30, 0.90, 0.01):
        correct = sum(bool(r) and r[0][1] >= t and r[0][0] == e for r, e in zip(ranked, expected))
        wrong = sum(bool(r) and r[0][1] >= t and r[0][0] != e for r, e in zip(ranked, expected))
        false_pos = sum(s >= t for s in neg_scores)
        utility = (correct - wrong) / len(expected) - false_pos / len(neg_scores)
        if utility > best[0]:
            best = (utility, round(float(t), 2))
    return best[1]


def train():
    aliases = {norm(k): v for k, v in json.loads((ROOT / "data/symptom_synonyms.json").read_text()).items()}
    rng = random.Random(SEED)
    held, training = split(aliases, rng)
    validation = queries_for(held, aliases, rng)

    # Model selection: 4-fold CV inside the training aliases only.
    grid = [dict(ngram=n, sublinear=s, augment=a)
            for n, s, a in product([(2, 4), (1, 4), (2, 5), (3, 5)], [False, True], [0, 4, 8])]
    cv_scores = []
    for cfg in grid:
        fold_scores = []
        for fold in range(4):
            frng = random.Random(SEED + fold)
            sub = {a: aliases[a] for a in training}
            inner_held, inner_train = split(sub, frng)
            q = queries_for(inner_held, aliases, frng, noisy=True)
            (t1, t3), _ = evaluate(inner_train, q, aliases, cfg, SEED + fold)
            fold_scores.append(t1 + 0.25 * t3)
        cv_scores.append((float(np.mean(fold_scores)), cfg))
    cv_scores.sort(key=lambda x: -x[0])
    best_cfg = cv_scores[0][1]

    (top1, top3), ranked = evaluate(training, validation, aliases, best_cfg, SEED)
    baseline_cfg = dict(ngram=(2, 4), sublinear=False, augment=0)
    (b1, b3), _ = evaluate(training, validation, aliases, baseline_cfg, SEED)
    noisy_validation = queries_for(held, aliases, random.Random(SEED + 99), noisy=True)
    (n1, n3), _ = evaluate(training, noisy_validation, aliases, best_cfg, SEED)
    (nb1, nb3), _ = evaluate(training, noisy_validation, aliases, baseline_cfg, SEED)

    # Threshold calibration on training-side queries plus non-symptom negatives.
    tf, mat, _, rows = build_index(training, [aliases[a] for a in training], best_cfg, random.Random(SEED))
    neg = [r[0][1] if r else 0.0 for r in rank(tf, mat, rows, NEGATIVES)]
    threshold = calibrate(ranked, [e for _, e in validation], neg)
    accepted = [bool(r) and r[0][1] >= threshold for r in ranked]
    precision_at_t = float(np.mean([r[0][0] == e for r, (_, e), a in zip(ranked, validation, accepted) if a])) if any(accepted) else 0.0

    metrics = {
        "name": "symptom-normalizer", "version": "1.1", "seed": SEED,
        "top1": top1, "top3": top3, "n": len(validation), "n_held_out_aliases": len(held),
        "baseline_same_split": {"top1": b1, "top3": b3, "config": "char 2-4, no augmentation (v1.0 model)"},
        "noisy_held_out": {"n": len(noisy_validation), "top1": n1, "top3": n3,
                           "baseline_top1": nb1, "baseline_top3": nb3,
                           "description": "Same held-out aliases with deletion, transposition, doubling and transliteration noise."},
        "selected_config": {"ngram": list(best_cfg["ngram"]), "sublinear_tf": best_cfg["sublinear"],
                            "noise_variants_per_alias": best_cfg["augment"]},
        "cv_top": [{"score": round(s, 4), "ngram": list(c["ngram"]), "sublinear_tf": c["sublinear"],
                    "augment": c["augment"]} for s, c in cv_scores[:5]],
        "threshold": threshold,
        "coverage_at_threshold": float(np.mean(accepted)),
        "precision_at_threshold": precision_at_t,
        "negative_false_accept_rate": float(np.mean([s >= threshold for s in neg])),
        "lexicon_aliases": len(aliases), "preferred_terms": len(set(aliases.values())),
        "evaluation": "Held-out aliases stratified by preferred term plus a deletion typo of each (v1.0 protocol). "
                      "Hyper-parameters chosen by 4-fold CV within training aliases; deployment index refit on all aliases. "
                      "Scores describe phrase matching only.",
    }

    # Deployment model: refit on every alias with the selected configuration.
    examples = sorted(aliases)
    tf, mat, texts, rows = build_index(examples, [aliases[a] for a in examples], best_cfg, random.Random(SEED))
    labels = sorted(set(rows))
    label_index = {p: i for i, p in enumerate(labels)}
    model = {
        "version": 2, "terms": tf.get_feature_names_out().tolist(), "idf": tf.idf_.round(5).tolist(),
        "ngram": list(best_cfg["ngram"]), "sublinear_tf": best_cfg["sublinear"],
        "labels": labels, "rows": [label_index[p] for p in rows], "aliases": texts,
        "indices": mat.indices.tolist(), "weights": mat.data.round(4).tolist(), "offsets": mat.indptr.tolist(),
        "threshold": threshold,
    }
    DEST.mkdir(parents=True, exist_ok=True)
    (DEST / "symptom.json").write_text(json.dumps(model, ensure_ascii=False, separators=(",", ":")))
    (DEST / "symptom_metrics.json").write_text(json.dumps(metrics, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({k: metrics[k] for k in ("top1", "top3", "baseline_same_split", "noisy_held_out", "selected_config", "threshold",
                                                "precision_at_threshold", "negative_false_accept_rate")}))
    return metrics


if __name__ == "__main__":
    train()
