"""Learns how busy a restaurant is likely to be from its city, cuisines and price, using real Swiggy listings.

Data: "Swiggy Restaurants dataset" by abhijitdahatonde on Kaggle (listed as CC0), 8,680 restaurants in 9 cities.
Run:  python ml/train.py path/to/swiggy.csv
Writes data/demand-model.json, which lib/demand.ts scores without Python.
"""
import hashlib
import json
import sys
from datetime import date
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, log_loss, ndcg_score, roc_auc_score
from sklearn.model_selection import GroupKFold

ROOT = Path(__file__).resolve().parent.parent
SEED = 7
CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"]
# Twiggy's eight cuisines in Swiggy's words, then common others, so their effect is not credited to ours
CUISINES = {
    "South Indian": ["South Indian"], "North Indian": ["North Indian", "Punjabi", "Mughlai"], "Chinese": ["Chinese"],
    "Street Food": ["Street Food", "Chaat"], "Healthy": ["Healthy Food", "Salads"], "Seafood": ["Seafood"], "Biryani": ["Biryani"],
    "Desserts": ["Desserts", "Sweets", "Ice Cream"],
    "Fast Food": ["Fast Food"], "Beverages": ["Beverages", "Juices"], "Pizzas": ["Pizzas"], "Bakery": ["Bakery"], "Snacks": ["Snacks"],
}
OURS = list(CUISINES)[:8]
FEATURES = [f"city={c}" for c in CITIES] + [f"cuisine={c}" for c in CUISINES] + ["price_rank"]


def load(path):
    rows = pd.read_csv(path).drop_duplicates(["Restaurant", "Area"])
    rows["City"] = rows["City"].replace({"Bangalore": "Bengaluru"})
    kinds = rows["Food type"].str.split(",").map(lambda items: {i.strip() for i in items})
    x = pd.DataFrame(index=rows.index)
    for c in CITIES:
        x[f"city={c}"] = (rows["City"] == c).astype(float)
    for name, words in CUISINES.items():
        x[f"cuisine={name}"] = kinds.map(lambda k, words=words: float(bool(k & set(words))))
    # rank within the city, because Swiggy's price and Twiggy's dish prices are on different scales
    x["price_rank"] = rows.groupby("City")["Price"].rank(pct=True)
    # "80 ratings, 2.9 stars" is Swiggy's filler for "too few ratings" (3,273 rows): those are not busy.
    # The star rating is left out of the features, because 2.9 would give that label away.
    filler = (rows["Total ratings"] == 80) & (rows["Avg ratings"] == 2.9)
    busy = ((rows["Total ratings"] >= 100) & ~filler).astype(int)
    return rows, x[FEATURES], busy


def city_cuisine_rate(rows, x, y, train, test):
    """Baseline without ML: how often places in this city with these cuisines are busy, pulled towards the average."""
    overall, city = y.iloc[train].mean(), rows["City"]
    rates = {}
    for c in city.unique():
        for name in CUISINES:
            hits = y.iloc[train][(city.iloc[train] == c) & (x.iloc[train][f"cuisine={name}"] == 1)]
            rates[c, name] = (hits.sum() + 20 * overall) / (len(hits) + 20)
    def score(i):
        found = [rates[city.iloc[i], n] for n in CUISINES if x.iloc[i][f"cuisine={n}"] == 1]
        return np.mean(found) if found else overall
    return np.array([score(i) for i in test])


def boosted():
    return lgb.LGBMClassifier(n_estimators=120, learning_rate=0.05, num_leaves=8, min_child_samples=60, subsample=0.8, subsample_freq=1,
                              colsample_bytree=0.8, reg_lambda=5, random_state=SEED, deterministic=True, force_row_wise=True, n_jobs=1, verbose=-1)


def main(path):
    rows, x, y = load(path)
    # chains such as Subway stay on one side of the split, or the model could just remember them
    folds = list(GroupKFold(5, shuffle=True, random_state=SEED).split(x, y, rows["Restaurant"].str.lower().str.strip()))
    guesses = {name: np.zeros(len(y)) for name in ["Average for everyone", "City and cuisine averages", "Logistic regression", "LightGBM"]}
    for train, test in folds:
        guesses["Average for everyone"][test] = y.iloc[train].mean()
        guesses["City and cuisine averages"][test] = city_cuisine_rate(rows, x, y, train, test)
        guesses["Logistic regression"][test] = LogisticRegression(max_iter=2000).fit(x.iloc[train], y.iloc[train]).predict_proba(x.iloc[test])[:, 1]
        guesses["LightGBM"][test] = boosted().fit(x.iloc[train], y.iloc[train]).predict_proba(x.iloc[test])[:, 1]

    fold_of = np.zeros(len(y), int)
    for i, (_, test) in enumerate(folds):
        fold_of[test] = i
    def measure(p):
        aucs = [roc_auc_score(y[fold_of == i], p[fold_of == i]) for i in range(5)]
        ranked = [ndcg_score([y[m].values], [p[m]], k=10) for c in CITIES for i in range(5) if (m := ((rows["City"] == c).values & (fold_of == i))).any()]
        return {"auc": round(float(np.mean(aucs)), 3), "auc_spread": round(float(np.std(aucs)), 3), "average_precision": round(float(average_precision_score(y, p)), 3),
                "log_loss": round(float(log_loss(y, p)), 3), "ndcg_at_10": round(float(np.mean(ranked)), 3)}
    metrics = {name: measure(p) for name, p in guesses.items()}
    print(f"{len(y)} restaurants, {y.mean():.0%} busy\n\n| Model | AUC | Average precision | Log loss | NDCG@10 per city |\n|---|---|---|---|---|")
    for name, m in metrics.items():
        print(f"| {name} | {m['auc']} ± {m['auc_spread']} | {m['average_precision']} | {m['log_loss']} | {m['ndcg_at_10']} |")

    model = boosted().fit(x, y)
    def tree(node):
        if "leaf_value" in node:
            return round(node["leaf_value"], 6)
        assert node["decision_type"] == "<="
        return [node["split_feature"], round(node["threshold"], 6), tree(node["left_child"]), tree(node["right_child"])]
    trees = [tree(t["tree_structure"]) for t in model.booster_.dump_model()["tree_info"]]

    # one-cuisine places at a middling price, the way Twiggy's restaurants look, for checking the TypeScript scorer
    checks = []
    for c in CITIES:
        for name in OURS:
            row = pd.DataFrame([[0.0] * len(FEATURES)], columns=FEATURES)
            row[[f"city={c}", f"cuisine={name}"]] = 1.0
            row["price_rank"] = 0.5
            checks.append({"city": c, "cuisine": name, "price_rank": 0.5, "busy": round(float(model.predict_proba(row)[0, 1]), 5)})
    out = {
        "version": f"{date.today()}-{hashlib.sha256(Path(path).read_bytes()).hexdigest()[:8]}",
        "source": "Swiggy Restaurants dataset, Kaggle abhijitdahatonde/swiggy-restuarant-dataset, listed CC0", "restaurants": len(y),
        "target": "at least 100 ratings on Swiggy", "metrics": metrics, "features": FEATURES, "trees": trees, "checks": checks,
    }
    (ROOT / "data" / "demand-model.json").write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print("\nMost used:", ", ".join(f for f, _ in sorted(zip(FEATURES, model.booster_.feature_importance("gain")), key=lambda t: -t[1])[:8]))
    grid = pd.DataFrame(checks).pivot(index="cuisine", columns="city", values="busy").round(2)
    print(grid.to_string())


if __name__ == "__main__":
    main(sys.argv[1])
