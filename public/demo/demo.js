/* =========================================================
   SnapTop – scripted AI demo
   A fake cursor walks through the real interface. The search
   results come from data.js (saved outputs of the real model),
   so no server is needed.
   ========================================================= */

const $ = (id) => document.getElementById(id);
const D = window.DEMO;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const cursor = $("cursor");
const captionText = $("caption-text");
const GENDER_LABEL = { male: "Men's collection", female: "Women's collection" };

let voiceOn = true;
let runId = 0;              // bumps on replay so an old run stops
const TOTAL_STEPS = 9;

// ---------- Footer + counts, like the real /api/health call ----------
$("model-info").textContent = `${D.health.model.replace("_", " ")} · ${D.health.items} catalog items`;
$("count-female").textContent = D.health.items_per_gender.female + " items";
$("count-male").textContent = D.health.items_per_gender.male + " items";

// =========================================================
// Small building blocks
// =========================================================
function check(run) { if (run !== runId) throw new Error("stopped"); }

/** Type a caption letter by letter (and speak it if the voice is on). */
async function say(run, step, text, holdMs = 1200) {
  check(run);
  $("step-count").textContent = `${step}/${TOTAL_STEPS}`;
  $("progress").style.width = (step / TOTAL_STEPS) * 100 + "%";

  let spoken = Promise.resolve();
  if (voiceOn && "speechSynthesis" in window) {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/SnapTop/g, "Snap Top"));
    u.rate = 1.02;
    const voices = speechSynthesis.getVoices();
    u.voice = voices.find((v) => /Samantha|Daniel|Google UK English|Google US English/.test(v.name) && v.lang.startsWith("en"))
      || voices.find((v) => v.lang.startsWith("en")) || null;
    spoken = new Promise((resolve) => { u.onend = resolve; u.onerror = resolve; setTimeout(resolve, text.length * 90 + 2000); });
    speechSynthesis.speak(u);
  }

  captionText.classList.add("typing");
  captionText.textContent = "";
  for (const ch of text) {
    check(run);
    captionText.textContent += ch;
    await sleep(ch === "," || ch === "." ? 120 : 24);
  }
  captionText.classList.remove("typing");
  await Promise.all([spoken, sleep(holdMs)]);
  check(run);
}

/** Smoothly scroll so an element sits near the top/centre of the screen. */
async function scrollToEl(el, where = "center", wait = 900) {
  el.scrollIntoView({ behavior: "smooth", block: where });
  await sleep(wait);
}

/** Scroll so an element's bottom edge sits just above the caption bar. */
async function scrollAboveCaption(el, wait = 900) {
  const captionTop = $("caption").getBoundingClientRect().top;
  const bottom = el.getBoundingClientRect().bottom;
  window.scrollTo({ top: window.scrollY + bottom - captionTop + 24, behavior: "smooth" });
  await sleep(wait);
}

/** Move the AI cursor to the middle of an element. */
async function moveTo(el, dx = 0, dy = 0) {
  const r = el.getBoundingClientRect();
  cursor.style.opacity = 1;
  cursor.style.left = r.left + r.width / 2 + dx + "px";
  cursor.style.top = r.top + r.height / 2 + dy + "px";
  el.classList.add("is-hover");
  await sleep(950);
}

/** Press-down animation + orange ripple at the cursor. */
async function click(el) {
  cursor.classList.add("down");
  el.classList.add("is-press");
  const ripple = document.createElement("span");
  ripple.className = "ripple";
  ripple.style.left = cursor.style.left;
  ripple.style.top = cursor.style.top;
  document.body.appendChild(ripple);
  setTimeout(() => ripple.remove(), 700);
  await sleep(160);
  cursor.classList.remove("down");
  el.classList.remove("is-press", "is-hover");
  await sleep(250);
}

function selectGender(g) { $("gender-" + g).checked = true; }

// =========================================================
// Results (same rendering as the real app.js)
// =========================================================
function matchPercent(s) { return Math.round(Math.max(0, Math.min(1, s)) * 100); }

function showResults(photo, data) {
  $("your-photo").src = photo;
  $("predicted-type").textContent = data.predicted_type;
  $("gender-chip").textContent = data.gender ? GENDER_LABEL[data.gender] : "";

  const bars = $("bars");
  bars.innerHTML = "";
  data.top_types.forEach((t) => {
    const pct = Math.round(t.confidence * 100);
    const li = document.createElement("li");
    li.innerHTML = `<div class="bar-label"><span></span><span>${pct}%</span></div>
      <div class="bar-track"><div class="bar-fill"></div></div>`;
    li.querySelector(".bar-label span").textContent = t.type;
    bars.appendChild(li);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      li.querySelector(".bar-fill").style.width = pct + "%";
    }));
  });

  const grid = $("grid");
  grid.innerHTML = "";
  data.results.forEach((item, i) => {
    const card = document.createElement("div");
    card.className = "card";
    card.style.animationDelay = i * 90 + "ms";
    card.innerHTML = `<span class="badge"></span><span class="rank"></span>
      <div class="card-img"><img alt=""></div>
      <div class="card-body"><h3></h3>
        <div class="card-meta"><span class="type"></span><span class="dot"></span><span class="colour"></span></div>
      </div>`;
    card.querySelector(".badge").textContent = matchPercent(item.similarity) + "% match";
    card.querySelector(".rank").textContent = String(i + 1).padStart(2, "0");
    card.querySelector("img").src = item.image;
    card.querySelector("h3").textContent = item.name;
    card.querySelector(".type").textContent = item.type;
    card.querySelector(".colour").textContent = item.colour;
    card._item = item;
    grid.appendChild(card);
  });
  $("results").hidden = false;
}

async function fakeSearch(run, photo, data, ms = 2200) {
  $("results").hidden = true;
  $("loading").hidden = false;
  await scrollToEl($("loading"), "center", 300);
  await sleep(ms);
  check(run);
  $("loading").hidden = true;
  showResults(photo, data);
}

function openModal(item) {
  $("modal-img").src = item.image;
  $("modal-match").textContent = matchPercent(item.similarity) + "% match";
  $("modal-name").textContent = item.name;
  $("modal-type").textContent = item.type;
  $("modal-colour").textContent = item.colour;
  $("modal-pattern").textContent = item.pattern;
  $("modal-section").textContent = item.section;
  $("modal-desc").textContent = item.description;
  $("modal").hidden = false;
}

// =========================================================
// Reset the page to its starting look
// =========================================================
function resetPage() {
  window.scrollTo(0, 0);
  selectGender("male");
  $("results").hidden = true;
  $("loading").hidden = true;
  $("modal").hidden = true;
  $("stage").classList.remove("live", "dragging", "flash");
  $("btn-snap").hidden = true;
  $("btn-camera").querySelector("span").textContent = "Start camera";
  $("drag-photo").hidden = true;
  cursor.style.opacity = 0;
  cursor.style.left = "70%";
  cursor.style.top = "70%";
  captionText.textContent = "";
  $("progress").style.width = "0";
  document.querySelectorAll(".is-hover, .is-press").forEach((el) => el.classList.remove("is-hover", "is-press"));
}

// =========================================================
// THE SCRIPT
// =========================================================
async function runDemo() {
  const run = ++runId;
  resetPage();
  document.body.classList.add("playing");
  $("start-screen").hidden = true;
  $("end-screen").hidden = true;

  try {
    // 1. Intro
    await sleep(600);
    await say(run, 1, "Meet SnapTop. Snap a top, and AI finds its closest twins in a catalog of 357 H&M products.", 900);

    // 2. Choose a collection
    await scrollToEl($("capture-panel"), "start", 1000);
    await say(run, 2, "Step one: choose a collection. Let's search the men's collection.", 200);
    await moveTo($("label-male"));
    await click($("label-male"));
    selectGender("male");
    await sleep(500);

    // 3. Drag in a photo
    await say(run, 3, "Step two: drop in a photo of a garment. Here's a light blue shirt.", 200);
    const photo = $("drag-photo");
    photo.src = "img/query_shirt.jpg";
    photo.style.transition = "none";
    photo.style.left = window.innerWidth - 170 + "px";
    photo.style.top = window.innerHeight - 330 + "px";
    photo.style.opacity = 1;
    photo.hidden = false;
    cursor.style.left = window.innerWidth - 110 + "px";
    cursor.style.top = window.innerHeight - 230 + "px";
    await sleep(700);
    const stageBox = $("stage").getBoundingClientRect();
    photo.style.transition = "";
    photo.style.left = stageBox.left + stageBox.width / 2 - 60 + "px";
    photo.style.top = stageBox.top + stageBox.height / 2 - 90 + "px";
    cursor.style.left = stageBox.left + stageBox.width / 2 + "px";
    cursor.style.top = stageBox.top + stageBox.height / 2 + "px";
    await sleep(800);
    $("stage").classList.add("dragging");
    await sleep(700);
    photo.style.opacity = 0;
    photo.style.transform = "rotate(0) scale(.6)";
    $("stage").classList.remove("dragging");
    await sleep(300);
    photo.hidden = true;
    photo.style.transform = "";
    cursor.style.opacity = 0;

    // 4. Search + results
    const searching = fakeSearch(run, "img/query_shirt.jpg", D.shirt_male);
    await say(run, 4, "The AI turns the photo into numbers: colour histograms for colour, and HOG features for shape, like collars and sleeves.", 0);
    await searching;
    await scrollToEl($("summary"), "center", 1000);
    const t1 = D.shirt_male.top_types[0];
    await say(run, 5, `A Random Forest classifier predicts the garment type: ${t1.type}, with ${Math.round(t1.confidence * 100)}% confidence.`, 1200);

    // 5. Matches + modal
    await scrollToEl($("grid"), "start", 1100);
    await say(run, 6, `Cosine similarity ranks the closest matches. The best one is a ${matchPercent(D.shirt_male.results[0].similarity)}% match. Only items above 60% are shown.`, 400);
    const firstCard = $("grid").firstElementChild;
    await moveTo(firstCard, 0, -40);
    await click(firstCard);
    openModal(firstCard._item);
    await sleep(2600);
    check(run);
    await moveTo($("modal-close"));
    await click($("modal-close"));
    $("modal").hidden = true;

    // 6. Switch collection -> same photo searched again
    await scrollToEl($("gender"), "center", 1100);
    await say(run, 7, "Switch to the women's collection, and the same photo is searched again instantly.", 200);
    await moveTo($("label-female"));
    await click($("label-female"));
    selectGender("female");
    await fakeSearch(run, "img/query_shirt.jpg", D.shirt_female, 1500);
    await scrollToEl($("grid"), "start", 1300);
    await sleep(1200);

    // 7. Live camera
    await scrollAboveCaption(document.querySelector(".actions"), 1100);
    await say(run, 8, "Or use the live camera. Fit the garment inside the frame, and take a photo.", 200);
    await moveTo($("btn-camera"));
    await click($("btn-camera"));
    $("feed-img").src = "img/query_sweater.jpg";
    $("stage").classList.add("live");
    $("btn-snap").hidden = false;
    $("btn-camera").querySelector("span").textContent = "Stop camera";
    await sleep(1800);
    await moveTo($("btn-snap"));
    await click($("btn-snap"));
    $("stage").classList.add("flash");
    await sleep(400);
    $("stage").classList.remove("flash", "live");
    $("btn-snap").hidden = true;
    $("btn-camera").querySelector("span").textContent = "Start camera";
    cursor.style.opacity = 0;
    await fakeSearch(run, "img/query_sweater.jpg", D.sweater_female, 1600);
    await scrollToEl($("summary"), "center", 1000);
    await sleep(1400);
    await scrollToEl($("grid"), "start", 1200);
    const t2 = D.sweater_female.top_types[0];
    await say(run, 9, `${t2.type} detected, with ${Math.round(t2.confidence * 100)}% confidence, and eight similar sweaters found. That's SnapTop. Try it at top-snap.netlify.app.`, 1500);

    // 8. End card
    document.body.classList.remove("playing");
    $("end-screen").hidden = false;
  } catch (err) {
    if (err.message !== "stopped") throw err;
  }
}

// ---------- Start / replay ----------
if ("speechSynthesis" in window) speechSynthesis.getVoices();   // warm up the voice list

$("play").addEventListener("click", () => {
  voiceOn = $("voice").checked;
  runDemo();
});

$("replay").addEventListener("click", () => {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  runDemo();
});

// index.html?autoplay starts straight away without the voice (handy for screen recording)
if (new URLSearchParams(location.search).has("autoplay")) {
  voiceOn = false;
  runDemo();
}

// Press Escape to stop the demo
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  runId++;
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  document.body.classList.remove("playing");
  resetPage();
  $("start-screen").hidden = false;
});
