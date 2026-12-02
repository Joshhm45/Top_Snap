# SnapTop

**Author: Joshua Vanbawihumhim**

SnapTop finds clothes that look like yours. You take a photo of a top (or upload one),
pick a collection (**Female** or **Male**), and SnapTop:

1. predicts what type of garment it is (Blouse, Shirt, Sweater, T-shirt or Top), and
2. shows up to 8 of the most similar items from an H&M catalog of 357 products.

It uses classic machine learning, not deep learning: colour histograms and HOG shape
features, a Random Forest classifier, and cosine similarity to rank the matches.

## Try it

| | Link | What it is |
|---|---|---|
| 🌐 **Live app** | **[top-snap.netlify.app](https://top-snap.netlify.app)** | The real app. Upload a photo or use your camera |
| ✦ **AI demo** | **[top-snap.netlify.app/demo](https://top-snap.netlify.app/demo)** | A 1-minute animated walkthrough. Press ▶ Play |
| 🩺 API health | [top-snap.onrender.com/api/health](https://top-snap.onrender.com/api/health) | Checks that the model server is awake |

> The API runs on Render's free tier, which sleeps when nobody uses it. If the first
> search fails or is slow, open the health link, wait until it says `"status": "ok"`,
> and try again. The AI demo doesn't need the server, so it always plays instantly.

![Model comparison](results/model_comparison.png)

## AI demo

[`public/demo/`](public/demo/) is an animated, self-playing tour of the app. It uses the
real interface and styles. A "SnapTop AI" cursor clicks through it while captions type
out what is happening, with an optional spoken voiceover:

1. Pick the **Male** collection
2. Drag in a photo of a light blue shirt
3. The model predicts **Shirt (91%)** and shows the closest matches (best: 95%)
4. Open a match to see its details
5. Switch to **Female**, and the same photo is searched again
6. Use the **live camera** to snap a sweater, which gives 8 similar sweaters

It isn't a screen recording, and it doesn't call the API. The predictions and match
percentages are real outputs of the trained model (`/api/search`), saved in
`public/demo/data.js` together with the catalog photos they show (`public/demo/img/`).

| How to open it | |
|---|---|
| Online | [top-snap.netlify.app/demo](https://top-snap.netlify.app/demo) |
| On your computer | Open `public/demo/index.html` in a browser |
| Start straight away, without voice | Add `?autoplay`, e.g. `top-snap.netlify.app/demo/?autoplay` |

Press **Esc** to stop it. **To save it as a video** on a Mac, press
<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>5</kbd>, start a screen recording, then press ▶ Play.

## Run it locally

```bash
git clone https://github.com/Joshhm45/Top_Snap.git
cd Top_Snap
python3 -m venv .venv                                  # only needed once
.venv/bin/python -m pip install -r requirements.txt   # only needed once
.venv/bin/flask --app app run --debug --port 5001
```

Then open **http://127.0.0.1:5001** in your browser.

> Port 5001 is used because macOS AirPlay already uses port 5000.

The trained model (`snapfit_model.joblib`) and the catalog images (`images/`) are already
in the project, so you don't need to retrain anything to run the app.
(The model file keeps the project's earlier name, SnapFit.)
`articles.csv` (the raw Kaggle data) is not in the repo. It's only needed to rerun
step 1 of the pipeline below.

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

## Result
| Model | Accuracy | Macro-F1 |
|-------|----------|----------|
| Random Forest (selected) | 0.694 | 0.680 |

Tested on a held-out 20% test set.To reproduce, run this from the project folder (after the setup in "Run it locally"):

```bash
.venv/bin/python evaluate.py
```


## Deployment

SnapTop is live in two parts, because Netlify can't run Python:

```
Browser ──► Netlify  top-snap.netlify.app      (public/: index.html, style.css, app.js, demo/)
               │
               │  /api/*  and  /images/*  are forwarded
               ▼
            Render   top-snap.onrender.com     (app.py: Flask + model + catalog images)
```

The browser only talks to Netlify. Netlify forwards the API and image requests to the
Flask server on Render, so `app.js` can keep calling `/api/search` and no CORS setup is
needed. Netlify also gives the site `https://`, which browsers require before they allow
the camera on a phone.

**Every `git push` to `main` redeploys both automatically.**

### Render (Flask API)

A **Web Service** connected to this GitHub repo:

| Setting | Value |
|---------|-------|
| Runtime | Python (version from `.python-version`) |
| Build command | `pip install -r requirements.txt` |
| Start command | `gunicorn app:app` |
| Instance type | Free |

Check it at [top-snap.onrender.com/api/health](https://top-snap.onrender.com/api/health).
The free tier sleeps when nobody uses it, so the first search after a quiet period can
take 30–60 seconds and might time out once.

### Netlify (front end)

A site imported from this GitHub repo, with an empty build command. Netlify reads
`netlify.toml`, publishes the `public/` folder, and forwards requests to Render:

```toml
[build]
  publish = "public"

[[redirects]]
  from = "/api/*"
  to = "https://top-snap.onrender.com/api/:splat"
  status = 200
  force = true

[[redirects]]
  from = "/images/*"
  to = "https://top-snap.onrender.com/images/:splat"
  status = 200
  force = true
```

`status = 200` makes these rewrites (proxying) instead of redirects, so the browser
still sees the Netlify address.

### Keeping the copies in sync

The page exists more than once:

| Copy | Used by |
|------|---------|
| `templates/index.html` + `static/` | Flask, when running locally |
| `public/index.html`, `public/style.css`, `public/app.js` | Netlify |
| `public/demo/` (its own `style.css` + demo files) | The AI demo |

`public/index.html` is `templates/index.html` with the two Flask tags changed to plain
paths (`/style.css` and `/app.js`). After changing the page, copy the change to the other
copies before you push.

## Project structure

```
Top_Snap/
├── app.py                  Flask web app + API
├── model.py                Feature extraction and model definitions
├── train.py                Trains and compares the models
├── clean_data.py           Filters the H&M articles
├── get_kaggle_images.py    Downloads the product images from Kaggle
├── requirements.txt        Python packages
├── .python-version         Python version (used by Render)
├── snapfit_model.joblib    The trained model, catalog and features
├── features.npy            Feature matrix saved by train.py
├── products.csv            Catalog items that have an image
├── articles_clean.csv      The filtered H&M articles
├── images/                 Catalog product photos
├── results/                Confusion matrices, model comparison, SHAP chart
├── templates/index.html    The web page (local / Flask version)
├── static/                 style.css and app.js (local / Flask version)
├── public/                 The web page for Netlify
│   └── demo/               The animated AI demo
└── netlify.toml            Netlify settings and the /api proxy to Render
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
