const defaultCases = [
  {
    id: "SS-2026-8491",
    type: "AI Shield • Morphed / AI Fake Media",
    applicant: "Verified Citizen (XXXX-XXXX-4921)",
    location: "Instagram & X",
    status: "Restricted & Closed",
    deadline: Date.now() - 1000,
    closed: true,
    createdTimestamp: Date.now() - 4 * 3600 * 1000,
    createdAt: new Date(Date.now() - 4 * 3600 * 1000).toLocaleString(),
    closedAt: new Date(Date.now() - 3.5 * 3600 * 1000).toLocaleString(),
    handledBy: "OFF-2026 (Cyber Nodal Unit)",
    fullDetails: "Morphed image flagged across social feeds and restricted within 24-hour window.",
    evidence: null,
    addressProof: null,
    addressProofName: null,
    summary: "Media hash flagged & restricted across simulated feeds. Closed within 24h window."
  },
  {
    id: "SS-2026-8504",
    type: "e-FIR • Harassment / Stalking",
    applicant: "Verified Citizen (XXXX-XXXX-7730)",
    location: "Durgapur, WB",
    status: "Action Underway",
    deadline: Date.now() + 22 * 60 * 60 * 1000 + 40 * 60 * 1000,
    closed: false,
    createdTimestamp: Date.now() - 80 * 60 * 1000,
    createdAt: new Date(Date.now() - 80 * 60 * 1000).toLocaleString(),
    closedAt: null,
    handledBy: "Pending Nodal Officer Action",
    fullDetails: "Assigned to Nodal Officer. Immediate verification & rapid response initiated.",
    evidence: null,
    addressProof: null,
    addressProofName: null,
    summary: "Assigned to Nodal Officer. Immediate verification & rapid response initiated."
  }
];

const defaultOfficers = [
  {
    id: "OFF-2026",
    pin: "1234",
    name: "Nodal Officer (Demo)",
    station: "District Rapid Response Cell"
  }
];

// Firebase Realtime Database URL (Singapore Region)
const DB_URL = "https://surakshasetu-ai-default-rtdb.asia-southeast1.firebasedatabase.app";
const CLOUD_ENABLED = Boolean(DB_URL);
const MAX_FILE_BYTES = 100 * 1024 * 1024; // 100 MB limit
const INLINE_CLOUD_LIMIT = 900 * 1024; // <= 900 KB raw file embeds directly
const MAX_CLOUD_DATAURL_CHARS = 1400 * 1024; // ~1.4 MB compressed base64 limit for cross-device view

// IndexedDB for large files up to 100 MB without blocking UI or localStorage
function openMediaDb() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("IndexedDB not supported"));
    const req = indexedDB.open("SurakshaMediaDB", 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("media")) {
        db.createObjectStore("media", { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveLargeMediaToDb(mediaId, file) {
  try {
    const db = await openMediaDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction("media", "readwrite");
      tx.objectStore("media").put({
        id: mediaId,
        name: file.name,
        type: file.type || "application/octet-stream",
        size: file.size,
        blob: file
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch (err) {
    console.warn("IndexedDB save failed:", err);
    return false;
  }
}

async function getLargeMediaUrlFromDb(mediaId) {
  try {
    const db = await openMediaDb();
    return await new Promise((resolve) => {
      const tx = db.transaction("media", "readonly");
      const req = tx.objectStore("media").get(mediaId);
      req.onsuccess = () => {
        const record = req.result;
        if (!record || !record.blob) return resolve(null);
        resolve({
          name: record.name,
          type: record.type,
          size: record.size,
          objectUrl: URL.createObjectURL(record.blob)
        });
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

function readSmallFileAsDataUrl(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

function compressImageToDataUrl(file, maxWidth = 640, quality = 0.5) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let { width, height } = img;
      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

async function prepareEvidence(file, caseId, tag = "media") {
  if (!file) return null;
  if (file.size > MAX_FILE_BYTES) {
    showToast(`File exceeds 100 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`);
    return null;
  }

  const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
  const mediaId = `${caseId}-${tag}`;
  const savedLocalDb = await saveLargeMediaToDb(mediaId, file);

  let inlineDataUrl = null;
  if (String(file.type || "").startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(file.name || "")) {
    const compressed = await compressImageToDataUrl(file);
    if (compressed && compressed.length <= MAX_CLOUD_DATAURL_CHARS) {
      inlineDataUrl = compressed;
    } else if (file.size <= INLINE_CLOUD_LIMIT) {
      inlineDataUrl = await readSmallFileAsDataUrl(file);
    }
  } else if (file.size <= INLINE_CLOUD_LIMIT) {
    inlineDataUrl = await readSmallFileAsDataUrl(file);
  }

  return {
    mediaId,
    name: file.name,
    type: file.type || "application/octet-stream",
    size: inlineDataUrl ? inlineDataUrl.length : file.size,
    sizeLabel: `${sizeMb} MB`,
    storedInIndexedDb: savedLocalDb,
    dataUrl: inlineDataUrl
  };
}

function sanitizeMediaObj(rawMedia, fallbackId) {
  if (!rawMedia || typeof rawMedia !== "object") return null;
  return {
    mediaId: rawMedia.mediaId || fallbackId,
    name: String(rawMedia.name || "Attached File"),
    type: String(rawMedia.type || "application/octet-stream"),
    size: Number(rawMedia.size || 0),
    sizeLabel: rawMedia.sizeLabel || "",
    storedInIndexedDb: Boolean(rawMedia.storedInIndexedDb),
    dataUrl: rawMedia.dataUrl || null
  };
}

function normalizeCase(raw, index = 0) {
  const safeId = raw && raw.id ? String(raw.id) : `SS-2026-${1000 + index}`;
  const validDeadline =
    raw && typeof raw.deadline === "number" && Number.isFinite(raw.deadline)
      ? raw.deadline
      : Date.now() + 24 * 60 * 60 * 1000;
  const validCreated =
    raw && typeof raw.createdTimestamp === "number" && Number.isFinite(raw.createdTimestamp)
      ? raw.createdTimestamp
      : Date.now();

  const ev = sanitizeMediaObj(raw && raw.evidence, `${safeId}-media`);
  const addrProof = sanitizeMediaObj(raw && raw.addressProof, `${safeId}-address`);

  return {
    id: safeId,
    type: raw && raw.type ? String(raw.type) : "e-FIR • General Complaint",
    applicant: raw && raw.applicant ? String(raw.applicant) : "Verified Citizen",
    phone: raw && raw.phone ? String(raw.phone) : "",
    location: raw && raw.location ? String(raw.location) : "India",
    status: raw && raw.status ? String(raw.status) : (raw && raw.closed ? "Resolved & Closed" : "Action Underway"),
    deadline: validDeadline,
    closed: Boolean(raw && raw.closed),
    createdTimestamp: validCreated,
    createdAt: raw && raw.createdAt ? String(raw.createdAt) : new Date(validCreated).toLocaleString(),
    closedAt: raw && raw.closedAt ? String(raw.closedAt) : null,
    handledBy: raw && raw.handledBy ? String(raw.handledBy) : "Assigned to Nodal Officer Queue",
    addressProof: addrProof,
    addressProofName: raw && raw.addressProofName
      ? String(raw.addressProofName)
      : (addrProof ? addrProof.name : null),
    fullDetails: raw && raw.fullDetails ? String(raw.fullDetails) : (raw && raw.summary ? String(raw.summary) : "Details logged."),
    evidence: ev,
    summary: raw && raw.summary ? String(raw.summary) : "Case logged for 24-hour action."
  };
}

function normalizeFeedback(raw, index = 0) {
  const safeId = raw && raw.id ? String(raw.id) : `FB-${Date.now()}-${index}`;
  const ts = raw && typeof raw.timestamp === "number" && Number.isFinite(raw.timestamp)
    ? raw.timestamp
    : Date.now();
  return {
    id: safeId,
    name: raw && raw.name ? String(raw.name) : "Anonymous Citizen",
    email: raw && raw.email ? String(raw.email) : "Not provided",
    phone: raw && raw.phone ? String(raw.phone) : "Not provided",
    message: raw && raw.message ? String(raw.message) : "",
    timestamp: ts,
    time: raw && raw.time ? String(raw.time) : new Date(ts).toLocaleString()
  };
}

let cases = (JSON.parse(localStorage.getItem("surakshaCasesV8")) || defaultCases).map((c, i) => normalizeCase(c, i));
let officers = JSON.parse(localStorage.getItem("surakshaOfficersV8")) || defaultOfficers;
let feedbacks = (JSON.parse(localStorage.getItem("surakshaFeedbackV8")) || []).map((f, i) => normalizeFeedback(f, i));

let activeOfficer = null;
let currentFilter = "ALL";
let geminiApiKey = localStorage.getItem("surakshaGeminiKey") || "";
let lastCloudSnapshot = "";
let lastFeedbackSnapshot = "";

const apiInputEl = document.getElementById("geminiApiKey");
if (geminiApiKey && apiInputEl) {
  apiInputEl.value = geminiApiKey;
}

function compactMediaForStorage(media) {
  if (!media) return null;
  return {
    ...media,
    dataUrl: media.dataUrl && media.dataUrl.length <= MAX_CLOUD_DATAURL_CHARS ? media.dataUrl : null
  };
}

function saveCasesLocal() {
  try {
    const lightweight = cases.map(c => ({
      ...c,
      evidence: compactMediaForStorage(c.evidence),
      addressProof: compactMediaForStorage(c.addressProof)
    }));
    localStorage.setItem("surakshaCasesV8", JSON.stringify(lightweight));
  } catch (err) {
    console.warn("localStorage save warning:", err);
  }
}

function saveOfficers() {
  localStorage.setItem("surakshaOfficersV8", JSON.stringify(officers));
}

function saveFeedbacks() {
  try {
    localStorage.setItem("surakshaFeedbackV8", JSON.stringify(feedbacks));
  } catch (err) {
    console.warn("Feedback localStorage warning:", err);
  }
}

// Quick Reason Button Helpers (6 e-FIR + 6 AI Shield)
window.selectFirReason = function(category, sampleText, btnEl) {
  const selectEl = document.getElementById("firCategory");
  const detailsEl = document.getElementById("firDetails");
  if (selectEl) selectEl.value = category;
  if (detailsEl && !detailsEl.value.trim()) {
    detailsEl.value = sampleText;
  }
  document.querySelectorAll("#complaint-section .reason-btn").forEach(b => b.classList.remove("active"));
  if (btnEl) btnEl.classList.add("active");
};

window.selectAiReason = function(problemType, sampleText, btnEl) {
  const selectEl = document.getElementById("aiProblemType");
  const detailsEl = document.getElementById("aiDetails");
  if (selectEl) selectEl.value = problemType;
  if (detailsEl && !detailsEl.value.trim()) {
    detailsEl.value = sampleText;
  }
  document.querySelectorAll("#cyber-shield .reason-btn").forEach(b => b.classList.remove("active"));
  if (btnEl) btnEl.classList.add("active");
};

async function pushCaseToCloud(caseObj) {
  const cleanCase = normalizeCase(caseObj);
  saveCasesLocal();
  if (!CLOUD_ENABLED) return false;

  const cloudPayload = {
    ...cleanCase,
    evidence: compactMediaForStorage(cleanCase.evidence),
    addressProof: compactMediaForStorage(cleanCase.addressProof)
  };

  try {
    const res = await fetch(`${DB_URL}/cases/${encodeURIComponent(cleanCase.id)}.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cloudPayload)
    });
    if (!res.ok) {
      showToast("Cloud sync issue! Check Firebase Rules.");
      return false;
    }
    lastCloudSnapshot = "";
    return true;
  } catch (err) {
    console.error("Cloud push failed:", err);
    showToast("Saved locally. Cloud sync will retry shortly.");
    return false;
  }
}

async function syncCasesFromCloud() {
  if (!CLOUD_ENABLED) return;
  try {
    const res = await fetch(`${DB_URL}/cases.json`);
    if (!res.ok) return;
    const data = await res.json();
    const snapshot = JSON.stringify(data || {});
    if (snapshot === lastCloudSnapshot) return;
    lastCloudSnapshot = snapshot;

    if (data && typeof data === "object") {
      const existingById = new Map(cases.map(c => [c.id, c]));
      cases = Object.values(data)
        .map((item, idx) => {
          const norm = normalizeCase(item, idx);
          const prev = existingById.get(norm.id);
          if (prev) {
            if (prev.evidence && norm.evidence && !norm.evidence.dataUrl && prev.evidence.dataUrl) {
              norm.evidence.dataUrl = prev.evidence.dataUrl;
            }
            if (prev.addressProof && norm.addressProof && !norm.addressProof.dataUrl && prev.addressProof.dataUrl) {
              norm.addressProof.dataUrl = prev.addressProof.dataUrl;
            }
          }
          return norm;
        })
        .sort((a, b) => (b.createdTimestamp || 0) - (a.createdTimestamp || 0));
      saveCasesLocal();
      renderAllCases();
    }
  } catch (err) {
    console.error("Cloud sync failed:", err);
  }
}

async function pushFeedbackToCloud(fbObj) {
  const cleanFb = normalizeFeedback(fbObj);
  saveFeedbacks();
  if (!CLOUD_ENABLED) return false;

  try {
    const res = await fetch(`${DB_URL}/feedbacks/${encodeURIComponent(cleanFb.id)}.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cleanFb)
    });
    if (!res.ok) return false;
    lastFeedbackSnapshot = "";
    return true;
  } catch (err) {
    console.error("Feedback cloud push failed:", err);
    return false;
  }
}

async function syncFeedbacksFromCloud() {
  if (!CLOUD_ENABLED) return;
  try {
    const res = await fetch(`${DB_URL}/feedbacks.json`);
    if (!res.ok) return;
    const data = await res.json();
    const snapshot = JSON.stringify(data || {});
    if (snapshot === lastFeedbackSnapshot) return;
    lastFeedbackSnapshot = snapshot;

    if (data && typeof data === "object") {
      feedbacks = Object.values(data)
        .map((item, idx) => normalizeFeedback(item, idx))
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
      saveFeedbacks();
      renderFeedbacks();
    }
  } catch (err) {
    console.error("Feedback cloud sync failed:", err);
  }
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.innerHTML = `<i class="fa-solid fa-circle-check" style="color:#10b981; margin-right:8px;"></i> ${msg}`;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 4500);
}

function maskId(num) {
  return "XXXX-XXXX-" + String(num).slice(-4);
}

function updateHeroStats() {
  const totalEl = document.getElementById("statTotalCases");
  const activeEl = document.getElementById("statActiveCases");
  const closedEl = document.getElementById("statClosedCases");
  if (!totalEl || !activeEl || !closedEl) return;

  const closedCount = cases.filter(c => c.closed).length;
  const activeCount = cases.length - closedCount;
  totalEl.textContent = cases.length;
  activeEl.textContent = activeCount;
  closedEl.textContent = closedCount;
}

window.saveApiKey = function() {
  const val = document.getElementById("geminiApiKey").value.trim();
  geminiApiKey = val;
  localStorage.setItem("surakshaGeminiKey", val);
  showToast(val ? "Gemini API Key saved for live AI guidance!" : "Cleared API Key. Using Smart AI mode.");
};

// Role & Officer Auth
window.switchToPublic = function() {
  document.getElementById("publicView").classList.remove("hidden");
  document.getElementById("policeView").classList.add("hidden");
  document.getElementById("btnPublicMode").classList.add("active");
  document.getElementById("btnPoliceMode").classList.remove("active");
  document.getElementById("roleSubtitle").textContent = "Public Citizen Mode • Zero-Suppression e-FIR";
  renderAllCases();
};

window.setAuthTab = function(tab) {
  const loginForm = document.getElementById("policeLoginForm");
  const regForm = document.getElementById("policeRegisterForm");
  const tabLogin = document.getElementById("tabLogin");
  const tabReg = document.getElementById("tabRegister");

  if (tab === "login") {
    loginForm.classList.remove("hidden");
    regForm.classList.add("hidden");
    tabLogin.classList.add("active");
    tabReg.classList.remove("active");
  } else {
    loginForm.classList.add("hidden");
    regForm.classList.remove("hidden");
    tabReg.classList.add("active");
    tabLogin.classList.remove("active");
  }
};

window.openPoliceModal = function() {
  setAuthTab("login");
  document.getElementById("policeModal").classList.remove("hidden");
};

window.closePoliceModal = function() {
  document.getElementById("policeModal").classList.add("hidden");
};

window.fillDemoOfficer = function() {
  document.getElementById("officerId").value = "OFF-2026";
  document.getElementById("officerPin").value = "1234";
};

window.logoutPolice = function() {
  activeOfficer = null;
  switchToPublic();
  showToast("Police Officer session locked.");
};

function activateOfficerSession(officerObj) {
  activeOfficer = officerObj;
  document.getElementById("policeModal").classList.add("hidden");
  document.getElementById("publicView").classList.add("hidden");
  document.getElementById("policeView").classList.remove("hidden");
  document.getElementById("btnPoliceMode").classList.add("active");
  document.getElementById("btnPublicMode").classList.remove("active");
  document.getElementById("roleSubtitle").textContent = `Officer: ${officerObj.id} (${officerObj.station})`;
  document.getElementById("activeOfficerBadge").textContent = `${officerObj.name} • ${officerObj.id} (${officerObj.station})`;
  syncCasesFromCloud();
  syncFeedbacksFromCloud();
  renderAllCases();
  renderFeedbacks();
}

document.getElementById("policeLoginForm").addEventListener("submit", function(e) {
  e.preventDefault();
  const idInput = document.getElementById("officerId").value.trim().toUpperCase();
  const pinInput = document.getElementById("officerPin").value.trim();

  const found = officers.find(o => o.id.toUpperCase() === idInput && o.pin === pinInput);
  if (found) {
    activateOfficerSession(found);
    showToast(`Welcome, ${found.name} (${found.id})`);
  } else {
    showToast("Invalid Officer ID or PIN. Register a new ID or use OFF-2026 / 1234.");
  }
});

document.getElementById("policeRegisterForm").addEventListener("submit", function(e) {
  e.preventDefault();
  const name = document.getElementById("regOfficerName").value.trim();
  const station = document.getElementById("regOfficerStation").value.trim();
  const id = document.getElementById("regOfficerId").value.trim().toUpperCase();
  const pin = document.getElementById("regOfficerPin").value.trim();

  if (officers.some(o => o.id.toUpperCase() === id)) {
    showToast("This Officer ID already exists. Please use another ID or login.");
    return;
  }

  const newOfficer = { id, pin, name, station };
  officers.push(newOfficer);
  saveOfficers();
  this.reset();
  activateOfficerSession(newOfficer);
  showToast(`Registered & logged in as ${name} (${id})`);
});

// Case Filter & Modals
window.setCaseFilter = function(filterName, btnEl) {
  currentFilter = filterName;
  document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
  btnEl.classList.add("active");
  renderAllCases();
};

async function renderMediaBlock(mediaObj, emptyText, labelPrefix) {
  if (!mediaObj) return `<p style="color:#64748b;">${emptyText}</p>`;

  let srcToRender = mediaObj.dataUrl || null;
  let fileLabel = `${mediaObj.name}${mediaObj.sizeLabel ? ` (${mediaObj.sizeLabel})` : ""}`;

  if (!srcToRender && mediaObj.mediaId) {
    const localMedia = await getLargeMediaUrlFromDb(mediaObj.mediaId);
    if (localMedia && localMedia.objectUrl) {
      srcToRender = localMedia.objectUrl;
      fileLabel = `${localMedia.name} (${(localMedia.size / (1024 * 1024)).toFixed(2)} MB)`;
    }
  }

  const lowerType = String(mediaObj.type || "").toLowerCase();
  const looksLikeImage = lowerType.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(mediaObj.name || "");
  const looksLikeVideo = lowerType.startsWith("video/") || /\.(mp4|webm|mov|mkv)$/i.test(mediaObj.name || "");

  if (srcToRender && looksLikeVideo) {
    return `
      <video controls src="${srcToRender}" style="width:100%; max-height:360px; border-radius:10px; margin-top:6px; background:#000;"></video>
      <p style="font-size:0.8rem; color:#475569; margin-top:5px;">${labelPrefix}: ${fileLabel}</p>
    `;
  }
  if (srcToRender && looksLikeImage) {
    return `
      <img src="${srcToRender}" alt="${labelPrefix}" style="width:100%; max-height:380px; object-fit:contain; border-radius:10px; margin-top:6px; background:#f8fafc; border:1px solid #e2e8f0;" />
      <p style="font-size:0.8rem; color:#475569; margin-top:5px;">${labelPrefix}: ${fileLabel}</p>
    `;
  }

  return `
    <p style="font-size:0.85rem; color:#334155;">${labelPrefix}: <strong>${fileLabel}</strong></p>
    <p style="font-size:0.78rem; color:#64748b;">Preview is stored on the device where it was uploaded if larger than cloud preview limit.</p>
  `;
}

window.openCaseDetailModal = async function(caseId) {
  const item = cases.find(c => c.id === caseId);
  if (!item) return;

  const evidenceHtml = await renderMediaBlock(
    item.evidence,
    "No photo or video uploaded in the Evidence field for this case.",
    "Evidence File"
  );
  const addressHtml = await renderMediaBlock(
    item.addressProof,
    item.addressProofName ? `Address Proof File: ${item.addressProofName}` : "No address proof uploaded.",
    "Address Proof"
  );

  document.getElementById("caseDetailContent").innerHTML = `
    <p><strong>Case ID:</strong> ${item.id}</p>
    <p><strong>Category:</strong> ${item.type}</p>
    <p><strong>Applicant:</strong> ${item.applicant}</p>
    <p><strong>Contact:</strong> ${item.phone || "Not provided"}</p>
    <p><strong>Location / Platform:</strong> ${item.location}</p>
    <p><strong>Logged At:</strong> ${item.createdAt || "Recorded"}</p>
    <p><strong>Status:</strong> ${item.closed ? `Resolved & Closed (${item.closedAt || "Within 24h"})` : "24-Hour Action Active"}</p>
    <p><strong>Handled By:</strong> ${item.handledBy || "Nodal Officer Queue"}</p>
    <p style="margin-top:10px;"><strong>Full Complaint Details:</strong></p>
    <p style="background:#f8fafc; padding:12px; border-radius:10px; border:1px solid #e2e8f0; white-space:pre-wrap;">${item.fullDetails || item.summary}</p>
    <p style="margin-top:12px;"><strong>Uploaded Photo / Video Evidence (Up to 100 MB):</strong></p>
    ${evidenceHtml}
    <p style="margin-top:12px;"><strong>Uploaded Address Proof:</strong></p>
    ${addressHtml}
  `;
  document.getElementById("caseDetailModal").classList.remove("hidden");
};

window.closeCaseDetailModal = function() {
  document.getElementById("caseDetailModal").classList.add("hidden");
};

window.openReceiptModal = function(caseId) {
  const item = cases.find(c => c.id === caseId);
  if (!item) return;

  document.getElementById("receiptContent").innerHTML = `
    <p><strong>Case ID:</strong> ${item.id}</p>
    <p><strong>Category:</strong> ${item.type}</p>
    <p><strong>Applicant:</strong> ${item.applicant}</p>
    <p><strong>Location / Platform:</strong> ${item.location}</p>
    <p><strong>Logged At:</strong> ${item.createdAt || "Recorded"}</p>
    <p><strong>Status:</strong> ${item.closed ? `Resolved & Closed (${item.closedAt || "Within 24h"})` : "24-Hour Action Active"}</p>
    <p><strong>Handled By:</strong> ${item.handledBy || "Nodal Officer Queue"}</p>
    <p><strong>Summary / Action Log:</strong> ${item.summary}</p>
    <p style="font-size:0.8rem; color:#64748b; margin-top:10px;">SurakshaSetu AI • 24-Hour SLA Accountability Slip</p>
  `;
  document.getElementById("receiptModal").classList.remove("hidden");
};

window.closeReceiptModal = function() {
  document.getElementById("receiptModal").classList.add("hidden");
};

// Police Actions
window.assignCaseToMe = async function(caseId) {
  if (!activeOfficer) return;
  const idx = cases.findIndex(c => c.id === caseId);
  if (idx === -1) return;

  const ownerLabel = `${activeOfficer.id} (${activeOfficer.station})`;
  cases[idx].handledBy = ownerLabel;
  if (!String(cases[idx].summary || "").includes(activeOfficer.id)) {
    cases[idx].summary = `Claimed by ${ownerLabel}. ${cases[idx].summary || ""}`.trim();
  }
  await pushCaseToCloud(cases[idx]);
  renderAllCases();
  showToast(`Case ${caseId} assigned to ${activeOfficer.id}`);
};

window.addPoliceAction = async function(caseId) {
  if (!activeOfficer) return;
  const idx = cases.findIndex(c => c.id === caseId);
  if (idx === -1) return;
  const note = prompt("Enter immediate action taken by Police Officer:");
  if (!note || !note.trim()) return;

  cases[idx].handledBy = `${activeOfficer.id} (${activeOfficer.station})`;
  cases[idx].summary = `Action by ${activeOfficer.id}: ${note.trim()}`;
  await pushCaseToCloud(cases[idx]);
  renderAllCases();
  showToast(`Action logged on ${caseId} by ${activeOfficer.id}`);
};

window.closeCaseByOfficer = async function(caseId) {
  if (!activeOfficer) return;
  const idx = cases.findIndex(c => c.id === caseId);
  if (idx === -1) return;

  cases[idx].closed = true;
  cases[idx].status = "Resolved & Closed";
  cases[idx].closedAt = new Date().toLocaleString();
  cases[idx].handledBy = `${activeOfficer.id} (${activeOfficer.station})`;
  cases[idx].summary += ` | Closed by ${activeOfficer.id} within 24h SLA.`;
  await pushCaseToCloud(cases[idx]);
  renderAllCases();
  showToast(`Case ${caseId} closed by ${activeOfficer.id} within 24 hours!`);
};

function getFilteredCases() {
  const query = (document.getElementById("caseSearchInput")?.value || "").trim().toLowerCase();
  return cases.filter(c => {
    const matchesFilter =
      currentFilter === "ALL" ||
      (currentFilter === "ACTIVE" && !c.closed) ||
      (currentFilter === "CLOSED" && c.closed);

    const matchesQuery =
      !query ||
      c.id.toLowerCase().includes(query) ||
      c.type.toLowerCase().includes(query) ||
      c.location.toLowerCase().includes(query) ||
      (c.fullDetails || "").toLowerCase().includes(query);

    return matchesFilter && matchesQuery;
  });
}

function renderPublicCases() {
  const container = document.getElementById("publicCasesContainer");
  if (!container) return;
  const list = getFilteredCases();
  container.innerHTML = "";

  if (list.length === 0) {
    container.innerHTML = `<p style="color:#64748b;">No matching cases found.</p>`;
    return;
  }

  list.forEach(item => {
    const realIndex = cases.findIndex(c => c.id === item.id);
    const card = document.createElement("div");
    card.className = "case-card";
    card.innerHTML = `
      <div>
        <div class="case-top">
          <span class="case-id">#${item.id}</span>
          <span class="case-status ${item.closed ? 'status-closed' : 'status-active'}">
            ${item.closed ? '✔ Resolved & Closed' : '⚡ Action In Progress'}
          </span>
        </div>
        <h4 style="margin:10px 0 6px;">${item.type}</h4>
        <p style="font-size:0.84rem; color:#475569; margin-bottom:6px;">
          <strong>Applicant:</strong> ${item.applicant} • <strong>${item.location}</strong>
        </p>
        <p style="font-size:0.84rem; color:#475569; margin-bottom:6px;">
          <strong>Handled By:</strong> ${item.handledBy || "Assigned to Nodal Officer Queue"}
        </p>
        <p style="font-size:0.85rem; color:#334155;">${item.summary}</p>
      </div>
      <div>
        <div class="timer-box" id="pub-timer-${realIndex}">
          ${item.closed ? 'CLOSED WITHIN 24 HRS' : 'Calculating 24h SLA...'}
        </div>
        <div class="card-actions">
          <button class="btn-receipt" onclick="openReceiptModal('${item.id}')"><i class="fa-solid fa-file-lines"></i> View Acknowledgement Slip</button>
        </div>
      </div>
    `;
    container.appendChild(card);
  });
}

function renderPoliceCases() {
  const container = document.getElementById("policeCasesContainer");
  if (!container) return;
  container.innerHTML = "";

  cases.forEach((item, idx) => {
    const mediaRef = item.evidence || item.addressProof;
    const hasMedia = Boolean(mediaRef && mediaRef.name);
    const sizeInfo = mediaRef && mediaRef.sizeLabel ? ` (${mediaRef.sizeLabel})` : "";
    const alreadyAssignedToMe = activeOfficer && String(item.handledBy || "").startsWith(activeOfficer.id);
    const card = document.createElement("div");
    card.className = "case-card";
    card.innerHTML = `
      <div>
        <div class="case-top">
          <span class="case-id">#${item.id}</span>
          <span class="case-status ${item.closed ? 'status-closed' : 'status-active'}">
            ${item.closed ? '✔ Closed' : '🚨 Needs Action'}
          </span>
        </div>
        <h4 style="margin:10px 0 6px;">${item.type}</h4>
        <p style="font-size:0.84rem; color:#475569; margin-bottom:6px;">
          <strong>Applicant:</strong> ${item.applicant} • <strong>${item.location}</strong>
        </p>
        <p style="font-size:0.84rem; color:#1e293b; margin-bottom:6px;">
          <strong>Handled By:</strong> ${item.handledBy || "Assigned to Nodal Officer Queue"}
        </p>
        <p style="font-size:0.85rem; color:#334155;">${item.summary}</p>
        ${hasMedia ? `<span class="media-badge"><i class="fa-solid fa-photo-film"></i> ${mediaRef.name}${sizeInfo}</span>` : ''}
      </div>
      <div>
        <div class="timer-box" id="pol-timer-${idx}">
          ${item.closed ? 'CLOSED WITHIN 24 HRS' : 'Calculating 24h SLA...'}
        </div>
        <div class="card-actions">
          <button class="btn-detail-view" onclick="openCaseDetailModal('${item.id}')"><i class="fa-solid fa-eye"></i> Full Details & Media</button>
          ${!item.closed ? `
            <button class="btn-action-note" onclick="assignCaseToMe('${item.id}')"><i class="fa-solid fa-user-check"></i> ${alreadyAssignedToMe ? 'Assigned to Me' : 'Claim / Assign to Me'}</button>
            <button class="btn-action-note" onclick="addPoliceAction('${item.id}')"><i class="fa-solid fa-pen"></i> Log Immediate Action</button>
            <button class="btn-close-case" onclick="closeCaseByOfficer('${item.id}')"><i class="fa-solid fa-check"></i> Close Case (Within 24h)</button>
          ` : ''}
          <button class="btn-receipt" onclick="openReceiptModal('${item.id}')"><i class="fa-solid fa-file-lines"></i> Case Slip</button>
        </div>
      </div>
    `;
    container.appendChild(card);
  });
}

function renderFeedbacks() {
  const container = document.getElementById("feedbackListContainer");
  if (!container) return;
  container.innerHTML = "";

  if (feedbacks.length === 0) {
    container.innerHTML = `<p style="color:#64748b;">No feedback entries yet.</p>`;
    return;
  }

  feedbacks.forEach(fb => {
    const div = document.createElement("div");
    div.className = "feedback-item";
    div.innerHTML = `
      <h4>${fb.name}</h4>
      <div class="feedback-meta">${fb.email} • ${fb.phone} • ${fb.time}</div>
      <p style="font-size:0.88rem;">${fb.message}</p>
    `;
    container.appendChild(div);
  });
}

function renderAllCases() {
  updateHeroStats();
  renderPublicCases();
  renderPoliceCases();
}

// Live 24-Hour Countdown
setInterval(() => {
  cases.forEach((item, idx) => {
    if (item.closed) return;
    const diff = (item.deadline || Date.now()) - Date.now();
    const text = diff <= 0
      ? "24H WINDOW COMPLETED"
      : `24h Left: ${String(Math.floor(diff / 3600000)).padStart(2, '0')}h : ${String(Math.floor((diff % 3600000) / 60000)).padStart(2, '0')}m : ${String(Math.floor((diff % 60000) / 1000)).padStart(2, '0')}s`;

    const pubEl = document.getElementById(`pub-timer-${idx}`);
    const polEl = document.getElementById(`pol-timer-${idx}`);
    if (pubEl && pubEl.textContent !== text) pubEl.textContent = text;
    if (polEl && polEl.textContent !== text) polEl.textContent = text;
  });
}, 1000);

// Live Gemini API Helper with Smart Fallback
async function generateAiGuidance(promptText, fallbackPoints) {
  if (!geminiApiKey) return fallbackPoints;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiApiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: `${promptText}\nRespond with 3 concise, practical safety/action bullet points in plain text.`
            }]
          }]
        })
      }
    );
    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const lines = rawText
      .split("\n")
      .map(l => l.replace(/^[-*•\d.)\s]+/, "").trim())
      .filter(Boolean)
      .slice(0, 3);
    return lines.length ? lines : fallbackPoints;
  } catch {
    return fallbackPoints;
  }
}

// Public e-FIR Form
document.getElementById("firForm").addEventListener("submit", async function(e) {
  e.preventDefault();
  const name = document.getElementById("firName").value.trim();
  const gender = document.getElementById("firGender").value;
  const idNum = document.getElementById("firAadhaar").value.trim();
  const phone = document.getElementById("firPhone").value.trim();
  const category = document.getElementById("firCategory").value;
  const location = document.getElementById("firLocation").value.trim();
  const details = document.getElementById("firDetails").value.trim();

  const caseId = "SS-2026-" + Math.floor(1000 + Math.random() * 9000);
  const addressProofFile = document.getElementById("firAddressProof")?.files?.[0];
  const addressProof = await prepareEvidence(addressProofFile, caseId, "address");
  const addressProofName = addressProofFile ? addressProofFile.name : null;
  const evidence = await prepareEvidence(document.getElementById("firEvidence")?.files?.[0], caseId, "evidence");

  const newCase = normalizeCase({
    id: caseId,
    type: `e-FIR • ${category}`,
    applicant: `${name} (${gender}, ${maskId(idNum)})`,
    phone,
    location,
    status: "Action Underway",
    deadline: Date.now() + 24 * 60 * 60 * 1000,
    closed: false,
    createdTimestamp: Date.now(),
    createdAt: new Date().toLocaleString(),
    closedAt: null,
    handledBy: "Assigned to Nodal Officer Queue",
    addressProof,
    addressProofName,
    fullDetails: details,
    evidence,
    summary: `e-FIR filed (${details.slice(0, 80)}${details.length > 80 ? "..." : ""}).`
  });

  cases.unshift(newCase);
  await pushCaseToCloud(newCase);
  renderAllCases();
  this.reset();
  document.querySelectorAll("#complaint-section .reason-btn").forEach(b => b.classList.remove("active"));
  showToast(`e-FIR #${caseId} registered! 24-hour timer started.`);
  document.getElementById("public-tracker").scrollIntoView({ behavior: "smooth" });
});

// Public AI Viral Shield Form
document.getElementById("aiShieldForm").addEventListener("submit", async function(e) {
  e.preventDefault();
  const name = document.getElementById("aiName").value.trim();
  const idNum = document.getElementById("aiAadhaar").value.trim();
  const problemType = document.getElementById("aiProblemType").value;
  const platform = document.getElementById("aiPlatform").value.trim() || "Social Platforms";
  const details = document.getElementById("aiDetails").value.trim();

  const id = "AI-" + Math.floor(1000 + Math.random() * 9000);
  const addressProofFile = document.getElementById("aiAddressProof")?.files?.[0];
  const addressProof = await prepareEvidence(addressProofFile, id, "address");
  const addressProofName = addressProofFile ? addressProofFile.name : null;
  const evidence = await prepareEvidence(document.getElementById("aiMediaEvidence")?.files?.[0], id, "evidence");

  const consoleBox = document.getElementById("aiScanConsole");
  const progressBar = document.getElementById("aiProgressBar");
  const logList = document.getElementById("aiLogList");
  const statusTag = document.getElementById("scanStatusTag");
  const guidanceBox = document.getElementById("aiGuidanceBox");
  const guidanceContent = document.getElementById("aiGuidanceContent");

  consoleBox.classList.remove("hidden");
  guidanceBox.classList.add("hidden");
  logList.innerHTML = "";
  progressBar.style.width = "10%";
  statusTag.textContent = "AI SCANNING...";
  statusTag.className = "status-scanning";

  const steps = [
    { pct: "30%", text: `Identity verified (${maskId(idNum)}) & address proof logged.` },
    { pct: "65%", text: `Computing media fingerprint & flagging across ${platform}, Instagram & X...` },
    { pct: "100%", text: "Viral media hash restricted! Further resharing & public display blocked in simulation." }
  ];

  const fallbackAdvice = [
    "Preserve original screenshots, URLs, timestamps, and screen recordings without altering file metadata.",
    "Report directly on the platform's non-consensual/impersonation tool and dial 1930 if extortion or financial threat occurs.",
    "Track Case ID in the portal and share any new mirror links with the assigned Nodal Officer."
  ];

  const advicePromise = generateAiGuidance(
    `Issue: ${problemType} on ${platform}. Context: ${details}`,
    fallbackAdvice
  );

  steps.forEach((step, idx) => {
    setTimeout(async () => {
      progressBar.style.width = step.pct;
      const li = document.createElement("li");
      li.innerHTML = `<i class="fa-solid fa-check"></i> ${step.text}`;
      logList.appendChild(li);

      if (idx === steps.length - 1) {
        statusTag.textContent = "RESTRICTED & BLOCKED";
        statusTag.className = "status-blocked";

        const newCase = normalizeCase({
          id,
          type: `AI Shield • ${problemType}`,
          applicant: `${name} (${maskId(idNum)})`,
          location: platform,
          status: "Restricted & Closed",
          deadline: Date.now(),
          closed: true,
          createdTimestamp: Date.now(),
          createdAt: new Date().toLocaleString(),
          closedAt: new Date().toLocaleString(),
          handledBy: "AI Cyber Hash Engine",
          addressProof,
          addressProofName,
          fullDetails: details,
          evidence,
          summary: "AI media hash restricted & logged for cyber review."
        });
        cases.unshift(newCase);
        await pushCaseToCloud(newCase);
        renderAllCases();

        const points = await advicePromise;
        guidanceContent.innerHTML = `<ul>${points.map(p => `<li>${p}</li>`).join("")}</ul>`;
        guidanceBox.classList.remove("hidden");
        showToast(`AI Shield restricted viral media (#${id})!`);
      }
    }, (idx + 1) * 800);
  });

  this.reset();
  document.querySelectorAll("#cyber-shield .reason-btn").forEach(b => b.classList.remove("active"));
});

// Feedback Form
document.getElementById("feedbackForm").addEventListener("submit", async function(e) {
  e.preventDefault();
  const name = document.getElementById("fbName").value.trim();
  const email = document.getElementById("fbEmail").value.trim();
  const phone = document.getElementById("fbPhone").value.trim();
  const message = document.getElementById("fbMessage").value.trim();

  const nowTs = Date.now();
  const newFeedback = normalizeFeedback({
    id: `FB-${nowTs}-${Math.floor(100 + Math.random() * 900)}`,
    name,
    email,
    phone,
    message,
    timestamp: nowTs,
    time: new Date(nowTs).toLocaleString()
  });

  feedbacks.unshift(newFeedback);
  await pushFeedbackToCloud(newFeedback);
  renderFeedbacks();
  this.reset();
  showToast(`Thank you, ${name}! Your feedback has been recorded.`);
});

renderAllCases();
renderFeedbacks();
syncCasesFromCloud();
syncFeedbacksFromCloud();
setInterval(() => {
  syncCasesFromCloud();
  syncFeedbacksFromCloud();
}, 4000);
