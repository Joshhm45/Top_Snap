"""
app.py  –  SnapFit web app + API (Flask)

Run with:
    flask --app app run --debug --port 5001
Then open http://127.0.0.1:5001

How a search works:
    1. The user sends a photo of a garment.
    2. We white-balance the photo, so a white shirt in indoor light looks white,
       like in the catalog photos (which are shot on a white background).
    3. extract_features() (from model.py) turns the photo into numbers.
    4. The trained classifier predicts the top 3 product types (e.g. "T-shirt").
    5. We compare the photo with every catalog item using cosine similarity
       on the colour features and on the shape (HOG) features.
    6. We keep only items for the chosen gender (male / female), of the predicted
       type (the highest percentage), and skip fabric close-up photos.
    7. We return the most similar items above 60% match as JSON.
"""
import os

import joblib
import numpy as np
from flask import Flask, jsonify, render_template, request, send_from_directory
from PIL import Image, UnidentifiedImageError

from model import N_COLOUR, extract_features

# ================= SETTINGS =================
COLOUR_WEIGHT = 0.5      # how much colour counts in the similarity (0..1); the rest is shape
TOP_K = 8                # how many similar products to return
MIN_MATCH = 0.60         # only return items whose similarity is above this (0.60 = 60% match)
TOP_TYPES = 3            # how many predicted product types to show as bars (results use only the first)
CLOSEUP_TEXTURE = 0.7    # catalog photos whose top/bottom edge is not a smooth background are
                         # fabric close-ups (see is_closeup), so they are never returned
MODEL_PATH = "snapfit_model.joblib"
IMAGE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "images")

# Which catalog section (index_group_name) belongs to which gender.
# "Divided" is H&M's young women's line. Sections not listed here (e.g. "Sport")
# are unisex and are shown for both genders.
GENDER_OF_SECTION = {
    "Menswear": "male",
    "Ladieswear": "female",
    "Divided": "female",
}
GENDERS = ("male", "female")

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024   # reject uploads larger than 10 MB


# ================= LOAD THE MODEL (once, at startup) =================
bundle = joblib.load(MODEL_PATH)
model = bundle["model"]              # trained classifier with predict_proba()
model_name = bundle["name"]          # e.g. "random_forest"
catalog = bundle["df"].reset_index(drop=True)
X_catalog = np.asarray(bundle["X"], dtype=np.float32)

# pandas 3 may store text as pyarrow strings -> convert to plain numpy string arrays
catalog_types = catalog["product_type_name"].to_numpy(dtype=str)
model_classes = np.asarray(model.classes_).astype(str)

# Gender of every catalog item: "male", "female" or "unisex"
catalog_genders = np.array(
    [GENDER_OF_SECTION.get(s, "unisex") for s in catalog["index_group_name"].to_numpy(dtype=str)]
)


def gender_mask(gender):
    """True for catalog items that fit the chosen gender (unisex items always fit)."""
    if gender is None:
        return np.ones(len(catalog), dtype=bool)
    return (catalog_genders == gender) | (catalog_genders == "unisex")


def normalise_rows(matrix):
    """Scale every row to length 1, so a dot product equals the cosine similarity."""
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    norms[norms == 0] = 1.0          # avoid dividing by zero
    return matrix / norms


# Split the catalog features into colour and shape parts and normalise them once.
catalog_colour = normalise_rows(X_catalog[:, :N_COLOUR])
catalog_shape = normalise_rows(X_catalog[:, N_COLOUR:])



# ================= HELPER FUNCTIONS =================
def is_closeup(path):
    """True if a catalog photo is a fabric close-up instead of a whole garment.

    Product shots have a smooth, plain background along the top and bottom edge.
    In a close-up, fabric (stripes, prints, folds) touches the edge, so neighbouring
    pixels there differ a lot. We measure the average difference between neighbours.
    """
    gray = np.asarray(Image.open(path).convert("L").resize((96, 128)), dtype=np.float32)
    edges = np.vstack([gray[:6], gray[-6:]])              # top 6 and bottom 6 rows
    texture = np.abs(np.diff(edges, axis=1)).mean()       # ~0.2 for a plain background
    return texture > CLOSEUP_TEXTURE



def white_balance(img):
    """Scale each colour channel so the brightest part of the photo becomes white.

    Camera photos taken indoors are often grey or yellowish, while catalog photos are
    bright on a pure white background. Catalog-style images (already white) stay the same.
    """
    pixels = np.asarray(img, dtype=np.float32)
    white_point = np.percentile(pixels.reshape(-1, 3), 97, axis=0)   # brightest 3% per channel
    if white_point.min() < 40:           # very dark photo: correcting would only add noise
        return img
    balanced = np.clip(pixels * (255.0 / white_point), 0, 255).astype(np.uint8)
    return Image.fromarray(balanced)


# Check every catalog photo once at startup (20 of the 357 are close-ups)
catalog_is_product_shot = np.array(
    [not is_closeup(os.path.join(IMAGE_DIR, os.path.basename(str(p)))) for p in catalog["image"]]
)



def similarity_to_catalog(features):
    """Weighted cosine similarity between one photo and every catalog item."""
    colour = normalise_rows(features[None, :N_COLOUR])
    shape = normalise_rows(features[None, N_COLOUR:])
    colour_sim = catalog_colour @ colour[0]          # one value per catalog item
    shape_sim = catalog_shape @ shape[0]
    return COLOUR_WEIGHT * colour_sim + (1 - COLOUR_WEIGHT) * shape_sim


def predict_types(features, allowed):
    """Return the TOP_TYPES most likely product types with their confidence.

    `allowed` marks the catalog items for the chosen gender. Types that gender has
    no items of (e.g. "Blouse" for male) get probability 0, and the rest are
    rescaled so they add up to 1 again.
    """
    probs = model.predict_proba(features[None, :])[0]
    types_for_gender = set(catalog_types[allowed])
    keep = np.array([c in types_for_gender for c in model_classes])
    if probs[keep].sum() > 0:
        probs = np.where(keep, probs, 0.0)
        probs = probs / probs.sum()
    best = [i for i in np.argsort(probs)[::-1] if keep[i]][:TOP_TYPES]
    return [{"type": model_classes[i], "confidence": round(float(probs[i]), 4)} for i in best]


def item_to_dict(row, similarity):
    """Turn one catalog row into the JSON shape the front end expects."""
    return {
        "article_id": str(row["article_id"]),
        "name": str(row["prod_name"]),
        "type": str(row["product_type_name"]),
        "colour": str(row["colour_group_name"]),
        "pattern": str(row["graphical_appearance_name"]),
        "section": str(row["index_group_name"]),
        "description": str(row["detail_desc"]),
        "image": "/images/" + os.path.basename(str(row["image"])),
        "similarity": round(float(similarity), 4),
    }


def error(message, status):
    """Send a JSON error message with an HTTP status code."""
    return jsonify({"error": message}), status


# ================= ROUTES =================
@app.get("/")
def index():
    """The web page."""
    return render_template("index.html")


@app.get("/images/<path:filename>")
def catalog_image(filename):
    """Serve a catalog image from the images/ folder (send_from_directory blocks '../' tricks)."""
    return send_from_directory(IMAGE_DIR, filename)


@app.get("/api/health")
def health():
    """Quick check that the server and model are working."""
    return jsonify({
        "status": "ok",
        "model": model_name,
        "items": int(len(catalog)),
        "items_per_gender": {g: int(gender_mask(g).sum()) for g in GENDERS},
    })


@app.post("/api/search")
def search():
    """Upload a photo (+ optional gender) -> predicted type + the most similar catalog items."""
    # 1) Check that a photo was sent
    photo = request.files.get("photo")
    if photo is None or photo.filename == "":
        return error("No photo received. Send an image in the form field 'photo'.", 400)

    # 2) Check the gender (optional; empty = search the whole catalog)
    gender = (request.form.get("gender") or "").strip().lower() or None
    if gender is not None and gender not in GENDERS:
        return error("Gender must be 'male' or 'female'.", 400)
    allowed = gender_mask(gender)

    # 3) Open it as an image
    try:
        img = Image.open(photo.stream)
        img.load()                     # forces PIL to actually read the file
        img = img.convert("RGB")
    except (UnidentifiedImageError, OSError):
        return error("That file is not a valid image. Please use a JPG or PNG photo.", 400)

    # 4) Fix indoor lighting, then image -> features (same function that was used for training)
    features = extract_features(white_balance(img))

    # 5) Predict the product types (only types that exist for this gender)
    top_types = predict_types(features, allowed)
    predicted_type = top_types[0]["type"]

    # 6) Similarity to every catalog item
    sims = similarity_to_catalog(features)

    # 7) Keep only product shots for the chosen gender of the predicted type
    #    (the type with the highest percentage)
    keep = allowed & catalog_is_product_shot & (catalog_types == predicted_type)
    candidates = np.flatnonzero(keep)

    # 8) Keep only items above MIN_MATCH (60%), sort from most to least similar
    #    and take the TOP_K best (may be empty -> "no matches")
    candidates = candidates[sims[candidates] > MIN_MATCH]
    best = candidates[np.argsort(sims[candidates])[::-1][:TOP_K]]
    results = [item_to_dict(catalog.iloc[i], sims[i]) for i in best]

    return jsonify({
        "gender": gender,
        "predicted_type": predicted_type,
        "top_types": top_types,
        "results": results,
    })


# ================= ERROR HANDLERS (always answer in JSON for the API) =================
@app.errorhandler(413)
def too_large(_e):
    return error("The photo is too large (max 10 MB).", 413)


@app.errorhandler(404)
def not_found(_e):
    return error("Not found.", 404)


@app.errorhandler(405)
def wrong_method(_e):
    return error("Method not allowed for this URL.", 405)


@app.errorhandler(500)
def server_error(_e):
    return error("Something went wrong on the server. Please try again.", 500)
