#%%
import joblib
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, f1_score, classification_report
#%%
bundle = joblib.load("snapfit_model.joblib")
model, X, df = bundle["model"], bundle["X"], bundle["df"]
y = df["product_type_name"].to_numpy(dtype=str)
#%%
# Same split as train.py, so this is the same test set
_, X_test, _, y_test = train_test_split(
    X, y, test_size=0.2, stratify=y, random_state=42
)
#%%
pred = model.predict(X_test)
#%%
print("Model:", bundle["name"])
#%%
print(f"Accuracy: {accuracy_score(y_test, pred):.3f}")
#%%
print(f"Macro-F1: {f1_score(y_test, pred, average='macro'):.3f}")
#%%
print(classification_report(y_test, pred, zero_division=0))
# %%
