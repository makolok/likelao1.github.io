const STORAGE_KEY = "lao_driving_exam_rows_v2";
const CLOUD_URL_STORAGE_KEY = "lao_driving_exam_cloud_url_v1";
// หากต้องการให้ทุกเครื่องเชื่อมต่ออัตโนมัติโดยไม่ต้องวาง URL เอง สามารถใส่ลิงก์ Firebase Realtime DB ตรงนี้ได้เลย
const DEFAULT_CLOUD_SYNC_URL = "https://likelao1-96736.firebaseio.com/";
// ใส่ลิงก์ Web App URL ที่ได้จาก Google Apps Script ตรงนี้
const GOOGLE_SHEET_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbxkoZDs4MJiCIO6ZCLzyvmcQ4FyJ4g6TyjzpLPFcSlaKrnzThMNIFb1zhrcWgti-XNn/exec";
const PRINT_PAGE_URL = "petition_form.html";

const DEFAULT_EXAM_DATE = "10/12/2026";
const DEFAULT_BIRTH_VILLAGE = "ໜອງໄກ່ໂອກ";
const DEFAULT_BIRTH_VILLAGE_OPTIONS = ["ໜອງຟ້າໃໝ່","ຍຽງດາກ","ໜອງໄກ່ໂອກ", "ດາກບ໋ອກ", "ວັງຕັດນ້ອຍ", "ວັງຕັດໃຫຍ່"];
const DEFAULT_DISTRICT = "ຊານໄຊ";
const DEFAULT_PROVINCE = "ອັດຕະປື";
const DEFAULT_OCCUPATION = "ປະຊາຊົນ";
const DEFAULT_BATCH_SET = "15";
const DEFAULT_LICENSE_TYPE = "A";
const DEFAULT_NATIONALITY = "ລາວ / LAO";
const DEFAULT_SCHOOL_NAME = "ຮຮ.ສອນຂັບລົດບ້ານສາມັກຄີ";
const DEFAULT_OTHER_INFO = "ສອບເສັງໃໝ່";
const DEFAULT_INITIAL_STUDENT_CODE = "S500";
const BATCH_SET_MIN = 14;
const BATCH_SET_MAX = 30;
const PAUSE_GAP_MS = 800; // หยุดพักเกิน 0.8 วินาที ถือว่าขึ้นคำ/ส่วนใหม่
const SYNC_INTERVAL_MS = 2500; // ดึงข้อมูลล่าสุดทุก 2.5 วินาที
const OFFLINE_RETRY_INTERVAL_MS = 10000; // เมื่อเชื่อมต่อไม่ได้ ให้ลองใหม่ทุก 10 วินาที ไม่ให้ถี่จนค้าง
const FETCH_TIMEOUT_MS = 4500; // ตัดเวลาค้างของ fetch เมื่อ Firebase ตอบช้า/บล็อก

const REQUIRED_FORM_FIELDS = [
  { key: "examDate", inputId: "examDate", label: "ວັນ​ທີ່​ຂໍ​ເສັງ (วันขอสอบ)" },
  { key: "studentCode", inputId: "studentCode", label: "ລະ​ຫັດ​ນັກ​ຮຽນ (รหัสนักเรียน)" },
  { key: "laoName", inputId: "laoName", label: "ຊື່ພາສາລາວ (ชื่อภาษาลาว)" },
  { key: "enName", inputId: "enName", label: "Name&Surname (ชื่อภาษาอังกฤษ)" },
  { key: "birthDate", inputId: "birthDate", label: "ເກີດວັນ/ເດືອນ/ປີ (วันเกิด)" },
  { key: "birthVillage", inputId: "birthVillage", label: "ເກີດຢູ່ ບ້ານ (บ้านเกิด)" },
  { key: "district", inputId: "district", label: "ເມືອງ (เมือง)" },
  { key: "province", inputId: "province", label: "ແຂວງ (แขวง)" },
  { key: "nationality", inputId: "nationality", label: "ສັນຊາດ (สัญชาติ)" },
  { key: "occupation", inputId: "occupation", label: "ອາຊີບ (อาชีพ)" },
  { key: "batchSet", inputId: "batchSet", label: "ຊຸດ (ชุด)" },
  { key: "phone", inputId: "phone", label: "ໂທລະສັບ (โทรศัพท์)" },
  { key: "licenseType", inputId: "licenseType", label: "ປະ​ເພດ (ประเภทใบขับขี่)" }
];

function validateRequiredFormFields(data) {
  const missing = [];
  for (const f of REQUIRED_FORM_FIELDS) {
    const val = String(data[f.key] ?? "").trim();
    if (!val) {
      missing.push(f);
    }
  }
  return missing;
}

let rows = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
let cloudSyncUrl = (localStorage.getItem(CLOUD_URL_STORAGE_KEY) || DEFAULT_CLOUD_SYNC_URL || "").trim();
let syncTimerId = null;
let watchdogTimerId = null;
let isSyncBusy = false;
let syncStartedAt = 0;
let connectionState = cloudSyncUrl ? "connecting" : "connecting"; // "online" | "connecting" | "offline"
let lastSyncedAtText = "";
let pendingTableRender = false;
let laoSyncTimerId = null;
let editLaoSyncTimerId = null;

let activeRecognition = null;
let activeButton = null;
let activeInputId = null;
let lastResultTimeByInput = {};
let isNewSessionByInput = {};

let tableSearchKeyword = "";
let editingRowIndex = null;
let editEnNameManualOverride = false;

function isUserTypingInForm() {
  const active = document.activeElement;
  if (!active) return false;
  const typingIds = new Set([
    "examDate",
    "studentCode",
    "laoName",
    "enName",
    "birthDate",
    "district",
    "province",
    "nationality",
    "phone",
    "tableSearchInput",
    "editExamDateInput",
    "editStudentCodeInput",
    "editLaoNameInput",
    "editEnNameInput",
    "editBirthDateInput",
    "editDistrictInput",
    "editProvinceInput",
    "editNationalityInput",
    "editPhoneInput",
    "editSchoolNameInput",
    "editOtherInfoInput"
  ]);
  return Boolean(active.id && typingIds.has(active.id));
}

function flushPendingTableRenderIfSafe() {
  if (pendingTableRender && !isUserTypingInForm()) {
    pendingTableRender = false;
    renderTable();
  }
}

function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  if (typeof AbortController === "undefined") {
    return Promise.race([
      fetch(url, options),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), timeoutMs))
    ]);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

populateBirthVillageOptions();
populateBatchSetOptions();
bindLaoNameAutoSpacing();
bindEditNameModalEvents();
initCloudSyncUI();
initStudentCodeField(true);
initFixedFields(true);
rows = sortRowsLatestFirst(rows);
renderTable();
startCloudSyncLoop();

function openPrintPage(selectedIndex = null) {
  stopVoice();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch (_) {}

  let targetUrl = PRINT_PAGE_URL;
  if (typeof selectedIndex === "number" && selectedIndex >= 0 && selectedIndex < rows.length) {
    const r = rows[selectedIndex];
    const params = new URLSearchParams();
    params.set("index", String(selectedIndex));
    if (r && r.studentCode) {
      params.set("code", String(r.studentCode));
    }
    targetUrl = `${PRINT_PAGE_URL}?${params.toString()}`;
  }
  window.location.href = targetUrl;
}

// สร้างตัวเลือกดรอปดาวน์ ເກີດຢູ່ ບ້ານ อัตโนมัติ (ทั้งฟอร์มหลักและหน้าต่างแก้ไข)
function populateBirthVillageOptions() {
  const selectIds = ["birthVillage", "editBirthVillageInput"];
  for (const id of selectIds) {
    const selectEl = document.getElementById(id);
    if (!selectEl || selectEl.tagName !== "SELECT") continue;

    const existingValues = new Set(Array.from(selectEl.options).map((opt) => opt.value));
    for (const village of DEFAULT_BIRTH_VILLAGE_OPTIONS) {
      if (!existingValues.has(village)) {
        const opt = document.createElement("option");
        opt.value = village;
        opt.textContent = village;
        selectEl.appendChild(opt);
      }
    }
  }
}

// สร้างตัวเลือกดรอปดาวน์ ຊຸດ ตั้งแต่ 14 ถึง 30 อัตโนมัติ (ทั้งฟอร์มหลักและหน้าต่างแก้ไข)
function populateBatchSetOptions() {
  const selectIds = ["batchSet", "editBatchSetInput"];
  for (const id of selectIds) {
    const selectEl = document.getElementById(id);
    if (!selectEl) continue;

    const existingValues = new Set(Array.from(selectEl.options).map((opt) => opt.value));
    for (let n = BATCH_SET_MIN; n <= BATCH_SET_MAX; n++) {
      const val = String(n);
      if (!existingValues.has(val)) {
        const opt = document.createElement("option");
        opt.value = val;
        opt.textContent = val;
        selectEl.appendChild(opt);
      }
    }
  }
}

function initFixedFields(force = false) {
  const examDateEl = document.getElementById("examDate");
  if (examDateEl && (force || !examDateEl.value.trim())) {
    examDateEl.value = DEFAULT_EXAM_DATE;
  }

  const birthVillageEl = document.getElementById("birthVillage");
  if (birthVillageEl && (force || !birthVillageEl.value.trim())) {
    birthVillageEl.value = DEFAULT_BIRTH_VILLAGE;
  }

  const districtEl = document.getElementById("district");
  if (districtEl && (force || !districtEl.value.trim())) {
    districtEl.value = DEFAULT_DISTRICT;
  }

  const provinceEl = document.getElementById("province");
  if (provinceEl && (force || !provinceEl.value.trim())) {
    provinceEl.value = DEFAULT_PROVINCE;
  }

  const occupationEl = document.getElementById("occupation");
  if (occupationEl && (force || !occupationEl.value)) {
    occupationEl.value = DEFAULT_OCCUPATION;
  }

  const batchSetEl = document.getElementById("batchSet");
  if (batchSetEl && (force || !batchSetEl.value)) {
    batchSetEl.value = DEFAULT_BATCH_SET;
  }

  const licenseTypeEl = document.getElementById("licenseType");
  if (licenseTypeEl && (force || !licenseTypeEl.value)) {
    licenseTypeEl.value = DEFAULT_LICENSE_TYPE;
  }

  const schoolEl = document.getElementById("schoolName");
  if (schoolEl) {
    schoolEl.value = DEFAULT_SCHOOL_NAME;
  }

  const otherEl = document.getElementById("otherInfo");
  if (otherEl) {
    otherEl.value = DEFAULT_OTHER_INFO;
  }
}

function normalizeFirebaseEndpoint(rawUrl) {
  const clean = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!clean) return "";
  if (clean.endsWith(".json")) return clean;
  return `${clean}/driving_exam_students.json`;
}

function buildFirebaseRowItemEndpoint(rowData, fallbackIndex = 0) {
  const endpoint = normalizeFirebaseEndpoint(cloudSyncUrl);
  if (!endpoint) return "";
  const baseUrl = endpoint.replace(/\.json$/, "");
  const safeKey = normalizeCodeKey(rowData && rowData.studentCode).replace(/[^A-Z0-9_-]/g, "") || `ROW_${fallbackIndex}_${Date.now()}`;
  return `${baseUrl}/${safeKey}.json`;
}

function initCloudSyncUI() {
  const urlInput = document.getElementById("cloudSyncUrlInput");
  if (urlInput && cloudSyncUrl) {
    urlInput.value = cloudSyncUrl;
  }
  updateSyncStatusLabel();
}

function formatCurrentClockTime() {
  const now = new Date();
  return now.toTimeString().slice(0, 8);
}

function setConnectionIndicator(state, badgeText) {
  connectionState = state;
  const dotEl = document.getElementById("connectionDot");
  const badgeEl = document.getElementById("connectionBadge");

  if (dotEl) {
    dotEl.classList.remove("online", "connecting", "offline");
    dotEl.classList.add(state);
  }
  if (badgeEl) {
    badgeEl.classList.remove("online", "connecting", "offline");
    badgeEl.classList.add(state);
    badgeEl.textContent = badgeText;
  }
}

function updateSyncStatusLabel(extraNote = "", forcedState = null, forcedBadgeText = null) {
  const summaryEl = document.getElementById("connectionSummaryText");
  const statusEl = document.getElementById("syncStatusText");
  const countLabelEl = document.getElementById("totalStudentsCountLabel");
  const nextCodePreview = computeNextGlobalStudentCode();

  if (countLabelEl) {
    countLabelEl.textContent = `ລາຍຊື່ນັກຮຽນທັງໝົດ: ${rows.length} ຄົນ (ລະຫັດຖັດໄປ: ${nextCodePreview})`;
  }

  if (forcedState) {
    setConnectionIndicator(forcedState, forcedBadgeText || "");
  } else if (!cloudSyncUrl) {
    setConnectionIndicator("connecting", "ໂໝດໃນເຄື່ອງ");
  } else if (connectionState === "online") {
    setConnectionIndicator("online", "ເຊື່ອມຕໍ່ສຳເລັດ");
  } else if (connectionState === "offline") {
    setConnectionIndicator("offline", "ເຊື່ອມຕໍ່ບໍ່ໄດ້");
  } else {
    setConnectionIndicator("connecting", "ກຳລັງເຊື່ອມຕໍ່");
  }

  let modeText = "🟡 ໂໝດໃນເຄື່ອງ (Local)";
  if (cloudSyncUrl) {
    if (connectionState === "online") {
      modeText = "🟢 ເຊື່ອມຕໍ່ສຳເລັດ (Real-time)";
    } else if (connectionState === "offline") {
      modeText = "🔴 ເຊື່ອມຕໍ່ບໍ່ໄດ້ / ອິນເຕີເນັດມີບັນຫາ";
    } else {
      modeText = "🟡 ກຳລັງເຊື່ອມຕໍ່...";
    }
  }

  const timeInfo = lastSyncedAtText ? ` | ເຊື່ອມຕໍ່ລ່າສູດ: ${lastSyncedAtText}` : "";
  const fullText = `${modeText} | ທັງໝົດ: ${rows.length} ຄົນ | ລະຫັດຖັດໄປ: ${nextCodePreview}${timeInfo}${extraNote ? ` (${extraNote})` : ""}`;

  if (summaryEl) {
    summaryEl.textContent = fullText;
  } else if (statusEl) {
    statusEl.textContent = fullText;
  }
}

function saveCloudSyncUrl() {
  const urlInput = document.getElementById("cloudSyncUrlInput");
  const raw = urlInput ? urlInput.value.trim() : "";
  cloudSyncUrl = raw;
  if (raw) {
    localStorage.setItem(CLOUD_URL_STORAGE_KEY, raw);
    connectionState = "connecting";
    updateSyncStatusLabel("ກຳລັງເຊື່ອມຕໍ່...", "connecting", "ກຳລັງເຊື່ອມຕໍ່");
    startCloudSyncLoop();
  } else {
    localStorage.removeItem(CLOUD_URL_STORAGE_KEY);
    connectionState = "connecting";
    updateSyncStatusLabel("ປິດການຊິງຄ໌ອອນລາຍ", "connecting", "ໂໝດໃນເຄື່ອງ");
  }
}

function manualRefreshFromCloud() {
  initFixedFields(false);
  if (!cloudSyncUrl) {
    initStudentCodeField(true);
    rows = sortRowsLatestFirst(rows);
    renderTable();
    updateSyncStatusLabel("ອັບເດດແລ້ວ", "connecting", "ໂໝດໃນເຄື່ອງ");
    return;
  }
  if (isSyncBusy && Date.now() - syncStartedAt > FETCH_TIMEOUT_MS + 1500) {
    isSyncBusy = false;
  }
  updateSyncStatusLabel("ກຳລັງກວດສອບ...", "connecting", "ກຳລັງເຊື່ອມຕໍ່");
  pullRowsFromCloud(true);
}

function startCloudSyncLoop() {
  if (syncTimerId) {
    clearInterval(syncTimerId);
    syncTimerId = null;
  }
  if (watchdogTimerId) {
    clearInterval(watchdogTimerId);
    watchdogTimerId = null;
  }

  if (cloudSyncUrl) {
    pullRowsFromCloud(true);
  }

  watchdogTimerId = setInterval(() => {
    flushPendingTableRenderIfSafe();
    if (isSyncBusy && Date.now() - syncStartedAt > FETCH_TIMEOUT_MS + 2000) {
      isSyncBusy = false;
    }
    if (!syncTimerId) {
      scheduleSyncInterval(connectionState === "offline" ? OFFLINE_RETRY_INTERVAL_MS : SYNC_INTERVAL_MS);
    }
  }, 4000);

  scheduleSyncInterval(connectionState === "offline" ? OFFLINE_RETRY_INTERVAL_MS : SYNC_INTERVAL_MS);
}

function scheduleSyncInterval(intervalMs) {
  if (syncTimerId) {
    clearInterval(syncTimerId);
  }
  syncTimerId = setInterval(() => {
    flushPendingTableRenderIfSafe();
    if (!cloudSyncUrl) return;
    if (isSyncBusy) {
      if (Date.now() - syncStartedAt > FETCH_TIMEOUT_MS + 2000) {
        isSyncBusy = false;
      } else {
        return;
      }
    }
    pullRowsFromCloud(false);
  }, intervalMs);
}

function normalizeCloudRowsPayload(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) {
    return payload.filter(Boolean);
  }
  if (typeof payload === "object") {
    return Object.values(payload).filter((item) => item && typeof item === "object");
  }
  return [];
}

function sortRowsByStudentCode(list) {
  return [...list].sort((a, b) => {
    const pa = parseStudentCodeParts(a.studentCode);
    const pb = parseStudentCodeParts(b.studentCode);
    if (pa && pb && pa.prefix.toUpperCase() === pb.prefix.toUpperCase()) {
      return pa.num - pb.num;
    }
    return String(a.studentCode || "").localeCompare(String(b.studentCode || ""));
  });
}

// จัดเรียงให้รายชื่อที่บันทึกล่าสุดอยู่บนสุดเสมอ
function sortRowsLatestFirst(list) {
  const indexed = (list || []).map((item, origPos) => {
    const ts = Number(item && item.createdAt) || 0;
    const codeParts = parseStudentCodeParts(item && item.studentCode);
    const codeNum = codeParts ? codeParts.num : 0;
    return { item, origPos, ts, codeNum };
  });

  indexed.sort((a, b) => {
    if (a.ts !== b.ts) {
      return b.ts - a.ts;
    }
    if (a.codeNum !== b.codeNum) {
      return b.codeNum - a.codeNum;
    }
    return a.origPos - b.origPos;
  });

  return indexed.map((entry) => entry.item);
}

async function pullRowsFromCloud(forceUpdateInput = false) {
  const endpoint = normalizeFirebaseEndpoint(cloudSyncUrl);
  if (!endpoint) return;

  if (isSyncBusy && Date.now() - syncStartedAt <= FETCH_TIMEOUT_MS + 2000) {
    return;
  }

  if (connectionState !== "online") {
    setConnectionIndicator("connecting", "ກຳລັງເຊື່ອມຕໍ່");
  }

  const prevState = connectionState;
  isSyncBusy = true;
  syncStartedAt = Date.now();
  try {
    const res = await fetchWithTimeout(`${endpoint}?t=${Date.now()}`, { cache: "no-store" }, FETCH_TIMEOUT_MS);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const remoteRows = sortRowsLatestFirst(normalizeCloudRowsPayload(data));

    const prevJson = JSON.stringify(rows);
    const nextJson = JSON.stringify(remoteRows);
    const hasChanged = prevJson !== nextJson;

    rows = remoteRows;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
    } catch (_) {}
    lastSyncedAtText = formatCurrentClockTime();
    connectionState = "online";

    if (forceUpdateInput || !isUserTypingInForm()) {
      pendingTableRender = false;
      renderTable();
    } else if (hasChanged) {
      pendingTableRender = true;
    }

    const codeInput = document.getElementById("studentCode");
    const currentInputVal = codeInput ? codeInput.value.trim() : "";
    const shouldRefreshCode =
      forceUpdateInput ||
      !currentInputVal ||
      isDuplicateStudentCode(currentInputVal);

    if (shouldRefreshCode && (forceUpdateInput || !isUserTypingInForm())) {
      initStudentCodeField(true);
    }

    if (prevState === "offline") {
      scheduleSyncInterval(SYNC_INTERVAL_MS);
    }

    updateSyncStatusLabel(hasChanged ? "ອັບເດດໃໝ່" : "ເຊື່ອມຕໍ່ປົກກະຕິ", "online", "ເຊື່ອມຕໍ່ສຳເລັດ");
  } catch (err) {
    connectionState = "offline";
    if (prevState !== "offline") {
      scheduleSyncInterval(OFFLINE_RETRY_INTERVAL_MS);
    }
    updateSyncStatusLabel(`ເຊື່ອມຕໍ່ຂັດຂ້ອງ (ໃຊ້ຂໍ້ມູນໃນເຄື່ອງຊົ່ວຄາວ): ${err.message}`, "offline", "ເຊື່ອມຕໍ່ບໍ່ໄດ້");
  } finally {
    isSyncBusy = false;
  }
}

async function pushRowToCloud(rowData) {
  const itemEndpoint = buildFirebaseRowItemEndpoint(rowData);
  if (!itemEndpoint) return;

  const res = await fetchWithTimeout(itemEndpoint, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(rowData)
  }, FETCH_TIMEOUT_MS);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  lastSyncedAtText = formatCurrentClockTime();
  connectionState = "online";
  scheduleSyncInterval(SYNC_INTERVAL_MS);
  updateSyncStatusLabel("ບັນທຶກຂຶ້ນຄລາວສຳເລັດ", "online", "ເຊື່ອມຕໍ່ສຳເລັດ");
}

async function deleteRowFromCloud(rowData, fallbackIndex = 0) {
  const endpoint = normalizeFirebaseEndpoint(cloudSyncUrl);
  if (!endpoint) return;

  const baseUrl = endpoint.replace(/\.json$/, "");
  const codeKey = normalizeCodeKey(rowData && rowData.studentCode).replace(/[^A-Z0-9_-]/g, "");

  if (codeKey) {
    const itemEndpoint = `${baseUrl}/${codeKey}.json`;
    const res = await fetchWithTimeout(itemEndpoint, { method: "DELETE" }, FETCH_TIMEOUT_MS);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
  }

  try {
    const listRes = await fetchWithTimeout(`${endpoint}?t=${Date.now()}`, { cache: "no-store" }, FETCH_TIMEOUT_MS);
    if (listRes.ok) {
      const payload = await listRes.json();
      if (payload && typeof payload === "object") {
        const entries = Array.isArray(payload) ? payload.entries() : Object.entries(payload);
        for (const [k, v] of entries) {
          if (!v || typeof v !== "object") continue;
          const sameCode = codeKey && normalizeCodeKey(v.studentCode).replace(/[^A-Z0-9_-]/g, "") === codeKey;
          const samePerson =
            String(v.laoName || "").trim() === String(rowData.laoName || "").trim() &&
            String(v.phone || "").trim() === String(rowData.phone || "").trim() &&
            String(v.studentCode || "").trim() === String(rowData.studentCode || "").trim();
          if (sameCode || samePerson) {
            await fetchWithTimeout(`${baseUrl}/${encodeURIComponent(String(k))}.json`, { method: "DELETE" }, FETCH_TIMEOUT_MS);
          }
        }
      }
    }
  } catch (_) {}

  lastSyncedAtText = formatCurrentClockTime();
  connectionState = "online";
  scheduleSyncInterval(SYNC_INTERVAL_MS);
  updateSyncStatusLabel("ລົບລາຍການອອນລາຍແລ້ວ", "online", "ເຊື່ອມຕໍ່ສຳເລັດ");
}

async function pushRowToGoogleSheet(rowData) {
  const sheetUrl = String(GOOGLE_SHEET_WEB_APP_URL || "").trim();
  if (!sheetUrl) return;

  await fetchWithTimeout(sheetUrl, {
    method: "POST",
    mode: "no-cors",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(rowData)
  }, FETCH_TIMEOUT_MS);
}

async function clearCloudDatabase() {
  const endpoint = normalizeFirebaseEndpoint(cloudSyncUrl);
  if (!endpoint) return;
  const res = await fetchWithTimeout(endpoint, { method: "DELETE" }, FETCH_TIMEOUT_MS);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  lastSyncedAtText = formatCurrentClockTime();
  connectionState = "online";
  updateSyncStatusLabel("ລ້າງຂໍ້ມູນອອນລາຍແລ້ວ", "online", "ເຊື່ອມຕໍ່ສຳເລັດ");
}

function normalizeCodeKey(codeStr) {
  return String(codeStr || "").trim().toUpperCase();
}

function isDuplicateStudentCode(codeStr, ignoreIndex = null) {
  const target = normalizeCodeKey(codeStr);
  if (!target) return false;
  return rows.some((r, idx) => idx !== ignoreIndex && normalizeCodeKey(r.studentCode) === target);
}

// =========================================================================
// ระบบตรวจสอบรายชื่อซ้ำ (ทั้งชื่อและนามสกุลเหมือนกัน) และลบรายชื่อที่ซ้ำกัน
// =========================================================================

function normalizePersonFullNameKey(rawName) {
  return String(rawName || "")
    .replace(/\b(mr\.?|ms\.?|mrs\.?|miss)\b/gi, " ")
    .replace(/(ທ້າວ|ນາງ|ທ\.|ນ\.|ຜູ້ຊາຍ|ຜູ້ຍິງ|ท้าว|นาง|ผู้ชาย|ผู้หญิง)/gi, " ")
    .replace(/[.\-_,/\\()]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function findDuplicatePersonEntry(laoName, enName, ignoreIndex = null) {
  const targetLao = normalizePersonFullNameKey(laoName);
  const targetEn = normalizePersonFullNameKey(enName);

  for (let i = 0; i < rows.length; i++) {
    if (i === ignoreIndex) continue;
    const item = rows[i];
    if (!item) continue;

    const itemLao = normalizePersonFullNameKey(item.laoName);
    const itemEn = normalizePersonFullNameKey(item.enName);

    const sameLao = targetLao && itemLao && targetLao === itemLao;
    const sameEn = targetEn && itemEn && targetEn === itemEn;

    if (sameLao || sameEn) {
      return { index: i, row: item };
    }
  }
  return null;
}

async function removeDuplicateNameRows() {
  if (!rows || rows.length < 2) {
    alert("ບໍ່ພົບລາຍຊື່ທີ່ຊ້ຳກັນໃນຕາຕະລາງ (มีรายชื่อน้อยกว่า 2 รายการ)");
    return;
  }

  // เรียงจากเก่าไปใหม่ชั่วคราวเพื่อให้เก็บรายการที่บันทึกไว้ก่อน (รหัสแรก) และลบตัวที่ซ้ำทีหลัง
  const oldestFirst = [...rows].reverse();
  const seenLao = new Set();
  const seenEn = new Set();
  const keptRows = [];
  const removedRows = [];

  for (const r of oldestFirst) {
    const keyLao = normalizePersonFullNameKey(r && r.laoName);
    const keyEn = normalizePersonFullNameKey(r && r.enName);

    const isDupLao = keyLao && seenLao.has(keyLao);
    const isDupEn = keyEn && seenEn.has(keyEn);

    if (isDupLao || isDupEn) {
      removedRows.push(r);
    } else {
      if (keyLao) seenLao.add(keyLao);
      if (keyEn) seenEn.add(keyEn);
      keptRows.push(r);
    }
  }

  if (removedRows.length === 0) {
    alert("✅ ກວດສອບແລ້ວ ບໍ່ພົບລາຍຊື່ທີ່ຊ້ຳກັນໃນຕາຕະລາງ");
    return;
  }

  const previewList = removedRows
    .slice(0, 10)
    .map((r, i) => `${i + 1}. ${r.studentCode || "-"} - ${r.laoName || r.enName || "-"}`)
    .join("\n");
  const moreText = removedRows.length > 10 ? `\n... ແລະອີກ ${removedRows.length - 10} ລາຍການ` : "";

  const confirmed = confirm(
    `ພົບລາຍຊື່ທີ່ຊ້ຳກັນ (ທັງຊື່ ແລະ ນາມສະກຸນຄືກັນ) ຈຳນວນ ${removedRows.length} ລາຍການ:\n\n${previewList}${moreText}\n\nຕ້ອງການລົບລາຍຊື່ທີ່ຊ້ຳເຫຼົ່ານີ້ອອກ (ເກັບໄວ້ 1 ລາຍການຫຼັກ) ແມ່ນບໍ່?`
  );
  if (!confirmed) return;

  rows = sortRowsLatestFirst(keptRows);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch (_) {}

  pendingTableRender = false;
  renderTable();
  initStudentCodeField(false);

  if (cloudSyncUrl) {
    for (const dupRow of removedRows) {
      try {
        await deleteRowFromCloud(dupRow);
      } catch (_) {}
    }
    try {
      await pullRowsFromCloud(false);
    } catch (_) {}
  }

  alert(`✅ ລົບລາຍຊື່ທີ່ຊ້ຳກັນສຳເລັດແລ້ວ (${removedRows.length} ລາຍການ)`);
}

// =========================================================================

function parseStudentCodeParts(codeStr) {
  const raw = String(codeStr || "").trim();
  const match = raw.match(/^(.*?)(\d+)([^\d]*)$/);
  if (!match) return null;

  return {
    prefix: match[1],
    num: Number(match[2]),
    padLength: match[2].length,
    suffix: match[3]
  };
}

function formatCodeWithParts(parts, numValue) {
  const numText = String(Math.max(0, numValue)).padStart(parts.padLength, "0");
  return `${parts.prefix}${numText}${parts.suffix}`;
}

function computeNextGlobalStudentCode(baseCodeStr = DEFAULT_INITIAL_STUDENT_CODE) {
  const defaultParts = parseStudentCodeParts(baseCodeStr || DEFAULT_INITIAL_STUDENT_CODE);
  if (!defaultParts) return DEFAULT_INITIAL_STUDENT_CODE;

  if (!rows || rows.length === 0) {
    return formatCodeWithParts(defaultParts, defaultParts.num);
  }

  let maxNum = defaultParts.num - 1;
  let activeParts = defaultParts;

  for (const r of rows) {
    const p = parseStudentCodeParts(r.studentCode);
    if (!p) continue;
    if (p.prefix.toUpperCase() === defaultParts.prefix.toUpperCase() && p.num > maxNum) {
      maxNum = p.num;
      activeParts = p;
    }
  }

  let candidateNum = maxNum + 1;
  for (let i = 0; i < 10000; i++) {
    const candidateCode = formatCodeWithParts(activeParts, candidateNum);
    if (!isDuplicateStudentCode(candidateCode)) {
      return candidateCode;
    }
    candidateNum += 1;
  }

  return formatCodeWithParts(activeParts, maxNum + 1);
}

function findNextAvailableStudentCode(baseCodeStr) {
  const globalNext = computeNextGlobalStudentCode(baseCodeStr);
  const parts = parseStudentCodeParts(baseCodeStr || DEFAULT_INITIAL_STUDENT_CODE);
  const globalParts = parseStudentCodeParts(globalNext);

  if (parts && globalParts && parts.prefix.toUpperCase() === globalParts.prefix.toUpperCase()) {
    const startNum = Math.max(parts.num + 1, globalParts.num);
    for (let i = 0; i < 10000; i++) {
      const candidateCode = formatCodeWithParts(globalParts, startNum + i);
      if (!isDuplicateStudentCode(candidateCode)) {
        return candidateCode;
      }
    }
  }

  return globalNext;
}

function initStudentCodeField(forceOverwrite = false) {
  const inputEl = document.getElementById("studentCode");
  if (!inputEl) return;

  const nextFreeCode = computeNextGlobalStudentCode(DEFAULT_INITIAL_STUDENT_CODE);
  if (forceOverwrite || !inputEl.value.trim() || isDuplicateStudentCode(inputEl.value)) {
    inputEl.value = nextFreeCode;
  }
}

function stopVoice() {
  if (activeRecognition) {
    try {
      activeRecognition.abort();
    } catch (_) {}
    activeRecognition = null;
  }
  if (activeButton) {
    activeButton.textContent = activeButton.dataset.origText || "🎤 ເວົ້າລາວ";
    activeButton = null;
  }
  activeInputId = null;
}

// =========================================================================
// ระบบถอดชื่อภาษาลาวเป็นภาษาอังกฤษแบบทางการ / พาสปอร์ต (Official / Passport)
// =========================================================================

const LAO_KARAOKE_DICT = {
  "ໄລດີ": "LAIDI",
  "ໄລ": "LAI",
  "ໄລມອນ": "LAIMOAN",
  "ມອນ": "MOAN",
  "ຮູມ": "HOUM",
  "ຮູ": "HOU",
  "ບຸນຍໍ້": "BOUNYOR",
  "ບຸນຍໍ": "BOUNYOR",
  "ຍໍ້": "YOR",
  "ຍໍ": "YOR",
  "ດວງຍະສອນ": "DOUANGNYASON",
  "ດວງຍະ": "DOUANGNYA",
  "ຍະສອນ": "NYASON",
  "ຍະ": "NYA",
  "ດີ": "DI",
  "ແດນ": "DAEN",
  "ຊຳ": "XAM",
  "ເໜືອ": "NEUA",
  "ເຫນືອ": "NEUA",
  "ໃຕ້": "TAI",
  "ຕາເວັນອອກ": "TAVAN AOK",
  "ຕາເວັນຕົກ": "TAVAN TOK",
  "ກາງ": "KANG",
  "ບຸນ": "BOUN",
  "ທັນ": "THAN",
  "ທະວີ": "THAVY",
  "ທະ": "THA",
  "ວີ": "VI",
  "ຄຳ": "KHAM",
  "ພອນ": "PHON",
  "ແກ້ວ": "KEO",
  "ສຸກ": "SOUK",
  "ສີ": "SY",
  "ວົງ": "VONG",
  "ໄຊ": "XAI",
  "ໄຊຍະ": "XAYA",
  "ໄຊຍະຄຳ": "XAYAKHAM",
  "ໄຊຍະລາ": "XAYALA",
  "ໄຊຍະວົງ": "XAYAVONG",
  "ໄຊຍະສິດ": "XAYASIT",
  "ໄຊຍະເດດ": "XAYADET",
  "ໄຊຍະພອນ": "XAYAPHON",
  "ໄຊຍະລັດ": "XAYALAT",
  "ໄຊຍະສຸກ": "XAYASOUK",
  "ໄຊຍະວົງສາ": "XAYAVONGSA",
  "ໄຊຍະມະນີ": "XAYAMANY",
  "ໄຊຍະບຸນ": "XAYABOUN",
  "ໄຊຍະທອງ": "XAYATHONG",
  "ໄຊຍະສອນ": "XAYASON",
  "ໄຊຍະລິນ": "XAYALIN",
  "ໄຊຍະວັນ": "XAYAVAN",
  "ໄຊຍະດາ": "XAYADA",
  "ໄຊຍະດີ": "XAYADI",
  "ໄຊຍະເພັດ": "XAYAPHET",
  "ໄຊຍະແສງ": "XAYASAENG",
  "ໄຊຍະວິໄລ": "XAYAVILAI",
  "ໄຊຍະພົງ": "XAYAPHONG",
  "ໄຊຍະພັນ": "XAYAPHAN",
  "ໄຊສົມບູນ": "XAISOMBOUN",
  "ໄຊສະຫວາດ": "XAISAVAT",
  "ໄຊສະຫວັນ": "XAISAVAN",
  "ໄຊສັກ": "XAISAK",
  "ໄຊສຸກ": "XAISOUK",
  "ໄຊພອນ": "XAIPHON",
  "ໄຊວົງ": "XAIVONG",
  "ໄຊມະນີ": "XAIMANY",
  "ໄຊບຸນ": "XAIBOUN",
  "ໄຊຄຳ": "XAIKHAM",
  "ໄຊທອງ": "XAITHONG",
  "ໄຊດີ": "XAIDI",
  "ໄຊປະເສີດ": "XAIPRASEUTH",
  "ໄຊວິໄລ": "XAIVILAI",
  "ໄຊອຸດົມ": "XAI OUDOM",
  "ໄຊພົງ": "XAIPHONG",
  "ໄຊພັນ": "XAIPHAN",
  "ໄຊເພັດ": "XAIPHET",
  "ໄຊແສງ": "XAISAENG",
  "ໄຊລັດ": "XAILAT",
  "ໄຊວັນ": "XAIVAN",
  "ພົມ": "PHOM",
  "ພົມມະ": "PHOMMA",
  "ພົມມະຫາ": "PHOMMAHA",
  "ມະຫາ": "MAHA",
  "ຈັນ": "CHAN",
  "ຈັນທະ": "CHANTHA",
  "ກຸນ": "KOUN",
  "ສົມ": "SOM",
  "ໃຈ": "JAI",
  "ລາວ": "LAO",
  "ສີຫາ": "SIHA",
  "ສີວິ": "SIVI",
  "ສີບຸນ": "SIBOUN",
  "ສີສົມ": "SISOM",
  "ສີປະເສີດ": "SIPRASEUTH",
  "ປະເສີດ": "PRASEUTH",
  "ສົມບູນ": "SOMBOUN",
  "ສົມພອນ": "SOMPHON",
  "ສົມໃຈ": "SOMJAI",
  "ສົມສັກ": "SOMSAK",
  "ສົມດີ": "SOMDI",
  "ສົມຈິດ": "SOMCHIT",
  "ສົມຊາຍ": "SOMXAI",
  "ສົມນຶກ": "SOMNEUK",
  "ສົມຫວັງ": "SOMVANG",
  "ສຸວັນ": "SOUVAN",
  "ສຸວັນນີ": "SOUVANNY",
  "ສຸກສະຫວັນ": "SOUK SAVAN",
  "ສະຫວັນ": "SAVAN",
  "ສຸລິ": "SOULI",
  "ສຸລິຍາ": "SOULIYA",
  "ສຸພາ": "SOUPHA",
  "ສຸພາພອນ": "SOUPHAPHON",
  "ສຸດາ": "SOUDA",
  "ສຸດາລັດ": "SOUDALAT",
  "ສຸດາວອນ": "SOUDAVON",
  "ສຸທິດາ": "SOUTHIDA",
  "ສຸມາລີ": "SOUMALY",
  "ສຸກັນຍາ": "SOUKANYA",
  "ສຸຂະ": "SOUKHA",
  "ແສງ": "SAENG",
  "ແສງດາວ": "SAENGDAO",
  "ແສງຈັນ": "SAENGCHAN",
  "ແສງທອງ": "SAENGTHONG",
  "ແສງເພັດ": "SAENGPHET",
  "ແສງມະນີ": "SAENGMANY",
  "ແສງອາລຸນ": "SAENG AROUN",
  "ອາລຸນ": "AROUN",
  "ດາວ": "DAO",
  "ດາວອນ": "DAVON",
  "ດາວວີ": "DAVY",
  "ດາວພອນ": "DAOPHON",
  "ດາວເຮືອງ": "DAOHEUANG",
  "ເຮືອງ": "HEUANG",
  "ທອງ": "THONG",
  "ທອງດີ": "THONGDI",
  "ທອງຄຳ": "THONGKHAM",
  "ທອງພັນ": "THONGPHAN",
  "ທອງສຸກ": "THONGSOUK",
  "ທອງໃສ": "THONGXAI",
  "ທອງລີ": "THONGLY",
  "ທອງວັນ": "THONGVAN",
  "ທອງຫລໍ່": "THONGLOR",
  "ທອງຫຼໍ່": "THONGLOR",
  "ພັນ": "PHAN",
  "ພັນທະ": "PHANTHA",
  "ພັນດາ": "PHANDA",
  "ພັນສີ": "PHANSY",
  "ພູ": "PHOU",
  "ພູທອງ": "PHOUTHONG",
  "ພູມີ": "PHOUMY",
  "ພູວົງ": "PHOUVONG",
  "ພູເງິນ": "PHOUNGEUN",
  "ເງິນ": "NGEUN",
  "ຄຳພັນ": "KHAMPHAN",
  "ຄຳພອນ": "KHAMPHON",
  "ຄຳດີ": "KHAMDI",
  "ຄຳແພງ": "KHAMPHAENG",
  "ແພງ": "PHAENG",
  "ຄຳຫຼ້າ": "KHAMLA",
  "ຄຳຫລ້າ": "KHAMLA",
  "ຄຳໃສ": "KHAMXAI",
  "ຄຳສຸກ": "KHAMSOUK",
  "ຄຳເພັດ": "KHAMPET",
  "ເພັດ": "PHET",
  "ເພັດສະໝອນ": "PHETSAMON",
  "ເພັດດາວອນ": "PHETDAVON",
  "ມະນີ": "MANY",
  "ມະນີວັນ": "MANIVAN",
  "ມະນີຈັນ": "MANICHAN",
  "ມະນີລັດ": "MANILAT",
  "ມະນີສອນ": "MANISON",
  "ວັນ": "VAN",
  "ວັນນາ": "VANNA",
  "ວັນນີ": "VANNY",
  "ວັນໄຊ": "VANXAI",
  "ວັນເພັງ": "VANPHENG",
  "ວັນທອງ": "VANTHONG",
  "ວັນດີ": "VANDI",
  "ລັດ": "LAT",
  "ລັດດາ": "LADDA",
  "ລັດດາວັນ": "LADDAVAN",
  "ລັດສະໝີ": "LATSAMY",
  "ວິໄລ": "VILAI",
  "ວິໄລພອນ": "VILAIPHON",
  "ວິໄລວັນ": "VILAIVAN",
  "ວິໄລສັກ": "VILAISAK",
  "ວິໄລລັກ": "VILAILAK",
  "ວິທູນ": "VITHOUN",
  "ວິທະຍາ": "VITHAYA",
  "ວິລະ": "VILA",
  "ວິລະພົງ": "VILAPHONG",
  "ພົງ": "PHONG",
  "ພົງສະຫວັດ": "PHONGSAVAT",
  "ພົງສັກ": "PHONGSAK",
  "ພົງສິນ": "PHONGSIN",
  "ນິດ": "NIT",
  "ນິດາ": "NIDA",
  "ນິດສອນ": "NITSON",
  "ນົກ": "NOK",
  "ນົກແກ້ວ": "NOKKEO",
  "ນາງ": "NANG",
  "ນ້ອຍ": "NOI",
  "ໃຫຍ່": "YAI",
  "ຫລວງ": "LOUANG",
  "ຫຼວງ": "LOUANG",
  "ເມືອງ": "MEUANG",
  "ບ້ານ": "BAN",
  "ນາ": "NA",
  "ຫນອງ": "NONG",
  "ໜອງ": "NONG",
  "ດອນ": "DON",
  "ປາກ": "PAK",
  "ຫ້ວຍ": "HOUAI",
  "ແກ້ງ": "KAENG",
  "ໂພນ": "PHON",
  "ສີມື": "SIMEU",
  "ສີສະຫວາດ": "SISAVAT",
  "ສິງ": "SING",
  "ສິງທອງ": "SINGTHONG",
  "ສິງຄຳ": "SINGKHAM",
  "ສິງສະຫວັນ": "SINGSAVAN",
  "ອຸດົມ": "OUDOM",
  "ອຸດົມສັກ": "OUDOMSAK",
  "ອຸດົມໄຊ": "OUDOMXAI",
  "ອິນ": "IN",
  "ອິນທາ": "INTHA",
  "ອິນທະວົງ": "INTHAVONG",
  "ອິນປັນ": "INPAN",
  "ອິນສີ": "INSY",
  "ຈັນທະລີ": "CHANTHALY",
  "ຈັນທະວົງ": "CHANTHAVONG",
  "ຈັນທະພອນ": "CHANTHAPHON",
  "ຈັນສຸກ": "CHANSOUK",
  "ຈັນດີ": "CHANDI",
  "ບຸນມີ": "BOUNMY",
  "ບຸນທຳ": "BOUNTHAM",
  "ບຸນມາ": "BOUNMA",
  "ບຸນຍົງ": "BOUNYONG",
  "ບຸນສົມ": "BOUNSOM",
  "ບຸນສີ": "BOUNSY",
  "ບຸນເຮືອງ": "BOUNHEUANG",
  "ບຸນແຝງ": "BOUNPHAENG",
  "ບຸນລ້ຽງ": "BOUNLIANG",
  "ບຸນຊູ": "BOUNSOU",
  "ບຸນຈັນ": "BOUNCHAN",
  "ບຸນເພັງ": "BOUNPHENG",
  "ບຸນກອງ": "BOUNKONG",
  "ກອງ": "KONG",
  "ກອງສີ": "KONGSY",
  "ກອງແກ້ວ": "KONGKEO",
  "ກອງມະນີ": "KONGMANY",
  "ກອງໄຊ": "KONGXAI",
  "ແກ້ວມະນີ": "KEOMANY",
  "ແກ້ວວົງ": "KEOVONG",
  "ແກ້ວປະເສີດ": "KEOPRASEUTH",
  "ແກ້ວສຸພາ": "KEOSOUPHA",
  "ແກ້ວອຸດົມ": "KEO OUDOM",
  "ສຸກສາຄອນ": "SOUK SAKHON",
  "ສາຄອນ": "SAKHON",
  "ພົມມະຈັນ": "PHOMMACHAN",
  "ພົມມະວົງ": "PHOMMAVONG",
  "ພົມມະສອນ": "PHOMMASON",
  "ພົມມະລັດ": "PHOMMALAT",
  "ພົມມະໄຊ": "PHOMMAXAI",
  "ພົມມະສຸກ": "PHOMMASOUK",
  "ຊານໄຊ": "SANXAI",
  "ອັດຕະປື": "ATTAPEU",
  "ໜອງຟ້າໃໝ່": "NONGFA MAI",
  "ຍຽງດາກ": "NIANG DAK",
  "ດາກບ໋ອກ": "DAK BOK",
  "ວັງຕັດນ້ອຍ": "VANGTAT NOI",
  "ວັງຕັດໃຫຍ່": "VANGTAT YAI",
  "ສາມັກຄີ": "SAMAKKHI",
  "ສົມໃຈນຶກ": "SOMJAI NEUK",
  "ສົມປອງ": "SOMPAONG",
  "ສົມພົງ": "SOMPHONG",
  "ສຸກສະຫວັດ": "SOUKSAVAT",
  "ສຸລິວົງ": "SOULIVONG",
  "ສຸວັນນະ": "SOUVANNA",
  "ສຸວັນນະພົງ": "SOUVANNAPHONG",
  "ແສງສຸລິ": "SAENGSOULI",
  "ແສງທະວີ": "SAENGTHAVY",
  "ທະວີສັກ": "THAVISAK",
  "ທະວີພອນ": "THAVIPHON",
  "ພົມມະວິໄລ": "PHOMMAVILAI",
  "ພົມມະແສງ": "PHOMMASAENG",
  "ພົມມະທອງ": "PHOMMATHONG",
  "ຈັນທະສຸກ": "CHANTHASOUK",
  "ຈັນທະມະນີ": "CHANTHAMANY",
  "ຈັນທະສອນ": "CHANTHASON",
  "ບຸນສະຫວັດ": "BOUNSAVAT",
  "ບຸນສົມພອນ": "BOUNSOMPHON",
  "ບຸນທະວີ": "BOUNTHAVY",
  "ວົງສະຫວັດ": "VONGSAVAT",
  "ວົງສັກ": "VONGSAK",
  "ວົງພະຈັນ": "VONGPHACHAN",
  "ສີສະຫວັດ": "SISAVAT",
  "ສີວົງ": "SIVONG",
  "ສີທອງ": "SITHONG",
  "ສີພອນ": "SIPHON",
  "ສີວັນ": "SIVAN",
  "ຄຳວົງ": "KHAMVONG",
  "ຄຳສອນ": "KHAMSON",
  "ຄຳມະນີ": "KHAMMANY",
  "ຄຳທອງ": "KHAMTHONG",
  "ຄຳສີ": "KHAMSY",
  "ດວງ": "DOUANG",
  "ດວງໃຈ": "DOUANGJAI",
  "ດວງພອນ": "DOUANGPHON",
  "ດວງມະນີ": "DOUANGMANY",
  "ດວງຕາ": "DOUANGTA",
  "ດວງສະຫວັນ": "DOUANGSAVAN",
  "ກິດຕິ": "KITTI",
  "ກິດຕິສັກ": "KITTISAK",
  "ສັກ": "SAK",
  "ສັກດາ": "SAKDA",
  "ສອນ": "SON",
  "ສອນໄຊ": "SONXAI",
  "ສອນພອນ": "SONPHON",
  "ສອນມະນີ": "SONMANY",
  "ນວນ": "NOUAN",
  "ນວນຈັນ": "NOUANCHAN",
  "ນວນສີ": "NOUANSY",
  "ບົວ": "BOUA",
  "ບົວພັນ": "BOUAPHAN",
  "ບົວສີ": "BOUASY",
  "ບົວທອງ": "BOUATHONG",
  "ບົວລີ": "BOUALY",
  "ບົວວັນ": "BOUAVAN",
  "ແກ້ວດາວ": "KEODAO",
  "ແກ້ວທອງ": "KEOTHONG",
  "ແກ້ວພອນ": "KEOPHON",
  "ແກ້ວສີ": "KEOSY",
  "ພັນທະວົງ": "PHANTHAVONG",
  "ພັນທະສອນ": "PHANTHASON",
  "ລັດຕະນະ": "RATTANA",
  "ຣັດຕະນະ": "RATTANA",
  "ແກ້ວລັດຕະນະ": "KEORATTANA",
  "ສຸລິລັດ": "SOULILAT",
  "ວິໄລລັດ": "VILAILAT",
  "ອຸ່ນ": "AOUN",
  "ອຸ່ນເຮືອງ": "AOUNHEUANG",
  "ອຸ່ນຄຳ": "AOUNKHAM",
  "ອຸ່ນໃຈ": "AOUNJAI",
  "ເພັດມະນີ": "PHETMANY",
  "ເພັດສຸກ": "PHETSOUK",
  "ເພັດວົງ": "PHETVONG",
  "ເພັດທອງ": "PHETTHONG",
  "ມະໄລ": "MALAI",
  "ມະໄລທອງ": "MALAITHONG",
  "ມະໄລພອນ": "MALAIPHON",
  "ລຳ": "LAM",
  "ລຳພອນ": "LAMPHON",
  "ລຳໃຈ": "LAMJAI",
  "ຫວັດ": "VAT",
  "ສະຫວັດ": "SAVAT",
  "ສົມສະຫວັດ": "SOMSAVAT",
  "ຄຳສະຫວັດ": "KHAMSAVAT",
  "ບົວສະຫວັດ": "BOUASAVAT"
};

const LAO_ONSET_MAP = {
  "ຫນ": "N",
  "ໜ": "N",
  "ຫມ": "M",
  "ໝ": "M",
  "ຫລ": "L",
  "ຫຼ": "L",
  "ຫວ": "V",
  "ຫງ": "NG",
  "ຫຍ": "NY",
  "ຫນ່": "N",
  "ໜ່": "N",
  "ກ": "K",
  "ຂ": "KH",
  "ຄ": "KH",
  "ງ": "NG",
  "ຈ": "CH",
  "ສ": "S",
  "ຊ": "X",
  "ຍ": "NY",
  "ດ": "D",
  "ຕ": "T",
  "ຖ": "TH",
  "ທ": "TH",
  "ນ": "N",
  "ບ": "B",
  "ປ": "P",
  "ຜ": "PH",
  "ຝ": "F",
  "ພ": "PH",
  "ຟ": "F",
  "ມ": "M",
  "ຢ": "Y",
  "ຣ": "R",
  "ລ": "L",
  "ວ": "V",
  "ຫ": "H",
  "ອ": "",
  "ຮ": "H"
};

const LAO_CODA_MAP = {
  "ກ": "K",
  "ຂ": "K",
  "ຄ": "K",
  "ງ": "NG",
  "ຈ": "T",
  "ສ": "T",
  "ຊ": "T",
  "ດ": "T",
  "ຕ": "T",
  "ຖ": "T",
  "ທ": "T",
  "ນ": "N",
  "ບ": "P",
  "ປ": "P",
  "ຜ": "P",
  "ຝ": "P",
  "ພ": "P",
  "ຟ": "P",
  "ມ": "M",
  "ຢ": "I",
  "ຍ": "I",
  "ວ": "O"
};

const LAO_LEADING_VOWELS = new Set(["ເ", "ແ", "ໂ", "ໄ", "ໃ"]);
const LAO_TONE_MARKS = new Set(["່", "້", "໊", "໋"]);
const LAO_DIACRITICS = new Set(["່", "້", "໊", "໋", "໌", "ໆ"]);

function isLaoConsonant(ch) {
  return Boolean(ch && Object.prototype.hasOwnProperty.call(LAO_ONSET_MAP, ch));
}

function cleanLaoWordForRomanization(rawWord) {
  return String(rawWord || "")
    .replace(/[^\u0E80-\u0EFFA-Za-z0-9.]/g, "")
    .trim();
}

function romanizeLaoWordOfficial(rawWord) {
  const word = cleanLaoWordForRomanization(rawWord);
  if (!word) return "";

  if (/^(mr\.?|ms\.?)$/i.test(word)) {
    return word.toUpperCase();
  }

  if (LAO_KARAOKE_DICT[word]) {
    return LAO_KARAOKE_DICT[word].toUpperCase();
  }

  let out = "";
  let i = 0;
  let loopGuard = 0;
  const maxSteps = word.length * 8 + 32;

  while (i < word.length && loopGuard < maxSteps) {
    loopGuard += 1;
    const prevI = i;

    if (LAO_DIACRITICS.has(word[i])) {
      i += 1;
      continue;
    }

    if (/[A-Za-z0-9.]/.test(word[i])) {
      out += word[i].toUpperCase();
      i += 1;
      continue;
    }

    let dictMatch = null;
    for (let len = Math.min(12, word.length - i); len >= 2; len--) {
      const sub = word.slice(i, i + len);
      if (LAO_KARAOKE_DICT[sub]) {
        dictMatch = { val: LAO_KARAOKE_DICT[sub].toUpperCase(), step: len };
        break;
      }
    }
    if (dictMatch) {
      out += dictMatch.val;
      i += dictMatch.step;
      continue;
    }

    let leadVowel = "";
    let idx = i;
    if (LAO_LEADING_VOWELS.has(word[idx])) {
      leadVowel = word[idx];
      idx += 1;
    }

    let onsetConsonant = "";
    let onsetRoman = "";
    const twoChar = word.slice(idx, idx + 2);
    if (twoChar === "ຫນ" || twoChar === "ໜ" || twoChar === "ຫມ" || twoChar === "ໝ" || twoChar === "ຫລ" || twoChar === "ຫຼ" || twoChar === "ຫວ") {
      onsetConsonant = twoChar;
      onsetRoman = LAO_ONSET_MAP[twoChar] || "";
      idx += 2;
    } else if (isLaoConsonant(word[idx])) {
      onsetConsonant = word[idx];
      onsetRoman = LAO_ONSET_MAP[onsetConsonant] || "";
      idx += 1;
    } else {
      i += 1;
      continue;
    }

    let midMarks = "";
    let midGuard = 0;
    while (
      idx < word.length &&
      midGuard < word.length &&
      !isLaoConsonant(word[idx]) &&
      !LAO_LEADING_VOWELS.has(word[idx])
    ) {
      midGuard += 1;
      const ch = word[idx];
      if (!LAO_TONE_MARKS.has(ch) && ch !== "໌" && ch !== "ໆ") {
        midMarks += ch;
      }
      idx += 1;
    }

    let codaRoman = "";
    const hasExplicitVowel = Boolean(leadVowel) || /[າິີຶືຸູົຽັຳະໍ]/.test(midMarks);
    const hasExplicitDiphthongVowel = Boolean(leadVowel) || /[າິີຶືຸູົຽຳະໍ]/.test(midMarks);

    if (idx < word.length && isLaoConsonant(word[idx])) {
      const candCoda = word[idx];
      const nextAfterCand = word[idx + 1] || "";
      const nextAfterTwo = word[idx + 2] || "";

      const nextIsLeadingVowel = LAO_LEADING_VOWELS.has(nextAfterCand);
      const nextIsVowelMark = /[າິີຶືຸູົຽັຳະໍ]/.test(nextAfterCand);
      const nextIsDiacritic = LAO_DIACRITICS.has(nextAfterCand);
      const candIsSemivowelCoda =
        (candCoda === "ວ" || candCoda === "ຍ" || candCoda === "ຢ") &&
        (leadVowel === "ແ" || leadVowel === "ເ" || leadVowel === "ໂ" || /[າິີຶືຸູົຽັ]/.test(midMarks)) &&
        !nextIsVowelMark &&
        !nextIsLeadingVowel &&
        !(candCoda === "ຍ" && /[າິີຶືຸູົຽັຳະໍ]/.test(nextAfterTwo));

      const candIsVowelUa =
        candCoda === "ວ" &&
        !leadVowel &&
        !hasExplicitDiphthongVowel &&
        !nextIsVowelMark &&
        !nextIsLeadingVowel;

      const looksLikeNextSyllableOnset =
        nextIsLeadingVowel ||
        nextIsVowelMark ||
        (nextIsDiacritic && /[າິີຶືຸູົຽັຳະໍ]/.test(word[idx + 2] || "")) ||
        (isLaoConsonant(nextAfterCand) &&
          (/[າິີຶືຸູົຽັຳະໍ]/.test(nextAfterTwo) || LAO_LEADING_VOWELS.has(nextAfterTwo) || nextAfterTwo === "ໍ"));

      const nextHasOwnSyllable =
        isLaoConsonant(nextAfterCand) &&
        (nextAfterCand === "ນ" || nextAfterCand === "ງ" || nextAfterCand === "ມ" || nextAfterCand === "ລ" || nextAfterCand === "ວ" || nextAfterCand === "ສ" || nextAfterCand === "ພ" || nextAfterCand === "ທ" || nextAfterCand === "ຄ" || nextAfterCand === "ບ" || nextAfterCand === "ດ") &&
        (nextAfterTwo !== "" || nextIsVowelMark || nextIsLeadingVowel);

      if (
        Object.prototype.hasOwnProperty.call(LAO_CODA_MAP, candCoda) &&
        !candIsVowelUa &&
        !looksLikeNextSyllableOnset &&
        !nextHasOwnSyllable &&
        (nextAfterCand === "" ||
          nextIsDiacritic ||
          isLaoConsonant(nextAfterCand) ||
          candIsSemivowelCoda)
      ) {
        codaRoman = LAO_CODA_MAP[candCoda];
        idx += 1;
        let diacGuard = 0;
        while (idx < word.length && diacGuard < word.length && LAO_DIACRITICS.has(word[idx])) {
          diacGuard += 1;
          idx += 1;
        }
      } else if (candIsVowelUa) {
        midMarks += "ວ";
        idx += 1;
        let diacGuard = 0;
        while (idx < word.length && diacGuard < word.length && LAO_DIACRITICS.has(word[idx])) {
          diacGuard += 1;
          idx += 1;
        }
      }
    }

    let vowelRoman = "";
    if (leadVowel === "ໄ" || leadVowel === "ໃ") {
      vowelRoman = "AI";
    } else if (leadVowel === "ໂ") {
      vowelRoman = codaRoman === "I" ? "OI" : "O";
    } else if (leadVowel === "ແ") {
      if (midMarks.includes("ວ")) {
        vowelRoman = "AEO";
      } else if (midMarks.includes("ັ")) {
        vowelRoman = "AE";
      } else {
        vowelRoman = "AE";
      }
    } else if (leadVowel === "ເ") {
      if (midMarks.includes("ື") && (midMarks.includes("ອ") || codaRoman === "O")) {
        vowelRoman = "UEA";
      } else if (midMarks.includes("ຶ") && (midMarks.includes("ອ") || codaRoman === "O")) {
        vowelRoman = "UEA";
      } else if (midMarks.includes("ື")) {
        vowelRoman = "UE";
      } else if (midMarks.includes("ົ")) {
        vowelRoman = "OE";
      } else if (midMarks.includes("ັ") && codaRoman === "N") {
        vowelRoman = "EN";
      } else if (midMarks.includes("ັ") && codaRoman === "K") {
        vowelRoman = "ET";
      } else if (midMarks.includes("ັ")) {
        vowelRoman = "E";
      } else if (codaRoman === "O") {
        vowelRoman = "AO";
      } else {
        vowelRoman = "E";
      }
    } else {
      if (midMarks.includes("ຳ")) {
        vowelRoman = "AM";
      } else if (midMarks.includes("ຽ")) {
        vowelRoman = "IA";
      } else if (midMarks.includes("ື") && (midMarks.includes("ອ") || codaRoman === "O")) {
        vowelRoman = "UEA";
      } else if (midMarks.includes("ຶ") && (midMarks.includes("ອ") || codaRoman === "O")) {
        vowelRoman = "UEA";
      } else if (midMarks.includes("ື") || midMarks.includes("ຶ")) {
        vowelRoman = "UE";
      } else if (midMarks.includes("ວ") || midMarks.includes("ົວ")) {
        vowelRoman = "UA";
      } else if (midMarks.includes("ູ") || midMarks.includes("ຸ")) {
        vowelRoman = "OU";
      } else if (midMarks.includes("ົ")) {
        vowelRoman = "O";
      } else if (midMarks.includes("ໍ")) {
        vowelRoman = "OR";
      } else if (midMarks.includes("າ") || midMarks.includes("ະ")) {
        vowelRoman = codaRoman === "I" ? "AI" : "A";
      } else if (midMarks.includes("ີ") || midMarks.includes("ິ")) {
        vowelRoman = "I";
      } else if (midMarks.includes("ັ")) {
        vowelRoman = codaRoman ? "A" : "AN";
      } else if (!hasExplicitVowel && codaRoman) {
        vowelRoman = codaRoman === "N" && onsetRoman === "PH" ? "O" : "A";
      } else if (!hasExplicitVowel && !codaRoman) {
        vowelRoman = "O";
      }
    }

    let finalCoda = codaRoman;
    if (finalCoda && vowelRoman.endsWith(finalCoda) && vowelRoman.length >= 2) {
      finalCoda = "";
    }
    if (finalCoda === "I" && vowelRoman.endsWith("AI")) {
      finalCoda = "";
    }
    if (finalCoda === "O" && (vowelRoman.endsWith("O") || vowelRoman.endsWith("OU") || vowelRoman.endsWith("AO"))) {
      finalCoda = "";
    }

    out += `${onsetRoman}${vowelRoman}${finalCoda}`;
    i = idx > prevI ? idx : prevI + 1;
  }

  return out.replace(/\s+/g, " ").trim().toUpperCase();
}

function laoToKaraokeRawUpper(laoText) {
  const cleaned = String(laoText || "").trim();
  if (!cleaned) return "";

  if (LAO_KARAOKE_DICT[cleaned]) {
    return LAO_KARAOKE_DICT[cleaned].toUpperCase();
  }

  const words = cleaned.split(/\s+/);
  const convertedWords = words.map((word) => romanizeLaoWordOfficial(word)).filter(Boolean);

  return convertedWords
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function toTitleCaseWord(word) {
  const w = String(word || "").trim();
  if (!w) return "";
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}

function formatKaraokeNameByRule(text, forcedPrefix = null) {
  let upper = laoToKaraokeRawUpper(text);
  if (!upper) {
    return forcedPrefix ? `${forcedPrefix} ` : "";
  }

  let prefix = null;
  const prefixMatch = upper.match(/^(MR\.|MS\.)(?:\s+|$)/i);
  if (prefixMatch) {
    prefix = prefixMatch[1].toLowerCase() === "mr." ? "Mr." : "Ms.";
    upper = upper.replace(/^(MR\.|MS\.)(?:\s+|$)/i, "").trim();
  }

  upper = upper.replace(/\b(MR\.|MS\.)\b/gi, " ").replace(/\s+/g, " ").trim();

  const finalPrefix = forcedPrefix || prefix;
  const nameTokens = upper ? upper.split(/\s+/).filter(Boolean) : [];

  if (nameTokens.length === 0) {
    return finalPrefix ? `${finalPrefix} ` : "";
  }

  const firstName = toTitleCaseWord(nameTokens[0]);
  const lastNames = nameTokens.slice(1).map((t) => t.toUpperCase());

  const parts = [];
  if (finalPrefix) parts.push(finalPrefix);
  parts.push(firstName);
  if (lastNames.length > 0) parts.push(lastNames.join(" "));

  return parts.join(" ");
}

// =========================================================================
// ระบบแก้ไขทุกรายการของแถว (Edit Full Row Modal)
// =========================================================================

function buildOfficialEnglishNameFromLao(laoText) {
  const cleanLao = formatLaoNameSpacing(laoText);
  if (!cleanLao) return "";
  const detectedPrefix = detectTitlePrefix(cleanLao);
  const namePartRaw = stripTitleWords(cleanLao);
  return formatKaraokeNameByRule(namePartRaw, detectedPrefix);
}

function openEditNameModal(rowIndex) {
  if (typeof rowIndex !== "number" || rowIndex < 0 || rowIndex >= rows.length) return;
  stopVoice();
  const target = rows[rowIndex];
  editingRowIndex = rowIndex;
  editEnNameManualOverride = false;

  const modalEl = document.getElementById("editNameModal");
  const subEl = document.getElementById("editNameModalSubtitle");

  if (subEl) {
    subEl.textContent = `ລຳດັບທີ່ ${rowIndex + 1} | ລະຫັດນັກຮຽນ: ${target.studentCode || "-"}`;
  }

  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val ?? "";
  };

  setVal("editExamDateInput", target.examDate || DEFAULT_EXAM_DATE);
  setVal("editStudentCodeInput", target.studentCode || "");
  setVal("editLaoNameInput", target.laoName || "");
  setVal("editEnNameInput", target.enName || buildOfficialEnglishNameFromLao(target.laoName || ""));
  setVal("editBirthDateInput", target.birthDate || "");
  setVal("editBirthVillageInput", target.birthVillage || DEFAULT_BIRTH_VILLAGE);
  setVal("editDistrictInput", target.district || DEFAULT_DISTRICT);
  setVal("editProvinceInput", target.province || DEFAULT_PROVINCE);
  setVal("editNationalityInput", target.nationality || DEFAULT_NATIONALITY);
  setVal("editOccupationInput", target.occupation || DEFAULT_OCCUPATION);
  setVal("editBatchSetInput", target.batchSet || DEFAULT_BATCH_SET);
  setVal("editPhoneInput", target.phone || "");
  setVal("editLicenseTypeInput", target.licenseType || DEFAULT_LICENSE_TYPE);
  setVal("editSchoolNameInput", target.schoolName || DEFAULT_SCHOOL_NAME);
  setVal("editOtherInfoInput", target.otherInfo || DEFAULT_OTHER_INFO);

  if (modalEl) {
    modalEl.classList.add("open");
  }
  const laoInp = document.getElementById("editLaoNameInput");
  if (laoInp) {
    laoInp.focus();
  }
}

function closeEditNameModal() {
  if (editLaoSyncTimerId) {
    clearTimeout(editLaoSyncTimerId);
    editLaoSyncTimerId = null;
  }
  editingRowIndex = null;
  editEnNameManualOverride = false;
  const modalEl = document.getElementById("editNameModal");
  if (modalEl) {
    modalEl.classList.remove("open");
  }
  flushPendingTableRenderIfSafe();
}

function handleEditModalBackdropClick(event) {
  if (event && event.target && event.target.id === "editNameModal") {
    closeEditNameModal();
  }
}

function reRomanizeEditName() {
  const laoInp = document.getElementById("editLaoNameInput");
  const enInp = document.getElementById("editEnNameInput");
  if (!laoInp || !enInp) return;
  laoInp.value = formatLaoNameSpacing(laoInp.value);
  editEnNameManualOverride = false;
  enInp.value = buildOfficialEnglishNameFromLao(laoInp.value);
  enInp.focus();
}

function bindEditNameModalEvents() {
  const laoInp = document.getElementById("editLaoNameInput");
  const enInp = document.getElementById("editEnNameInput");
  const examInp = document.getElementById("editExamDateInput");
  const birthInp = document.getElementById("editBirthDateInput");

  let isEditComposing = false;

  const scheduleEditEnSync = () => {
    if (!laoInp) return;
    if (editLaoSyncTimerId) {
      clearTimeout(editLaoSyncTimerId);
    }
    editLaoSyncTimerId = setTimeout(() => {
      editLaoSyncTimerId = null;
      if (isEditComposing) return;
      if (!editEnNameManualOverride && enInp) {
        try {
          const nextEn = buildOfficialEnglishNameFromLao(laoInp.value);
          if (enInp.value !== nextEn) {
            enInp.value = nextEn;
          }
        } catch (_) {}
      }
    }, 120);
  };

  if (laoInp) {
    laoInp.addEventListener("compositionstart", () => {
      isEditComposing = true;
    });

    laoInp.addEventListener("compositionend", () => {
      isEditComposing = false;
      scheduleEditEnSync();
    });

    laoInp.addEventListener("input", (e) => {
      if ((e && e.isComposing) || isEditComposing) return;
      scheduleEditEnSync();
    });

    laoInp.addEventListener("blur", () => {
      isEditComposing = false;
      if (editLaoSyncTimerId) {
        clearTimeout(editLaoSyncTimerId);
        editLaoSyncTimerId = null;
      }
      laoInp.value = formatLaoNameSpacing(laoInp.value);
      if (!editEnNameManualOverride && enInp) {
        try {
          enInp.value = buildOfficialEnglishNameFromLao(laoInp.value);
        } catch (_) {}
      }
      flushPendingTableRenderIfSafe();
    });
  }

  if (enInp) {
    enInp.addEventListener("input", () => {
      editEnNameManualOverride = true;
    });
  }

  if (examInp) {
    examInp.addEventListener("blur", () => {
      if (examInp.value.trim()) {
        examInp.value = formatDateWithSlash(examInp.value);
      }
    });
  }

  if (birthInp) {
    birthInp.addEventListener("blur", () => {
      if (birthInp.value.trim()) {
        birthInp.value = formatDateWithSlash(birthInp.value);
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && editingRowIndex !== null) {
      closeEditNameModal();
    }
  });
}

async function saveEditedNameRow() {
  if (typeof editingRowIndex !== "number" || editingRowIndex < 0 || editingRowIndex >= rows.length) {
    closeEditNameModal();
    return;
  }

  const getEditVal = (id) => {
    const el = document.getElementById(id);
    return el ? String(el.value ?? "").trim() : "";
  };

  const nextExamDate = formatDateWithSlash(getEditVal("editExamDateInput"));
  const nextStudentCode = getEditVal("editStudentCodeInput");
  const nextLaoName = formatLaoNameSpacing(getEditVal("editLaoNameInput"));
  let nextEnName = String(getEditVal("editEnNameInput")).replace(/\s+/g, " ").trim();
  const nextBirthDate = formatDateWithSlash(getEditVal("editBirthDateInput"));
  const nextBirthVillage = getEditVal("editBirthVillageInput");
  const nextDistrict = getEditVal("editDistrictInput");
  const nextProvince = getEditVal("editProvinceInput");
  const nextNationality = getEditVal("editNationalityInput");
  const nextOccupation = getEditVal("editOccupationInput");
  const nextBatchSet = getEditVal("editBatchSetInput");
  const nextPhone = getEditVal("editPhoneInput");
  const nextLicenseType = getEditVal("editLicenseTypeInput");
  const nextSchoolName = getEditVal("editSchoolNameInput") || DEFAULT_SCHOOL_NAME;
  const nextOtherInfo = getEditVal("editOtherInfoInput") || DEFAULT_OTHER_INFO;

  if (!nextLaoName) {
    alert("กรุณากรอกชื่อภาษาลาวด้วยครับ");
    const laoInp = document.getElementById("editLaoNameInput");
    if (laoInp) laoInp.focus();
    return;
  }

  if (nextStudentCode && isDuplicateStudentCode(nextStudentCode, editingRowIndex)) {
    alert(`รหัสนักเรียน "${nextStudentCode}" มีอยู่ในรายการอื่นแล้วครับ กรุณาใช้รหัสอื่นที่ไม่ซ้ำกัน`);
    const codeInp = document.getElementById("editStudentCodeInput");
    if (codeInp) {
      codeInp.focus();
      codeInp.select();
    }
    return;
  }

  if (!nextEnName) {
    nextEnName = buildOfficialEnglishNameFromLao(nextLaoName);
  } else if (!editEnNameManualOverride) {
    nextEnName = buildOfficialEnglishNameFromLao(nextLaoName);
  }

  // เช็กชื่อ-นามสกุลซ้ำกับรายการอื่น (ไม่ให้เซฟทับชื่อที่มีอยู่แล้ว)
  const dupPerson = findDuplicatePersonEntry(nextLaoName, nextEnName, editingRowIndex);
  if (dupPerson) {
    const existingCode = dupPerson.row.studentCode || "-";
    const existingName = dupPerson.row.laoName || dupPerson.row.enName || nextLaoName;
    alert(
      `⚠️ ท่านมีรายชื่อนี้แล้ว ทั้งชื่อและนามสกุลเหมือนกัน!\n\n` +
      `รายชื่อที่มีอยู่แล้ว: ${existingName}\n` +
      `รหัสนักเรียนเดิม: ${existingCode}\n\n` +
      `ระบบไม่อนุญาตให้บันทึกซ้ำครับ`
    );
    const laoInp = document.getElementById("editLaoNameInput");
    if (laoInp) {
      laoInp.focus();
      laoInp.select();
    }
    return;
  }

  const oldRow = { ...rows[editingRowIndex] };
  const updatedRow = {
    ...oldRow,
    createdAt: Number(oldRow.createdAt) || Date.now(),
    examDate: nextExamDate,
    studentCode: nextStudentCode,
    laoName: nextLaoName,
    enName: nextEnName,
    birthDate: nextBirthDate,
    birthVillage: nextBirthVillage,
    district: nextDistrict,
    province: nextProvince,
    nationality: nextNationality,
    occupation: nextOccupation,
    batchSet: nextBatchSet,
    phone: nextPhone,
    licenseType: nextLicenseType,
    schoolName: nextSchoolName,
    otherInfo: nextOtherInfo
  };

  rows[editingRowIndex] = updatedRow;
  rows = sortRowsLatestFirst(rows);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch (_) {}

  pendingTableRender = false;
  renderTable();
  initStudentCodeField(false);
  closeEditNameModal();

  if (cloudSyncUrl) {
    try {
      const oldKey = normalizeCodeKey(oldRow.studentCode).replace(/[^A-Z0-9_-]/g, "");
      const newKey = normalizeCodeKey(updatedRow.studentCode).replace(/[^A-Z0-9_-]/g, "");
      if (oldKey && newKey && oldKey !== newKey) {
        const endpoint = normalizeFirebaseEndpoint(cloudSyncUrl);
        const baseUrl = endpoint.replace(/\.json$/, "");
        await fetchWithTimeout(`${baseUrl}/${oldKey}.json`, { method: "DELETE" }, FETCH_TIMEOUT_MS).catch(() => {});
      }
      await pushRowToCloud(updatedRow);
    } catch (err) {
      connectionState = "offline";
      scheduleSyncInterval(OFFLINE_RETRY_INTERVAL_MS);
      updateSyncStatusLabel(`ແກ້ໄຂໃນເຄື່ອງແລ້ວ (ອອນລາຍຂັດຂ້ອງ: ${err.message})`, "offline", "ເຊື່ອມຕໍ່ບໍ່ໄດ້");
    }
  }
}

// =========================================================================

function wordsToNumberDigits(text) {
  let s = String(text || "").trim().toLowerCase();
  if (!s) return "";

  const thaiDigits = "๐๑๒๓๔๕๖๗๘๙";
  s = s.replace(/[๐-๙]/g, (d) => String(thaiDigits.indexOf(d)));

  const replacements = [
    [/ສອງພັນ/g, "2000 "],
    [/ຫນຶ່ງພັນ/g, "1000 "],
    [/หนึ่งพัน/g, "1000 "],
    [/สองพัน/g, "2000 "],
    [/ຊາວເອັດ|ຊາວໜຶ່ງ/g, "21 "],
    [/ยี่สิบเอ็ด/g, "21 "],
    [/ຊາວ/g, "20 "],
    [/ยี่สิบ/g, "20 "],
    [/ສາມສິບ/g, "30 "],
    [/สามสิบ/g, "30 "],
    [/ສິບເອັດ/g, "11 "],
    [/สิบเอ็ด/g, "11 "],
    [/ສິບສອງ/g, "12 "],
    [/สิบสอง/g, "12 "],
    [/ສິບ/g, "10 "],
    [/สิบ/g, "10 "],
    [/ຮ້ອຍ/g, "00 "],
    [/ร้อย/g, "00 "],
    [/ສູນ|ศูนย์|zero/g, "0 "],
    [/ໜຶ່ງ|ຫນຶ່ງ|หนึ่ง|one/g, "1 "],
    [/ສອງ|สอง|two/g, "2 "],
    [/ສາມ|สาม|three/g, "3 "],
    [/ສີ່|สี่|four/g, "4 "],
    [/ຫ້າ|ห้า|five/g, "5 "],
    [/ຫົກ|หก|six/g, "6 "],
    [/ເຈັດ|เจ็ด|seven/g, "7 "],
    [/ແປດ|แปด|eight/g, "8 "],
    [/ເກົ້າ|เก้า|nine/g, "9 "]
  ];

  for (const [pattern, val] of replacements) {
    s = s.replace(pattern, val);
  }

  return s;
}

function extractDateSegments(rawText) {
  const converted = wordsToNumberDigits(rawText)
    .replace(/[\/\-.,\\]+/g, " ")
    .replace(/[^0-9\s]/g, " ")
    .trim();

  if (!converted) return [];

  const tokens = converted.split(/\s+/).filter(Boolean);
  const segments = [];

  for (const tok of tokens) {
    if (/^\d{8}$/.test(tok)) {
      segments.push(tok.slice(0, 2), tok.slice(2, 4), tok.slice(4, 8));
    } else if (/^\d{6}$/.test(tok)) {
      segments.push(tok.slice(0, 2), tok.slice(2, 4), `20${tok.slice(4, 6)}`);
    } else {
      segments.push(tok);
    }
  }

  return segments;
}

function pad2(numStr) {
  const clean = String(numStr || "").replace(/\D/g, "");
  if (!clean) return "";
  return clean.length === 1 ? `0${clean}` : clean.slice(0, 2);
}

function normalizeYear(yearStr) {
  const clean = String(yearStr || "").replace(/\D/g, "");
  if (!clean) return "";
  if (clean.length === 2) {
    const n = Number(clean);
    return n >= 50 ? `25${clean}` : `20${clean}`;
  }
  return clean.slice(0, 4);
}

function formatDateWithSlash(text) {
  const segs = extractDateSegments(text);
  if (segs.length === 0) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  if (segs.length === 1) {
    return segs[0].length <= 2 ? pad2(segs[0]) : segs[0];
  }

  if (segs.length === 2) {
    return `${pad2(segs[0])}/${pad2(segs[1])}`;
  }

  const day = pad2(segs[0]);
  const month = pad2(segs[1]);
  const year = normalizeYear(segs[2]);
  const rest = segs.slice(3).map((x) => x.trim()).filter(Boolean);

  const base = year ? `${day}/${month}/${year}` : `${day}/${month}`;
  return rest.length > 0 ? `${base}/${rest.join("/")}` : base;
}

function formatLaoNameSpacingWhileTyping(text) {
  let s = String(text || "").replace(/\s+/g, " ");
  if (!s) return "";

  s = s.replace(/^(ท้าว|นาง|ທ້າວ|ນາງ)(?=\S)/g, "$1 ");
  s = s.replace(/^(ທ\.|ນ\.)(?=\S)/g, "$1 ");
  s = s.replace(/(\s|^)(ท้าว|นาง|ທ້າວ|ນາງ)(?=[^\s])/g, "$1$2 ");

  return s.replace(/\s+/g, " ");
}

function formatLaoNameSpacing(text) {
  return formatLaoNameSpacingWhileTyping(text).trim();
}

function bindLaoNameAutoSpacing() {
  const laoEl = document.getElementById("laoName");
  if (!laoEl) return;

  let isLaoComposing = false;

  const scheduleMainEnSync = () => {
    if (laoSyncTimerId) {
      clearTimeout(laoSyncTimerId);
    }
    laoSyncTimerId = setTimeout(() => {
      laoSyncTimerId = null;
      if (isLaoComposing) return;
      try {
        syncEnglishNameFromLaoInput(laoEl.value);
      } catch (_) {}
    }, 120);
  };

  laoEl.addEventListener("compositionstart", () => {
    isLaoComposing = true;
  });

  laoEl.addEventListener("compositionend", () => {
    isLaoComposing = false;
    scheduleMainEnSync();
  });

  laoEl.addEventListener("input", (e) => {
    if ((e && e.isComposing) || isLaoComposing) return;
    scheduleMainEnSync();
  });

  laoEl.addEventListener("blur", () => {
    isLaoComposing = false;
    if (laoSyncTimerId) {
      clearTimeout(laoSyncTimerId);
      laoSyncTimerId = null;
    }
    const trimmed = formatLaoNameSpacing(laoEl.value);
    if (trimmed !== laoEl.value) {
      laoEl.value = trimmed;
    }
    try {
      syncEnglishNameFromLaoInput(laoEl.value);
    } catch (_) {}
    flushPendingTableRenderIfSafe();
  });
}

function detectTitlePrefix(rawText) {
  const s = String(rawText || "").trim().toLowerCase();
  if (!s) return null;

  const malePatterns = [
    /^ท้าว\b/,
    /^ผู้ชาย\b/,
    /^มิสเตอร์\b/,
    /^mr\.?\b/,
    /ທ້າວ/i,
    /ຜູ້ຊາຍ/i
  ];
  if (malePatterns.some((re) => re.test(s))) {
    return "Mr.";
  }

  const femalePatterns = [
    /^นาง\b/,
    /^ผู้หญิง\b/,
    /^มิส\b/,
    /^ms\.?\b/,
    /ນາງ/i,
    /ຜູ້ຍິງ/i
  ];
  if (femalePatterns.some((re) => re.test(s))) {
    return "Ms.";
  }

  return null;
}

function stripTitleWords(rawText) {
  return String(rawText || "")
    .replace(/\b(mr\.?|ms\.?|mrs\.?|miss)\b/gi, " ")
    .replace(/(ท้าว|นาง|ผู้ชาย|ผู้หญิง|มิสเตอร์|มิส|ທ້າວ|ນາງ|ຜູ້ຊາຍ|ຜູ້ຍິງ)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isDateField(inputId) {
  return inputId === "examDate" || inputId === "birthDate";
}

function applyKaraokeToElement(el, newPart, options = {}) {
  if (!el) return;
  const {
    elapsed = Infinity,
    startedNewSession = false,
    resetExisting = false
  } = options;

  const detectedPrefix = detectTitlePrefix(newPart);
  const namePartRaw = stripTitleWords(newPart);
  const convertedPart = laoToKaraokeRawUpper(namePartRaw);
  const currentUpper = resetExisting ? "" : laoToKaraokeRawUpper(el.value);

  if (!currentUpper) {
    el.value = formatKaraokeNameByRule(convertedPart, detectedPrefix);
    return;
  }

  const shouldInsertSpace = startedNewSession || elapsed >= PAUSE_GAP_MS;
  const mergedUpper = convertedPart
    ? (shouldInsertSpace ? `${currentUpper} ${convertedPart}` : `${currentUpper}${convertedPart}`)
    : currentUpper;

  el.value = formatKaraokeNameByRule(mergedUpper, detectedPrefix);
}

function syncEnglishNameFromLaoInput(laoText, meta = {}) {
  const enEl = document.getElementById("enName");
  if (!enEl) return;

  const cleanLao = formatLaoNameSpacing(laoText);
  if (!cleanLao) {
    if (enEl.value !== "") {
      enEl.value = "";
    }
    return;
  }

  const detectedPrefix = detectTitlePrefix(cleanLao);
  const namePartRaw = stripTitleWords(cleanLao);
  const nextVal = formatKaraokeNameByRule(namePartRaw, detectedPrefix);
  if (enEl.value !== nextVal) {
    enEl.value = nextVal;
  }
}

function appendTranscriptWithPause(el, newPart, isKaraoke) {
  if (!el) return;
  const now = Date.now();
  const inputId = el.id;
  const prevTime = lastResultTimeByInput[inputId] || 0;
  const elapsed = prevTime > 0 ? now - prevTime : Infinity;
  const startedNewSession = Boolean(isNewSessionByInput[inputId]);

  lastResultTimeByInput[inputId] = now;
  isNewSessionByInput[inputId] = false;

  if (isDateField(inputId)) {
    const currentSegs = extractDateSegments(el.value);
    const incomingSegs = extractDateSegments(newPart);
    const mergedRaw = [...currentSegs, ...incomingSegs].join(" ");
    el.value = formatDateWithSlash(mergedRaw);
    return;
  }

  if (isKaraoke) {
    applyKaraokeToElement(el, newPart, { elapsed, startedNewSession });
    return;
  }

  const currentVal = formatLaoNameSpacing(el.value);
  const cleanPart = formatLaoNameSpacing(newPart);
  if (!cleanPart) return;

  if (!currentVal) {
    el.value = cleanPart;
  } else {
    const shouldInsertSpace = startedNewSession || elapsed >= PAUSE_GAP_MS;
    const combined = shouldInsertSpace ? `${currentVal} ${cleanPart}` : `${currentVal}${cleanPart}`;
    el.value = formatLaoNameSpacing(combined);
  }

  if (inputId === "laoName") {
    syncEnglishNameFromLaoInput(el.value);
  }
}

function startVoice(inputId, btnEl) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    alert("เบราว์เซอร์นี้ไม่รองรับ Web Speech API แนะนำให้เปิดด้วย Google Chrome ครับ");
    return;
  }

  if (activeButton === btnEl) {
    stopVoice();
    return;
  }

  stopVoice();

  const isNameEnglishKaraoke = inputId === "enName";
  const recognition = new SpeechRecognition();
  recognition.lang = "lo-LA";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  activeRecognition = recognition;
  activeButton = btnEl;
  activeInputId = inputId;
  isNewSessionByInput[inputId] = true;

  if (btnEl && !btnEl.dataset.origText) {
    btnEl.dataset.origText = btnEl.textContent;
  }
  if (btnEl) {
    btnEl.textContent = "🛑 ກຳລັງຟັງ... (ກົດຢຸດ)";
  }

  recognition.onresult = (event) => {
    const rawTranscript = event.results[0][0].transcript;
    const el = document.getElementById(inputId);
    appendTranscriptWithPause(el, rawTranscript, isNameEnglishKaraoke);
  };

  recognition.onerror = (e) => {
    if (e.error !== "aborted") {
      alert("เกิดข้อผิดพลาดในการรับเสียง: " + e.error);
    }
  };

  recognition.onend = () => {
    if (activeRecognition === recognition) {
      activeRecognition = null;
    }
    if (activeButton === btnEl && btnEl) {
      btnEl.textContent = btnEl.dataset.origText || "🎤 ເວົ້າລາວ";
      activeButton = null;
    }
    if (activeInputId === inputId) {
      activeInputId = null;
    }
  };

  try {
    recognition.start();
  } catch (err) {
    stopVoice();
    alert("ไม่สามารถเริ่มรับเสียงได้: " + err.message);
  }
}

function getFormValues() {
  return {
    createdAt: Date.now(),
    examDate: formatDateWithSlash(document.getElementById("examDate").value),
    studentCode: document.getElementById("studentCode").value.trim(),
    laoName: formatLaoNameSpacing(document.getElementById("laoName").value),
    enName: formatKaraokeNameByRule(document.getElementById("enName").value),
    birthDate: formatDateWithSlash(document.getElementById("birthDate").value),
    birthVillage: document.getElementById("birthVillage").value.trim(),
    district: document.getElementById("district").value.trim(),
    province: document.getElementById("province").value.trim(),
    nationality: document.getElementById("nationality").value.trim(),
    occupation: document.getElementById("occupation").value,
    batchSet: document.getElementById("batchSet").value,
    phone: document.getElementById("phone").value.trim(),
    licenseType: document.getElementById("licenseType").value,
    schoolName: DEFAULT_SCHOOL_NAME,
    otherInfo: DEFAULT_OTHER_INFO
  };
}

function resetForm(nextCodeForNewRow) {
  document.getElementById("examDate").value = DEFAULT_EXAM_DATE;
  document.getElementById("studentCode").value = nextCodeForNewRow || "";
  document.getElementById("laoName").value = "";
  document.getElementById("enName").value = "";
  document.getElementById("birthDate").value = "";
  document.getElementById("birthVillage").value = DEFAULT_BIRTH_VILLAGE;
  document.getElementById("district").value = DEFAULT_DISTRICT;
  document.getElementById("province").value = DEFAULT_PROVINCE;
  document.getElementById("nationality").value = DEFAULT_NATIONALITY;
  document.getElementById("occupation").value = DEFAULT_OCCUPATION;
  document.getElementById("batchSet").value = DEFAULT_BATCH_SET;
  document.getElementById("phone").value = "";
  document.getElementById("licenseType").value = DEFAULT_LICENSE_TYPE;
  document.getElementById("schoolName").value = DEFAULT_SCHOOL_NAME;
  document.getElementById("otherInfo").value = DEFAULT_OTHER_INFO;
  lastResultTimeByInput = {};
  isNewSessionByInput = {};
  document.getElementById("laoName").focus();
}

async function addRow() {
  stopVoice();
  if (laoSyncTimerId) {
    clearTimeout(laoSyncTimerId);
    laoSyncTimerId = null;
  }
  const laoEl = document.getElementById("laoName");
  if (laoEl && laoEl.value.trim()) {
    syncEnglishNameFromLaoInput(laoEl.value);
  }

  const data = getFormValues();

  const missingFields = validateRequiredFormFields(data);
  if (missingFields.length > 0) {
    const missingLines = missingFields.map((f, i) => `${i + 1}. ${f.label}`).join("\n");
    alert(`ไม่สามารถบันทึกได้ครับ กรุณากรอกข้อมูลให้ครบทุกช่องก่อน\n\nช่องที่ยังว่างอยู่ (${missingFields.length} ช่อง):\n${missingLines}`);
    const firstEl = document.getElementById(missingFields[0].inputId);
    if (firstEl) {
      firstEl.focus();
      if (typeof firstEl.scrollIntoView === "function") {
        firstEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
    return;
  }

  if (cloudSyncUrl && connectionState !== "offline") {
    try {
      await pullRowsFromCloud(false);
    } catch (_) {}
  }

  // ตรวจสอบชื่อและนามสกุลซ้ำก่อนบันทึก (ทั้งภาษาลาวและอังกฤษ)
  const dupPerson = findDuplicatePersonEntry(data.laoName, data.enName);
  if (dupPerson) {
    const existingCode = dupPerson.row.studentCode || "-";
    const existingName = dupPerson.row.laoName || dupPerson.row.enName || data.laoName;
    alert(
      `⚠️ ท่านมีรายชื่อนี้แล้ว ทั้งชื่อและนามสกุลเหมือนกัน!\n\n` +
      `รายชื่อที่มีอยู่แล้ว: ${existingName}\n` +
      `รหัสนักเรียนเดิม: ${existingCode}\n\n` +
      `ระบบไม่อนุญาตให้บันทึกซ้ำครับ`
    );
    const laoInputEl = document.getElementById("laoName");
    if (laoInputEl) {
      laoInputEl.focus();
      laoInputEl.select();
    }
    return;
  }

  if (data.studentCode && isDuplicateStudentCode(data.studentCode)) {
    const suggestedFreeCode = computeNextGlobalStudentCode(data.studentCode);
    alert(`รหัสนักเรียน "${data.studentCode}" มีอาจารย์ท่านอื่นบันทึกไปแล้วครับ ระบบเลื่อนเป็นรหัสว่างล่าสุด "${suggestedFreeCode}" ให้แล้ว กดเพิ่มแถวอีกครั้งได้เลยครับ`);
    const codeEl = document.getElementById("studentCode");
    codeEl.value = suggestedFreeCode;
    codeEl.focus();
    codeEl.select();
    return;
  }

  data.createdAt = Date.now();
  rows.unshift(data);
  rows = sortRowsLatestFirst(rows);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch (_) {}
  pendingTableRender = false;
  renderTable();

  if (cloudSyncUrl) {
    try {
      await pushRowToCloud(data);
    } catch (err) {
      connectionState = "offline";
      scheduleSyncInterval(OFFLINE_RETRY_INTERVAL_MS);
      updateSyncStatusLabel(`ບັນທຶກໃນເຄື່ອງແລ້ວ (ອອນລາຍຂັດຂ້ອງ: ${err.message})`, "offline", "ເຊື່ອມຕໍ່ບໍ່ໄດ້");
    }
  }

  if (GOOGLE_SHEET_WEB_APP_URL) {
    try {
      await pushRowToGoogleSheet(data);
    } catch (_) {}
  }

  const autoNextCode = computeNextGlobalStudentCode(data.studentCode || DEFAULT_INITIAL_STUDENT_CODE);
  resetForm(autoNextCode);
}

async function deleteSingleRow(rowIndex) {
  if (typeof rowIndex !== "number" || rowIndex < 0 || rowIndex >= rows.length) return;
  const target = rows[rowIndex];
  const labelText = [target.studentCode, target.laoName].filter(Boolean).join(" - ") || `ລຳດັບທີ່ ${rowIndex + 1}`;
  if (!confirm(`ต้องการลบรายชื่อ "${labelText}" ใช่ไหมครับ?`)) return;

  rows.splice(rowIndex, 1);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch (_) {}

  pendingTableRender = false;
  renderTable();
  initStudentCodeField(false);

  if (cloudSyncUrl) {
    try {
      await deleteRowFromCloud(target, rowIndex);
    } catch (err) {
      connectionState = "offline";
      scheduleSyncInterval(OFFLINE_RETRY_INTERVAL_MS);
      updateSyncStatusLabel(`ລົບໃນເຄື່ອງແລ້ວ (ອອນລາຍຂັດຂ້ອງ: ${err.message})`, "offline", "ເຊື່ອມຕໍ່ບໍ່ໄດ້");
    }
  }
}

function buildAutoFillPayload(r, index = 0) {
  return {
    source: "lao_driving_exam_autofill",
    rowIndex: index,
    examDate: r.examDate || "",
    studentCode: r.studentCode || "",
    laoName: r.laoName || "",
    enName: r.enName || "",
    birthDate: r.birthDate || "",
    birthVillage: r.birthVillage || "",
    district: r.district || "",
    province: r.province || "",
    nationality: r.nationality || DEFAULT_NATIONALITY,
    occupation: r.occupation || "",
    batchSet: r.batchSet || "",
    phone: r.phone || "",
    licenseType: r.licenseType || "",
    schoolName: DEFAULT_SCHOOL_NAME,
    otherInfo: DEFAULT_OTHER_INFO
  };
}

function writeClipboardSafe(text, onSuccess) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(onSuccess).catch(() => {
      fallbackCopyText(text, onSuccess);
    });
  } else {
    fallbackCopyText(text, onSuccess);
  }
}

function fallbackCopyText(text, onSuccess) {
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  document.body.removeChild(ta);
  if (onSuccess) onSuccess();
}

function copyRowForAutoFill(rowIndex, btnEl) {
  const r = rows[rowIndex];
  if (!r) return;

  const jsonStr = JSON.stringify(buildAutoFillPayload(r, rowIndex));
  writeClipboardSafe(jsonStr, () => {
    if (!btnEl) return;
    const orig = btnEl.dataset.origText || btnEl.textContent;
    btnEl.dataset.origText = orig;
    btnEl.textContent = "✅ ກັອບແລ້ວ";
    btnEl.classList.add("copied");
    setTimeout(() => {
      btnEl.textContent = orig;
      btnEl.classList.remove("copied");
    }, 1200);
  });
}

function copyAllRowsQueue(btnEl) {
  if (!rows || rows.length === 0) {
    alert("ยังไม่มีข้อมูลแถวในตารางครับ");
    return;
  }

  const queuePayload = JSON.stringify({
    source: "lao_driving_exam_queue",
    rows: rows.map((r, i) => buildAutoFillPayload(r, i))
  });

  writeClipboardSafe(queuePayload, () => {
    if (!btnEl) return;
    const orig = btnEl.dataset.origText || btnEl.textContent;
    btnEl.dataset.origText = orig;
    btnEl.textContent = `✅ ກັອບຄິວ ${rows.length} ແຖວແລ້ວ`;
    setTimeout(() => {
      btnEl.textContent = orig;
    }, 1500);
  });
}

function matchesTableSearch(r, keyword) {
  const q = String(keyword || "").trim().toLowerCase();
  if (!q) return true;
  const hay = [
    r.studentCode,
    r.laoName,
    r.enName,
    r.phone,
    r.birthVillage,
    r.district,
    r.province,
    r.licenseType,
    r.batchSet
  ]
    .map((v) => String(v || "").toLowerCase())
    .join(" ");
  return hay.includes(q);
}

function getFilteredRowEntries() {
  return rows
    .map((r, idx) => ({ row: r, idx }))
    .filter(({ row }) => matchesTableSearch(row, tableSearchKeyword));
}

function onTableSearchChange() {
  const inp = document.getElementById("tableSearchInput");
  tableSearchKeyword = inp ? inp.value : "";
  renderTable();
}

function clearTableSearch() {
  tableSearchKeyword = "";
  const inp = document.getElementById("tableSearchInput");
  if (inp) inp.value = "";
  renderTable();
}

function copyFirstMatchedRow(btnEl) {
  const matched = getFilteredRowEntries();
  if (!matched.length) {
    alert("ไม่พบรายชื่อที่ตรงกับคำค้นหาครับ");
    return;
  }
  copyRowForAutoFill(matched[0].idx, btnEl);
}

function copyFilteredRowsQueue(btnEl) {
  const matched = getFilteredRowEntries();
  if (!matched.length) {
    alert("ไม่พบรายชื่อที่ตรงกับคำค้นหาครับ");
    return;
  }
  const queuePayload = JSON.stringify({
    source: "lao_driving_exam_queue",
    rows: matched.map(({ row, idx }) => buildAutoFillPayload(row, idx))
  });
  writeClipboardSafe(queuePayload, () => {
    if (!btnEl) return;
    const orig = btnEl.dataset.origText || btnEl.textContent;
    btnEl.dataset.origText = orig;
    btnEl.textContent = `✅ ກັອບຜົນຄົ້ນຫາ ${matched.length} ຄົນແລ້ວ`;
    setTimeout(() => {
      btnEl.textContent = orig;
    }, 1500);
  });
}

function printFirstMatchedRow() {
  const matched = getFilteredRowEntries();
  if (!matched.length) {
    alert("ไม่พบรายชื่อที่ตรงกับคำค้นหาสำหรับพิมพ์ครับ");
    return;
  }
  openPrintPage(matched[0].idx);
}

function renderTable() {
  const tbody = document.querySelector("#dataTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";

  const entries = getFilteredRowEntries();

  if (!entries.length) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td colspan="17" style="text-align:center;color:#64748b;padding:14px;">${
      tableSearchKeyword.trim() ? "ບໍ່ພົບລາຍຊື່ທີ່ກົງກັບຄຳຄົ້ນຫາ" : "ຍັງບໍ່ມີຂໍ້ມູນນັກຮຽນ"
    }</td>`;
    tbody.appendChild(tr);
    updateSyncStatusLabel();
    return;
  }

  entries.forEach(({ row: r, idx }, displayNum) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${displayNum + 1}</td>
      <td>
        <button type="button" class="copy-btn" onclick="copyRowForAutoFill(${idx}, this)">📋 ສົ່ງໄປກອກ</button>
        <button type="button" class="row-print-btn" onclick="openPrintPage(${idx})">🖨️ Print</button>
        <button type="button" class="row-edit-btn" onclick="openEditNameModal(${idx})">✏️ ແກ້ໄຂ</button>
        <button type="button" class="row-delete-btn" onclick="deleteSingleRow(${idx})">🗑️ ລົບ</button>
      </td>
      <td>${escapeHtml(r.examDate)}</td>
      <td>${escapeHtml(r.studentCode)}</td>
      <td>${escapeHtml(r.laoName)}</td>
      <td>${escapeHtml(r.enName)}</td>
      <td>${escapeHtml(r.birthDate)}</td>
      <td>${escapeHtml(r.birthVillage)}</td>
      <td>${escapeHtml(r.district)}</td>
      <td>${escapeHtml(r.province)}</td>
      <td>${escapeHtml(r.nationality)}</td>
      <td>${escapeHtml(r.occupation)}</td>
      <td>${escapeHtml(r.batchSet)}</td>
      <td>${escapeHtml(r.phone)}</td>
      <td>${escapeHtml(r.licenseType)}</td>
      <td>${escapeHtml(r.schoolName || DEFAULT_SCHOOL_NAME)}</td>
      <td>${escapeHtml(r.otherInfo || DEFAULT_OTHER_INFO)}</td>
    `;
    tbody.appendChild(tr);
  });

  updateSyncStatusLabel(
    tableSearchKeyword.trim() ? `ສະແດງຜົນຄົ້ນຫາ ${entries.length}/${rows.length} ຄົນ` : ""
  );
}

function escapeCSV(val) {
  const s = String(val ?? "").replace(/"/g, '""');
  return `"${s}"`;
}

function downloadCSV() {
  if (rows.length === 0) {
    alert("ຍັງບໍ່ມີຂໍ້ມູນດາວໂຫຼດ");
    return;
  }

  const headers = [
    "ລຳດັບ",
    "ວັນ​ທີ່​ຂໍ​ເສັງ",
    "ລະ​ຫັດ​ນັກ​ຮຽນ",
    "ຊື່ພາສາລາວ",
    "Name&Surname",
    "ເກີດວັນ/ເດືອນ/ປີ",
    "ເກີດຢູ່ ບ້ານ",
    "ເມືອງ",
    "ແຂວງ",
    "ສັນຊາດ",
    "ອາຊີບ",
    "ຊຸດ",
    "ໂທລະສັບ",
    "ປະ​ເພດ",
    "ຊື່ໂຮງຮຽນ",
    "ຂໍ້ມູນອື່ນໆ"
  ];

  const csvLines = [
    headers.map(escapeCSV).join(","),
    ...rows.map((r, i) => [
      i + 1,
      r.examDate,
      r.studentCode,
      r.laoName,
      r.enName,
      r.birthDate,
      r.birthVillage,
      r.district,
      r.province,
      r.nationality,
      r.occupation,
      r.batchSet,
      r.phone,
      r.licenseType,
      r.schoolName || DEFAULT_SCHOOL_NAME,
      r.otherInfo || DEFAULT_OTHER_INFO
    ].map(escapeCSV).join(","))
  ];

  const blob = new Blob(["\uFEFF" + csvLines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "students_driving_exam.csv";
  a.click();
  URL.revokeObjectURL(url);
}

async function clearAll() {
  if (!confirm("ต้องการลบข้อมูลที่บันทึกไว้ทั้งหมด (รวมถึงข้อมูลออนไลน์ที่ซิงก์อยู่) ใช่ไหมครับ?")) return;
  rows = [];
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (_) {}
  if (cloudSyncUrl) {
    try {
      await clearCloudDatabase();
    } catch (_) {
      connectionState = "offline";
      scheduleSyncInterval(OFFLINE_RETRY_INTERVAL_MS);
    }
  }
  pendingTableRender = false;
  renderTable();
  initStudentCodeField(true);
  initFixedFields(true);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, m => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[m]));
}

// --- บล็อกเสริมต่อท้าย: เลข 1-9 มี 0 นำหน้าเป็น 2 หลัก + ทับ (/) ปกติ + พิมพ์วันที่เร็วขึ้น + ปุ่มตอบสนองชัวร์ ---
(function () {
  if (typeof wordsToNumberDigits === "function") {
    const _origWordsToNumberDigits = wordsToNumberDigits;
    wordsToNumberDigits = function (text) {
      let s = _origWordsToNumberDigits(text);
      s = s.replace(/\b([12])\s+000\b/g, (_, d) => `${d}000`);
      s = s.replace(/\b20\s+00\b/g, "2000");
      return s;
    };
  }

  formatDateWithSlash = function (text) {
    const rawStr = String(text || "").trim();
    if (!rawStr) return "";

    const digitsOnly = rawStr.replace(/\D/g, "");
    if (/^[\/\-.\s\d]+$/.test(rawStr) && !/[\/\-]/.test(rawStr) && digitsOnly.length === 8) {
      return `${pad2(digitsOnly.slice(0, 2))}/${pad2(digitsOnly.slice(2, 4))}/${digitsOnly.slice(4, 8)}`;
    }

    const segs = extractDateSegments(rawStr);
    if (segs.length === 0) {
      return rawStr.replace(/\s+/g, " ").trim();
    }
    if (segs.length === 1) {
      return segs[0].length <= 2 ? pad2(segs[0]) : segs[0];
    }
    if (segs.length === 2) {
      return `${pad2(segs[0])}/${pad2(segs[1])}`;
    }

    const day = pad2(segs[0]);
    const month = pad2(segs[1]);
    const year = normalizeYear(segs[2]);
    const rest = segs.slice(3).map((x) => x.trim()).filter(Boolean);
    const base = year ? `${day}/${month}/${year}` : `${day}/${month}`;
    return rest.length > 0 ? `${base}/${rest.join("/")}` : base;
  };

  function bindFastDateInputById(id, allowLiveInputFormat = true) {
    const el = document.getElementById(id);
    if (!el || el.dataset.fastDateBound === "1") return;
    el.dataset.fastDateBound = "1";

    if (allowLiveInputFormat) {
      el.addEventListener("input", () => {
        const val = el.value;
        const digits = val.replace(/\D/g, "");
        if (!/[\/\-]/.test(val) && digits.length === 8) {
          el.value = formatDateWithSlash(digits);
          return;
        }
        const parts = val.split("/");
        if (parts.length >= 2) {
          const d = parts[0].trim() ? pad2(parts[0]) : "";
          const m = parts[1].trim() ? pad2(parts[1]) : "";
          const y = parts.slice(2).join("/").replace(/[^\d]/g, "").slice(0, 4);
          let nextVal = d;
          if (parts.length === 2) {
            nextVal = `${d}/${m}`;
          } else if (parts.length >= 3) {
            nextVal = y ? `${d}/${m}/${y}` : `${d}/${m}/`;
          }
          if (nextVal && nextVal !== val) {
            el.value = nextVal;
          }
        }
      });

      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          const formatted = formatDateWithSlash(el.value);
          if (formatted) {
            el.value = formatted;
          }
        }
      });
    }

    el.addEventListener("blur", () => {
      if (el.value.trim()) {
        el.value = formatDateWithSlash(el.value);
      }
    });
  }

  function initAllFastDates() {
    bindFastDateInputById("examDate", true);
    bindFastDateInputById("birthDate", false);
  }

  initAllFastDates();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAllFastDates);
  }

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("button, [role='button']");
    if (!btn) return;
    if (btn.getAttribute("onclick")) return;

    const action = (btn.dataset.action || "").trim();
    if (action === "addRow" && typeof addRow === "function") {
      e.preventDefault();
      addRow();
      return;
    }
    if (action === "openPrintPage" && typeof openPrintPage === "function") {
      e.preventDefault();
      openPrintPage();
      return;
    }
    if (action === "downloadCSV" && typeof downloadCSV === "function") {
      e.preventDefault();
      downloadCSV();
      return;
    }
    if (action === "clearAll" && typeof clearAll === "function") {
      e.preventDefault();
      clearAll();
      return;
    }
    if (action === "manualRefreshFromCloud" && typeof manualRefreshFromCloud === "function") {
      e.preventDefault();
      manualRefreshFromCloud();
      return;
    }
    if (action === "copyAllRowsQueue" && typeof copyAllRowsQueue === "function") {
      e.preventDefault();
      copyAllRowsQueue(btn);
      return;
    }
    if (action === "removeDuplicateNameRows" && typeof removeDuplicateNameRows === "function") {
      e.preventDefault();
      removeDuplicateNameRows();
    }
  });
})();