const clip = document.querySelector("#clip");
const state = document.querySelector("#state");
const liveLink = document.querySelector("#link");
const snapshotLink = document.querySelector("#snapshot");

const HASH_PATTERN = /^[a-f0-9]{64}$/i;
const SAVE_DELAY = 350;

let saveTimer;
let saveInProgress = false;
let saveQueued = false;
let readonly = false;
let currentHash = "";
let loaded = false;

function randomName() {
  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyz";
  const values = crypto.getRandomValues(new Uint32Array(4));
  return Array.from(
    values,
    (value) => alphabet[value % alphabet.length],
  ).join("");
}

function routeKey() {
  if (location.pathname === "/") {
    const name = randomName();
    history.replaceState(null, "", `/${name}`);
    return name;
  }

  return decodeURIComponent(location.pathname.slice(1));
}

function setState(label) {
  state.textContent = label;
}

function updateLinks(key) {
  if (!readonly) {
    liveLink.href = `/${encodeURIComponent(key)}`;
    liveLink.textContent = `/${key}`;
  } else {
    liveLink.hidden = true;
  }

  if (currentHash) {
    snapshotLink.hidden = false;
    snapshotLink.href = `/${currentHash}`;
    snapshotLink.textContent = `#${currentHash.slice(0, 7)}`;
  }
}

async function readClipboard(key) {
  const response = await fetch(`/api/clips/${encodeURIComponent(key)}`, {
    headers: { Accept: "application/json" },
  });
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error ?? "Unable to load clipboard");
  }

  return data;
}

async function saveClipboard() {
  if (!loaded || readonly) return;

  if (saveInProgress) {
    saveQueued = true;
    return;
  }

  saveInProgress = true;
  saveQueued = false;
  setState("🟠Saving...");

  const key = decodeURIComponent(location.pathname.slice(1));
  const content = clip.value;

  try {
    const response = await fetch(`/api/clips/${encodeURIComponent(key)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
      keepalive: true,
    });
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error ?? "Unable to save clipboard");
    }

    currentHash = data.hash;
    updateLinks(key);
    setState("🟢Saved");
  } catch (error) {
    setState(`🔴${error.message}`);
  } finally {
    saveInProgress = false;

    if (saveQueued) {
      saveClipboard();
    }
  }
}

function scheduleSave() {
  if (!loaded || readonly) return;

  setState("🟠Unsaved");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveClipboard, SAVE_DELAY);
}

async function load() {
  const key = routeKey();
  const isHash = HASH_PATTERN.test(key);

  try {
    const data = await readClipboard(key);
    readonly = data.readonly;
    currentHash = data.updatedAt ? data.hash : "";
    clip.value = data.content;
    clip.readOnly = readonly;
    document.body.classList.toggle("readonly", readonly);

    updateLinks(key);
    setState(readonly ? "🔒Read-only" : "🟢Saved");
    loaded = true;
    clip.focus();

    if (readonly) {
      clip.setSelectionRange(0, 0);
    }
  } catch (error) {
    loaded = true;
    clip.readOnly = true;
    clip.placeholder = "Clipboard not found.";
    setState(`🔴${error.message}`);
    liveLink.hidden = true;
    snapshotLink.hidden = true;
  }

  document.title = isHash ? "Read-only clipboard" : `Online Clipboard · ${key}`;
}

clip.addEventListener("input", scheduleSave);
clip.addEventListener("blur", () => {
  if (!readonly) {
    clearTimeout(saveTimer);
    saveClipboard();
  }
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && !readonly) {
    clearTimeout(saveTimer);
    saveClipboard();
  }
});

load();
