#%%
import numpy as np
from PIL import Image
from skimage.feature import hog
from sklearn.ensemble import RandomForestClassifier
from sklearn.tree import DecisionTreeClassifier
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
# %%
IMG_W, IMG_H = 96, 128
H_BINS, S_BINS, V_BINS = 12, 4, 4
N_COLOUR = H_BINS + S_BINS + V_BINS + 1 
# %%
"""
model.py  –  MAKING the model
 - extract_features(): turns a clothing image into numbers
 - build_model():      creates the algorithm (Random Forest, Decision Tree or KNN)
"""
import numpy as np
from PIL import Image
from skimage.feature import hog
from sklearn.ensemble import RandomForestClassifier
from sklearn.tree import DecisionTreeClassifier
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

# ================= FEATURES =================
IMG_W, IMG_H = 96, 128
H_BINS, S_BINS, V_BINS = 12, 4, 4
N_COLOUR = H_BINS + S_BINS + V_BINS + 1     # colour features + garment_area


def extract_features(img):
    """Image (file path, PIL image or numpy array) -> 1D array of numbers."""
    if isinstance(img, str):
        img = Image.open(img)
    elif isinstance(img, np.ndarray):
        img = Image.fromarray(img.astype(np.uint8))
    img = img.convert("RGB").resize((IMG_W, IMG_H))

    # --- Colour: only the garment, ignore white background ---
    hsv = np.asarray(img.convert("HSV")).reshape(-1, 3)
    is_background = (hsv[:, 2] > 220) & (hsv[:, 1] < 30)
    garment = hsv[~is_background]
    if len(garment) < 50:
        garment = hsv

    h = np.histogram(garment[:, 0], bins=H_BINS, range=(0, 256))[0]
    s = np.histogram(garment[:, 1], bins=S_BINS, range=(0, 256))[0]
    v = np.histogram(garment[:, 2], bins=V_BINS, range=(0, 256))[0]
    colour = np.concatenate([h, s, v]) / len(garment)
    garment_area = [1 - is_background.mean()]

    # --- Shape: HOG (edges / outline: collars, sleeves, hoods) ---
    gray = np.asarray(img.convert("L"))
    shape = hog(gray, orientations=9, pixels_per_cell=(16, 16), cells_per_block=(2, 2))

    return np.concatenate([colour, garment_area, shape]).astype(np.float32)
# %%
def feature_names(n_total):
    return ([f"hue_{i}" for i in range(H_BINS)]
            + [f"saturation_{i}" for i in range(S_BINS)]
            + [f"brightness_{i}" for i in range(V_BINS)]
            + ["garment_area"]
            + [f"shape_hog_{i}" for i in range(n_total - N_COLOUR)])
# %%
def build_model(name="random_forest"):
    """Create an (untrained) model by name."""
    if name == "random_forest":
        return RandomForestClassifier(
            n_estimators=300,          # 300 trees vote
            max_depth=20,
            class_weight="balanced",   # fair to classes with fewer images
            n_jobs=-1,
            random_state=42,
        )
    if name == "decision_tree":
        return DecisionTreeClassifier(
            max_depth=10,
            class_weight="balanced",
            random_state=42,
        )
    if name == "knn":
        return make_pipeline(
            StandardScaler(),
KNeighborsClassifier(n_neighbors=5, metric="cosine"),
        )
    raise ValueError(f"Unknown model: {name}")

# %%
