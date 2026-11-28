/* =========================================================
   SnapTop – front end logic
   0. Gender: male / female collection (remembered in the browser)
   1. Camera: start it, show a live preview, crop the guide box
   2. Upload: file picker + drag-and-drop
   3. Send the photo + gender to /api/search and show the results
   ========================================================= */

// ---------- Grab the page elements we need ----------
const $ = (id) => document.getElementById(id);

const stage = $("stage");
const video = $("video");
const guide = $("guide");
const canvas = $("canvas");
const btnCamera = $("btn-camera");
const btnSnap = $("btn-snap");
const fileInput = $("file-input");
const alertBox = $("alert");
const loading = $("loading");
const results = $("results");
const modal = $("modal");

let stream = null;       // the active camera stream (null when the camera is off)
let lastPhoto = null;    // the last searched photo, so changing gender can re-run the search


// =========================================================
// 0. GENDER
// =========================================================
const GENDER_LABEL = { male: "Men's collection", female: "Women's collection" };

function selectedGender() {
  const checked = document.querySelector('input[name="gender"]:checked');
  return checked ? checked.value : "";
}

// Restore the last choice (wrapped in try: storage can be blocked, e.g. private mode)
try {
  const saved = localStorage.getItem("snapfit-gender");
  if (saved && GENDER_LABEL[saved]) $("gender-" + saved).checked = true;
} catch (_) { /* ignore */ }

document.querySelectorAll('input[name="gender"]').forEach((input) =>
  input.addEventListener("change", () => {
    try { localStorage.setItem("snapfit-gender", input.value); } catch (_) { /* ignore */ }
    // If results are already on screen, search the same photo again in the new collection
    if (lastPhoto && !results.hidden) search(lastPhoto);
  })
);


// =========================================================
// 1. CAMERA
// =========================================================
async function startCamera() {
  hideError();

  // Browsers only allow the camera on https:// or on localhost
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showError("Your browser doesn't allow camera access here (it needs https or localhost). You can still upload a photo.");
    return;
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false,
    });
  } catch (err) {
    if (err.name === "NotAllowedError") {
      showError("Camera access was denied. Allow the camera in your browser settings, or upload a photo instead.");
    } else if (err.name === "NotFoundError" || err.name === "OverconstrainedError") {
      showError("No camera was found on this device. You can upload a photo instead.");
    } else if (err.name === "NotReadableError") {
      showError("The camera is being used by another app. Close it and try again.");
    } else {
      showError("Could not start the camera (" + err.message + ").");
    }
    return;
  }

  video.srcObject = stream;
  stage.classList.add("live");
  btnSnap.hidden = false;
  btnCamera.querySelector("span").textContent = "Stop camera";
}

function stopCamera() {
  if (stream) stream.getTracks().forEach((track) => track.stop());
  stream = null;
  video.srcObject = null;
  stage.classList.remove("live");
  btnSnap.hidden = true;
  btnCamera.querySelector("span").textContent = "Start camera";
}

btnCamera.addEventListener("click", () => (stream ? stopCamera() : startCamera()));

/**
 * Take a photo of ONLY the area inside the dashed guide box.
 *
 * The video uses `object-fit: cover`, so the browser scales the camera frame
 * up and cuts off the edges to fill the stage. We undo that scaling to find
 * which pixels of the real camera frame sit behind the guide box.
 */
function captureGuideArea() {
  const vw = video.videoWidth;            // real camera resolution
  const vh = video.videoHeight;
  const stageBox = stage.getBoundingClientRect();
  const guideBox = guide.getBoundingClientRect();

  // How much the frame was scaled, and how much was cut off on each side
  const scale = Math.max(stageBox.width / vw, stageBox.height / vh);
  const offsetX = (stageBox.width - vw * scale) / 2;
  const offsetY = (stageBox.height - vh * scale) / 2;

  // Guide box position inside the stage (screen pixels)
  const gx = guideBox.left - stageBox.left;
  const gy = guideBox.top - stageBox.top;

  // Convert to camera pixels
  const sw = guideBox.width / scale;
  const sh = guideBox.height / scale;
  let sx = (gx - offsetX) / scale;
  const sy = (gy - offsetY) / scale;

  // The preview is mirrored, so the box's left edge on screen is the right side of the real frame
  sx = vw - sx - sw;

  // Draw that region onto a canvas, keeping the 2:3 proportions
  canvas.width = Math.round(sw);
  canvas.height = Math.round(sh);
  canvas.getContext("2d").drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
}

btnSnap.addEventListener("click", async () => {
  if (!video.videoWidth) return;          // camera not ready yet
  stage.classList.add("flash");
  setTimeout(() => stage.classList.remove("flash"), 400);

  const blob = await captureGuideArea();
  stopCamera();
  search(blob);
});


// =========================================================
// 2. UPLOAD (file picker + drag-and-drop)
// =========================================================
fileInput.addEventListener("change", () => {
  if (fileInput.files.length) handleFile(fileInput.files[0]);
  fileInput.value = "";                   // allow choosing the same file again
});

["dragenter", "dragover"].forEach((type) =>
  stage.addEventListener(type, (e) => {
    e.preventDefault();
    stage.classList.add("dragging");
  })
);

["dragleave", "drop"].forEach((type) =>
  stage.addEventListener(type, () => stage.classList.remove("dragging"))
);

stage.addEventListener("drop", (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (file) handleFile(file);
});

function handleFile(file) {
  if (!file.type.startsWith("image/")) {
    showError("That file isn't an image. Please choose a JPG or PNG photo.");
    return;
  }
  stopCamera();
  search(file);
}


// =========================================================
// 3. SEARCH + SHOW RESULTS
// =========================================================
async function search(imageBlob) {
  hideError();
  results.hidden = true;
  loading.hidden = false;
  loading.scrollIntoView({ behavior: "smooth", block: "center" });

  lastPhoto = imageBlob;
  const form = new FormData();
  form.append("photo", imageBlob, "photo.jpg");
  form.append("gender", selectedGender());

  try {
    const response = await fetch("/api/search", { method: "POST", body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "The server had a problem (" + response.status + ").");
    showResults(imageBlob, data);
  } catch (err) {
    // fetch() itself fails with a TypeError when the server can't be reached
    const message = err instanceof TypeError
      ? "Can't reach the SnapTop server. Is it still running?"
      : err.message;
    showError(message);
  } finally {
    loading.hidden = true;
  }
}

function showResults(imageBlob, data) {
  // The user's own photo
  $("your-photo").src = URL.createObjectURL(imageBlob);
  $("predicted-type").textContent = data.predicted_type;
  $("gender-chip").textContent = data.gender ? GENDER_LABEL[data.gender] : "";

  // Confidence bars for the top 3 types
  const bars = $("bars");
  bars.innerHTML = "";
  data.top_types.forEach((t) => {
    const pct = Math.round(t.confidence * 100);
    const li = document.createElement("li");
    li.innerHTML = `
      <div class="bar-label"><span></span><span>${pct}%</span></div>
      <div class="bar-track"><div class="bar-fill"></div></div>`;
    li.querySelector(".bar-label span").textContent = t.type;
    bars.appendChild(li);
    // Wait one frame so the bar starts at 0 width, then CSS animates it to pct
    requestAnimationFrame(() => requestAnimationFrame(() => {
      li.querySelector(".bar-fill").style.width = pct + "%";
    }));
  });

  // Product cards
  const grid = $("grid");
  grid.innerHTML = "";
  if (data.results.length === 0) {
    const empty = document.createElement("p");
    empty.className = "no-matches";
    empty.textContent = "No matches — nothing in the catalog is more than a 60% match for this photo.";
    grid.appendChild(empty);
  } else {
    data.results.forEach((item, i) => grid.appendChild(makeCard(item, i)));
  }

  results.hidden = false;
  results.scrollIntoView({ behavior: "smooth", block: "start" });
}

function makeCard(item, index) {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "card";
  card.style.animationDelay = index * 60 + "ms";     // cards appear one after another
  card.innerHTML = `
    <span class="badge"></span>
    <span class="rank"></span>
    <div class="card-img"><img loading="lazy" alt=""></div>
    <div class="card-body">
      <h3></h3>
      <div class="card-meta"><span class="type"></span><span class="dot"></span><span class="colour"></span></div>
    </div>`;

  // Use textContent (not innerHTML) for data, so product text can never inject HTML
  card.querySelector(".badge").textContent = matchPercent(item.similarity) + "% match";
  card.querySelector(".rank").textContent = String(index + 1).padStart(2, "0");
  card.querySelector("img").src = item.image;
  card.querySelector("img").alt = item.name;
  card.querySelector("h3").textContent = item.name;
  card.querySelector(".type").textContent = item.type;
  card.querySelector(".colour").textContent = item.colour;

  card.addEventListener("click", () => openModal(item));
  return card;
}

function matchPercent(similarity) {
  return Math.round(Math.max(0, Math.min(1, similarity)) * 100);
}


// =========================================================
// MODAL (product details)
// =========================================================
function openModal(item) {
  $("modal-img").src = item.image;
  $("modal-img").alt = item.name;
  $("modal-match").textContent = matchPercent(item.similarity) + "% match";
  $("modal-name").textContent = item.name;
  $("modal-type").textContent = item.type;
  $("modal-colour").textContent = item.colour;
  $("modal-pattern").textContent = item.pattern;
  $("modal-section").textContent = item.section;
  $("modal-desc").textContent = item.description;
  modal.showModal();
}

$("modal-close").addEventListener("click", () => modal.close());

// Clicking the dark backdrop (outside the dialog box) also closes it
modal.addEventListener("click", (e) => {
  if (e.target === modal) modal.close();
});


// =========================================================
// ERRORS + FOOTER INFO
// =========================================================
function showError(message) {
  alertBox.textContent = message;
  alertBox.hidden = false;
}

function hideError() {
  alertBox.hidden = true;
}

// Show which model the server is using in the footer
fetch("/api/health")
  .then((r) => r.json())
  .then((h) => {
    $("model-info").textContent = `${h.model.replace("_", " ")} · ${h.items} catalog items`;
    // Show how many items each collection has next to the gender buttons
    if (h.items_per_gender) {
      $("count-female").textContent = h.items_per_gender.female + " items";
      $("count-male").textContent = h.items_per_gender.male + " items";
    }
  })
  .catch(() => {
    $("model-info").textContent = "server offline";
  });
