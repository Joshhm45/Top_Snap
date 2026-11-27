# SnapFit

**Author: Joshua Vanbawihumhim**

SnapFit finds clothes that look like yours. You take a photo of a top (or upload one),
pick a collection (**Female** or **Male**), and SnapFit:

1. predicts what type of garment it is (Blouse, Shirt, Sweater, T-shirt or Top), and
2. shows up to 8 of the most similar items from an H&M catalog of 357 products.

It uses classic machine learning, not deep learning: colour histograms and HOG shape
features, a Random Forest classifier, and cosine similarity to rank the matches.

**Live demo:** _[your-site].netlify.app_ (see [Deploying with Netlify](#deploying-with-netlify))

![Model comparison](results/model_comparison.png)

## Run it locally

```bash
cd ShirtStyle
python3 -m venv .venv                                  # only needed once
.venv/bin/python -m pip install -r requirements.txt   # only needed once
.venv/bin/flask --app app run --debug --port 5001
```

Then open **http://127.0.0.1:5001** in your browser.

> Port 5001 is used because macOS AirPlay already uses port 5000.

The trained model (`snapfit_model.joblib`) and the catalog images (`images/`) are already
in the project, so you don't need to retrain anything to run the app.

## How it was built

The project runs as a pipeline. Each step makes the file the next step needs.

| Step | Script | Input | Output |
|------|--------|-------|--------|
| 1. Clean the data | `clean_data.py` | `articles.csv` (H&M Kaggle data) | `articles_clean.csv`: 3,000 adult upper-body garments |
| 2. Download images | `get_kaggle_images.py` | `articles_clean.csv` | `images/` and `products.csv` |
| 3. Train the models | `train.py` | `products.csv`, `images/` | `snapfit_model.joblib`, `features.npy`, charts in `results/` |
| 4. Run the app | `app.py` | `snapfit_model.joblib` | the web app and API |

`model.py` holds the shared code: `extract_features()` (photo → numbers) and
`build_model()` (Random Forest, Decision Tree or KNN).

### Features

Every image is resized to 96 × 128 and turned into one row of numbers:

- **Colour (21 numbers):** hue, saturation and brightness histograms of the garment only
  (the white background is ignored), plus how much of the image the garment fills.
- **Shape (1,260 numbers):** HOG features, which describe edges and outlines such as
  collars, sleeves and hoods.

### Training

`train.py` keeps only product types with at least 50 images, splits the data 80/20, and
trains three models: Random Forest, Decision Tree and KNN. It saves the model with the
best macro-F1 score. It also saves a confusion matrix for each model and a SHAP chart
that shows which features the Random Forest relies on most.

To retrain:

```bash
.venv/bin/python train.py
```

Step 2 needs a Kaggle account and an API token in `~/.kaggle/kaggle.json`, and you must
accept the rules of the *H&M Personalized Fashion Recommendations* competition.

## Deploying with Netlify

> **Status: planned.** The files in this section (`netlify.toml`, `public/`, the Render
> setup) have not been added to the project yet.

Netlify serves static files (HTML, CSS, JavaScript) and can run serverless functions in
JavaScript, TypeScript or Go. It cannot run Python, so it can't run the Flask search with
scikit-learn and the model. The plan splits SnapFit in two:

```
Browser ──► Netlify  (index.html, style.css, app.js)
               │
               │  /api/*  and  /images/*  are forwarded
               ▼
            Render   (app.py: Flask + model + catalog images)
```

The browser only talks to Netlify. Netlify forwards the API and image requests to the
Flask server, so `app.js` can keep calling `/api/search` and no CORS setup is needed.
Netlify also gives the site `https://`, which browsers require before they allow the
camera on a phone.

### 1. Put the Flask API on Render

1. Push the project to GitHub. Leave out `.venv/`, `__pycache__/` and `articles.csv`
   (36 MB, only needed for step 1 of the pipeline) with a `.gitignore`.
2. Add `gunicorn` to `requirements.txt`. It's the production server Render runs instead
   of `flask run`.
3. On [render.com](https://render.com), create a **Web Service** from the GitHub repo:

   | Setting | Value |
   |---------|-------|
   | Runtime | Python |
   | Build command | `pip install -r requirements.txt` |
   | Start command | `gunicorn app:app` |

4. When it's live, check `https://[your-app].onrender.com/api/health`. It should return
   `"status": "ok"`.

Render's free tier puts the server to sleep when nobody uses it. The first search after
a quiet period can take 30–60 seconds while it wakes up, and might time out once.

### 2. Put the front end on Netlify

1. Make a `public/` folder for the static site:
   - `public/index.html`: a copy of `templates/index.html` with the two Flask tags
     changed to plain paths:
     `{{ url_for('static', filename='style.css') }}` → `/style.css` and
     `{{ url_for('static', filename='app.js') }}` → `/app.js`
   - `public/style.css` and `public/app.js`: copies of the files in `static/`
2. Add `netlify.toml` to the project root:

   ```toml
   [build]
     publish = "public"

   [[redirects]]
     from = "/api/*"
     to = "https://[your-app].onrender.com/api/:splat"
     status = 200
     force = true

   [[redirects]]
     from = "/images/*"
     to = "https://[your-app].onrender.com/images/:splat"
     status = 200
     force = true
   ```

   `status = 200` makes these rewrites (proxying) instead of redirects, so the browser
   still sees your Netlify address.
3. On [netlify.com](https://netlify.com), choose **Add new site → Import an existing
   project**, pick the GitHub repo, and leave the build command empty. Netlify reads
   `netlify.toml` and publishes `public/`.
4. Open `https://[your-site].netlify.app` and try a search.

### Keeping the two copies in sync

The page now exists twice: `templates/` + `static/` for running locally, and `public/`
for Netlify. After changing the page, copy the changes into `public/` (or the other way
round) before you push.

## Project structure

```
ShirtStyle/
├── app.py                  Flask web app + API
├── model.py                Feature extraction and model definitions
├── train.py                Trains and compares the models
├── clean_data.py           Filters the H&M articles
├── get_kaggle_images.py    Downloads the product images from Kaggle
├── requirements.txt        Python packages
├── snapfit_model.joblib    The trained model, catalog and features
├── products.csv            Catalog items that have an image
├── images/                 Catalog product photos
├── results/                Confusion matrices, model comparison, SHAP chart
├── templates/index.html    The web page (local / Flask version)
├── static/                 style.css and app.js
├── public/                 (planned) Static copy of the page for Netlify
└── netlify.toml            (planned) Netlify settings and /api proxy
```

## More detail

See [README_APP.md](README_APP.md) for the web app in depth: settings, how a search works
step by step, the API (`/api/health`, `/api/search`), the gender selector, test results
and known limits.

## Tips for good results

Photograph the whole garment laid flat or on a hanger, against a plain light background,
and fill the guide box. Close-ups of a garment being worn match less well, because the
shape features need the garment's outline.

## Credits

- Data and images: [H&M Personalized Fashion Recommendations](https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations) on Kaggle.
- Built with Flask, scikit-learn, scikit-image, NumPy, pandas, Pillow and SHAP.
- Hosted on Netlify (front end) and Render (API).

---

Made by Joshua Vanbawihumhim
