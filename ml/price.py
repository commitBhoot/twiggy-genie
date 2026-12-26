"""Learns what each dish fairly costs from the contest's own 3,000 dishes: dish x city x the restaurant's price band.

Run:  python ml/price.py
Writes data/price-model.json, which lib/demand.ts reads. Ratings and cooking times were tried too, but no model beat guessing the average.
"""
import json
from pathlib import Path

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.model_selection import GroupKFold, cross_val_predict

DATA = Path(__file__).resolve().parent.parent / "data"
F = ["dish", "city", "price_band"]
SEED = 7


def read(name):
    return pd.DataFrame(json.loads((DATA / name).read_text(encoding="utf-8")))


def main():
    m = read("dishes.json").merge(read("restaurants.json")[["id", "city", "cuisine", "price_band"]], left_on="restaurant_id", right_on="id")
    m["dish"] = m["name"].str.replace(r"\s*\(.*\)", "", regex=True)
    y, log = m["price"].astype(float), np.log(m["price"])
    x = pd.get_dummies(m[F].astype(str), dtype=float)
    codes = m[F].apply(lambda s: s.astype("category").cat.codes)
    # a whole restaurant is held out each time, so every guess is for a place the model has not seen
    split = {"groups": m["restaurant_id"], "cv": GroupKFold(5, shuffle=True, random_state=SEED)}
    medians = np.zeros(len(m))
    for train, test in split["cv"].split(m, y, m["restaurant_id"]):
        medians[test] = m.iloc[test]["dish"].map(m.iloc[train].groupby("dish")["price"].median())
    trees = lgb.LGBMRegressor(n_estimators=400, learning_rate=0.05, num_leaves=15, min_child_samples=8, random_state=SEED, verbose=-1)
    guesses = {
        "Usual price of the dish": medians,
        "LightGBM": np.exp(cross_val_predict(trees, codes, log, **split)),
        "Log-linear": np.exp(cross_val_predict(Ridge(0.1), x, log, **split)),
    }
    metrics = {k: {"average_error_rupees": round(mean_absolute_error(y, p), 1), "r2": round(r2_score(y, p), 3)} for k, p in guesses.items()}
    print("| Model | Average error | R² |\n|---|---|---|")
    for k, v in metrics.items():
        print(f"| {k} | ₹{v['average_error_rupees']} | {v['r2']} |")
    print(f"\nAt least 15% under the fair price: {(y <= 0.85 * guesses['Log-linear']).mean():.0%} of dishes")

    fit = Ridge(0.1).fit(x, log)
    weights = {c: round(float(w), 5) for c, w in zip(x.columns, fit.coef_)}
    checks = [{"dish": r.dish, "city": r.city, "price_band": int(r.price_band), "fair": round(float(np.exp(p)), 2)}
              for r, p in list(zip(m[F].itertuples(), fit.predict(x)))[::150]]
    out = {"source": "the contest's dishes.json and restaurants.json", "metrics": metrics, "intercept": round(float(fit.intercept_), 5), "weights": weights, "checks": checks}
    (DATA / "price-model.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
