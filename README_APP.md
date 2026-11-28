# SnapFit – web app & API

SnapFit is a Flask web app built on the trained model in `snapfit_model.joblib`.
You pick a collection (**Female** or **Male**), then take a photo of a garment
(or upload one). The app predicts its product type and shows up to 8 of the most
similar items from that collection. Only items that are more than a 60% match are shown.

**Live:** [top-snap.netlify.app](https://top-snap.netlify.app) ·
**AI demo:** [top-snap.netlify.app/demo](https://top-snap.netlify.app/demo) ·
**API:** [top-snap.onrender.com/api/health](https://top-snap.onrender.com/api/health)
(see [Deployment](README.md#deployment) in the main README)

## Run it

```bash
cd Top_Snap
.venv/bin/python -m pip install -r requirements.txt   # only needed once
.venv/bin/flask --app app run --debug --port 5001
```

Open **http://127.0.0.1:5001** in your browser.

> Port 5001 is used because macOS AirPlay already uses port 5000.
> `pyarrow` is needed because the saved catalog DataFrame stores its text columns as pyarrow strings.

**Camera on a phone:** browsers only allow the camera on `https://` or `localhost`.
If you open the app from a phone over your Wi-Fi (`flask ... --host 0.0.0.0`),
the camera button shows a friendly error, but **Upload photo** still works.

## Files

| File | What it does |
|------|--------------|
| `app.py` | Flask server: loads the model once, serves the page and the API |
| `templates/index.html` | The page layout (top bar, hero, gender selector, camera, results) |
| `static/style.css` | "Utility workshop" styling: concrete/ink palette with a signal-orange accent, hard shadows, grid background, light/dark mode, phone layout |
| `static/app.js` | Gender choice, camera, guide-box crop, upload/drag-and-drop, showing results |
| `public/` | The same page for Netlify (`index.html` uses plain `/style.css` and `/app.js` paths instead of Flask tags) |
| `netlify.toml` | Tells Netlify to publish `public/` and forward `/api/*` and `/images/*` to the Flask server on Render |
| `public/demo/index.html` | The AI demo: a copy of the page with a cursor, captions and start/end screens |
| `public/demo/demo.js` | The demo script: moves the cursor, types captions, speaks them (browser speech), shows results |
| `public/demo/demo.css` | Demo-only styles: cursor, click ripple, caption bar, fake camera feed |
| `public/demo/data.js` | Real `/api/search` responses saved for the demo (no server needed) |
| `public/demo/img/` | The catalog photos the demo shows (25 images) |

## Settings

All settings are constants at the top of `app.py`:

| Setting | Value | What it does |
|---------|-------|--------------|
| `COLOUR_WEIGHT` | `0.5` | How much colour counts in the similarity (0–1). The rest is shape |
| `TOP_K` | `8` | The most similar items to return |
| `MIN_MATCH` | `0.60` | Only items with a similarity **above** this are returned (0.60 = 60% match) |
| `TOP_TYPES` | `3` | How many predicted product types are returned (shown as bars on the page) |
| `CLOSEUP_TEXTURE` | `0.7` | Catalog photos whose top/bottom edge is not a smooth background are fabric close-ups and are never returned (15 of 357) |
| `MODEL_PATH` | `snapfit_model.joblib` | The trained model bundle (classifier, catalog DataFrame, feature matrix) |
| `IMAGE_DIR` | `images/` next to `app.py` | Where catalog images are served from |

Uploads larger than 10 MB are rejected (`MAX_CONTENT_LENGTH`).
The model and the catalog are loaded once, when the server starts.

## Design

A neutral, unisex "utility workshop" look, like a technical drawing or a streetwear label.

- **Fonts:** Space Grotesk (headings and text) and JetBrains Mono (labels, numbers, badges), from Google Fonts.
- **Colours:** concrete grey and ink black, with one signal-orange accent (`--accent`).
  Dark mode uses charcoal with the same orange and follows the system setting.
  All colours are CSS variables at the top of `style.css`.
- **Shapes:** square corners, 1.5px ink borders and hard offset shadows. Buttons press
  down into their shadow when clicked, and cards get an orange shadow on hover.
- **Effects:** a faint grid in the background, a black ticker strip of product types,
  an orange underline under "FIT", and three bouncing blocks while searching.
  Each card shows its "% match" badge and its rank (01–08).
- `prefers-reduced-motion` turns the animations off.

## Gender selector

Step 01 on the page is a Female / Male switch. A black block with an orange underline slides behind the chosen option.
Each button also shows how many items that collection has.

- The choice is saved in the browser (`localStorage`), so it is still selected next time.
  If the browser blocks storage, the page works the same and just doesn't remember.
- If results are already on screen and you switch gender, the same photo is searched
  again in the other collection.
- The results show a chip with the collection that was searched ("Men's collection" or "Women's collection").

The catalog has no gender column, so `app.py` works it out from `index_group_name`:

| `index_group_name` | Gender | Items |
|--------------------|--------|-------|
| Menswear | male | 82 |
| Ladieswear | female | 193 |
| Divided (H&M's young women's line) | female | 67 |
| Sport | unisex (shown for both) | 15 |

So **male** searches 97 items (82 + 15) and **female** searches 275 (193 + 67 + 15).
The mapping is the `GENDER_OF_SECTION` dictionary at the top of `app.py`.

## How a search works

0. **White balance.** The photo's colours are scaled so its brightest 3% becomes white.
   Indoor camera photos are often grey or yellowish (a white vest can come out light grey),
   while catalog photos are bright on a white background. Catalog-style images barely change.
1. **Features.** `extract_features()` from `model.py` turns the photo into numbers.
   The first `N_COLOUR` (21) numbers describe colour. The rest are HOG shape features.
2. **Classification.** The trained classifier's `predict_proba` gives a probability
   for each product type. Types that the chosen gender has no items of are removed
   (for example, there are no men's blouses), and the remaining probabilities are
   rescaled to add up to 1. The top 3 are returned.
3. **Similarity.** The photo is compared with every catalog item:

   ```
   similarity = COLOUR_WEIGHT × cosine(colour features)
              + (1 − COLOUR_WEIGHT) × cosine(shape features)
   ```

   `COLOUR_WEIGHT = 0.5` sits at the top of `app.py`. Colour and shape are compared
   separately so that shape doesn't dominate just because it has many more numbers
   (1,260 HOG features against 21 colour features).
4. **Filtering.** Only items for the chosen gender (plus unisex items) are kept, and only
   items of the predicted type (the one with the highest percentage). For example, if the
   model says T-shirt 34%, Top 31%, Sweater 21%, only T-shirts are shown.
   (Before, if the predicted type had fewer than 8 items, the app searched *every* type,
   so a photo of a top could return sweaters.)
   Fabric close-up photos are skipped too. `is_closeup()` checks the top and bottom edge of each
   catalog photo at startup. A product shot has a smooth background there, while a close-up has
   fabric touching the edge. This also catches close-ups of white fabric.
5. **Minimum match.** Items with a similarity of `MIN_MATCH` (0.60) or lower are dropped.
6. **Ranking.** Items are sorted from most to least similar, and up to `TOP_K` (8) are returned.
   If nothing is left, the page shows "No matches — nothing in the catalog is more than
   a 60% match for this photo."

**Camera crop.** The live preview has a dashed 2:3 guide box. **Take photo** works out
which camera pixels sit behind the box, accounting for the video's `object-fit: cover`
scaling and the mirrored preview. It sends only that area, so the photo has the same
2:3 shape as the catalog images.

## API

### `GET /api/health`

```json
{
  "status": "ok",
  "model": "random_forest",
  "items": 357,
  "items_per_gender": { "female": 275, "male": 97 }
}
```

`items_per_gender` counts the unisex Sport items in both genders.

### `POST /api/search`

Send a multipart form with these fields:

| Field | Required | Value |
|-------|----------|-------|
| `photo` | yes | the image file |
| `gender` | no | `male` or `female`. If you leave it out or send it empty, the whole catalog is searched |

```bash
curl -F photo=@images/0834021004.jpg -F gender=female http://127.0.0.1:5001/api/search
```

Response (shortened):

```json
{
  "gender": "female",
  "predicted_type": "T-shirt",
  "top_types": [
    { "type": "T-shirt", "confidence": 0.7933 },
    { "type": "Top",     "confidence": 0.1167 },
    { "type": "Shirt",   "confidence": 0.0567 }
  ],
  "results": [
    {
      "article_id": "0834021004",
      "name": "Holly front print Tee",
      "type": "T-shirt",
      "colour": "Dark Green",
      "pattern": "Front print",
      "section": "Ladieswear",
      "description": "T-shirt in soft cotton jersey with a text print...",
      "image": "/images/0834021004.jpg",
      "similarity": 0.9991
    },
    { "...": "...", "type": "T-shirt", "similarity": 0.6291 },
    { "...": "...", "type": "T-shirt", "similarity": 0.6239 }
  ]
}
```

`results` has **0 to 8 items**. Only items with a similarity above `MIN_MATCH` (0.60)
are included, so this example returns 3, not 8. Only T-shirts are returned, because T-shirt
is the predicted type. They are sorted from most to least similar. The catalog image itself
scores 0.9991 instead of 1.0 because of the
white balance step.
An empty list means nothing matched well enough.
`similarity` runs from 0 to 1, and the page shows it as the "% match" badge.
`gender` is `null` when no gender was sent. `section` is the item's `index_group_name`.

**Errors** come back as JSON with an HTTP status code:

| Status | When | Example |
|--------|------|---------|
| 400 | no `photo` field | `{"error": "No photo received. Send an image in the form field 'photo'."}` |
| 400 | `gender` is something other than `male` / `female` | `{"error": "Gender must be 'male' or 'female'."}` |
| 400 | the file is not an image | `{"error": "That file is not a valid image. Please use a JPG or PNG photo."}` |
| 413 | the file is larger than 10 MB | `{"error": "The photo is too large (max 10 MB)."}` |
| 404 | the URL does not exist (or an image is missing) | `{"error": "Not found."}` |
| 405 | wrong HTTP method, e.g. `GET /api/search` | `{"error": "Method not allowed for this URL."}` |
| 500 | an unexpected server error | `{"error": "Something went wrong on the server. Please try again."}` |

### `GET /images/<filename>`

Serves a catalog image from the `images/` folder, for example `/images/0834021004.jpg`.

## Test results

- `/api/health` returns `"items": 357` and `"items_per_gender": {"female": 275, "male": 97}`.
- Searching `images/0834021004.jpg` with `gender=female` returns 3 T-shirts
  (similarity 0.9991, 0.6291, 0.6239).
- A camera photo of a worn white vest top (men's) used to return sweaters, plaid shirts and
  two fabric close-ups. A second photo of the same vest returned grey sweaters and a white
  fabric close-up. Now each returns only its predicted type: the second photo (T-shirt 34%)
  returns 4 T-shirts led by a white one, and the first (Shirt 28%) returns 8 shirts, led by white ones.
- `GET /api/search` returns 405 and an unknown URL returns 404, both as JSON.
- A women's T-shirt searched with `gender=male` returns only Menswear and Sport items, and
  with `gender=female` only Ladieswear, Divided and Sport items. `gender=other` returns 400.
- When each of the 357 catalog images is searched for, with its own gender,
  **318 (89%) come back as their own #1 match**. Of the 39 misses, 15 are the close-ups,
  which are never returned on purpose. The other 24 are items the model gives the wrong
  type, so they are filtered out of their own results. Not counting the close-ups, that's
  318 of 342 (93%). Before the camera-photo fixes this was 335 of 357 (94%).
  (This check runs the model on images it was partly trained on, so real camera photos will do worse.)

## Known limits for camera photos

- The classifier only knows 5 types: Blouse, Shirt, Sweater, T-shirt and Top. `train.py`
  drops types with fewer than 50 images (`MIN_PER_CLASS`), so Vest top, Hoodie, Jacket,
  Polo shirt and others can never be predicted, even though they are in the catalog.
- The shape (HOG) features describe the outline of a garment. Catalog photos show the whole
  garment on a white background. A close-up of a garment being worn has no outline, so shape
  matching is weak. For the best results, photograph the whole garment laid flat or on a
  hanger, against a plain light background, filling the guide box.
