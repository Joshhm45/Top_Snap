#%%
import os
import joblib
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, f1_score, classification_report, ConfusionMatrixDisplay

# %%
from model import (
    extract_features, feature_names, build_model,
    H_BINS, S_BINS, V_BINS, N_COLOUR,
)

MODELS_TO_TRAIN = ["random_forest", "decision_tree", "knn"]
MIN_PER_CLASS = 50
RUN_SHAP = True
os.makedirs("results", exist_ok=True)
# %%
df = pd.read_csv("products.csv", dtype={"article_id": str})
df = df[df["image"].apply(os.path.exists)]
counts = df["product_type_name"].value_counts()
df = df[df["product_type_name"].isin(counts[counts >= MIN_PER_CLASS].index)].reset_index(drop=True)
print("Classes:\n", df["product_type_name"].value_counts(), "\n")

# %%
if os.path.exists("features.npy") and len(np.load("features.npy")) == len(df):
    print("Loading cached features...")
    X = np.load("features.npy")
else:
    print("Extracting features from images...")
    feats = []
    for i, path in enumerate(df["image"]):
        feats.append(extract_features(path))
        if (i + 1) % 200 == 0:
            print(f"  {i + 1}/{len(df)}")
    X = np.stack(feats)
    np.save("features.npy", X)

y = df["product_type_name"].to_numpy(dtype=str)
names = feature_names(X.shape[1])
print("Features:", X.shape)
# %%
X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, stratify=y, random_state=42
)
print(f"Train: {len(X_train)}   Test: {len(X_test)}\n")

# %%
results, trained = {}, {}
for name in MODELS_TO_TRAIN:
    print(f"=== {name} ===")
    model = build_model(name)
    model.fit(X_train, y_train)
    pred = model.predict(X_test)

    acc = accuracy_score(y_test, pred)
    f1 = f1_score(y_test, pred, average="macro")
    results[name], trained[name] = (acc, f1), model
    print(f"accuracy = {acc:.3f}   macro-F1 = {f1:.3f}")
    print(classification_report(y_test, pred, zero_division=0))

    fig, ax = plt.subplots(figsize=(10, 8))
    ConfusionMatrixDisplay.from_predictions(y_test, pred, xticks_rotation=45, ax=ax)
    ax.set_title(f"Confusion matrix – {name}")
    plt.tight_layout()
    plt.savefig(f"results/confusion_{name}.png", dpi=150)
    plt.close()
# %%
labels = list(results)
x = np.arange(len(labels))
plt.figure(figsize=(7, 4))
plt.bar(x - 0.2, [results[m][0] for m in labels], width=0.4, label="Accuracy")
plt.bar(x + 0.2, [results[m][1] for m in labels], width=0.4, label="Macro F1")
plt.xticks(x, labels)
plt.ylim(0, 1)
plt.title("Model comparison")
plt.legend()
plt.tight_layout()
plt.savefig("results/model_comparison.png", dpi=150)
plt.close()
# %%
if RUN_SHAP and "random_forest" in trained:
    import shap
    print("Computing SHAP (a few minutes)...")
    rf = trained["random_forest"]
    sample = X_test[:50]
    sv = shap.TreeExplainer(rf).shap_values(sample)
    sv = np.stack(sv, axis=-1) if isinstance(sv, list) else sv   # (samples, features, classes)

    imp = np.abs(sv).mean(axis=(0, 2))
    groups = {
        "Hue (colour)": imp[:H_BINS].sum(),
        "Saturation": imp[H_BINS:H_BINS + S_BINS].sum(),
        "Brightness": imp[H_BINS + S_BINS:N_COLOUR - 1].sum(),
        "Garment area": imp[N_COLOUR - 1],
        "Shape (HOG)": imp[N_COLOUR:].sum(),
    }
    plt.figure(figsize=(7, 4))
    plt.barh(list(groups), list(groups.values()))
    plt.xlabel("Total mean |SHAP value|")
    plt.title("What the Random Forest relies on")
    plt.tight_layout()
    plt.savefig("results/shap_groups.png", dpi=150)
    plt.close()
# %%
best = max(results, key=lambda m: results[m][1])
joblib.dump({"model": trained[best], "name": best, "X": X, "df": df, "names": names},
            "snapfit_model.joblib")
print(f"\nBest model: {best}  → saved to snapfit_model.joblib")
print("Charts saved in results/")
# %%
