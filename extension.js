/*! MARINARA FRAME 0.2.0 · A book-like theme for Marinara Engine · MIT License */
// ──────────────────────────────────────────────
// MARINARA FRAME
// ──────────────────────────────────────────────
// Runs as a full-page extension: `marinara` is the host API (storage, fetch,
// timers, onCleanup, log). It marks the page with data-mf="on" so the theme CSS
// applies, draws the parts of the book that Marinara has no element for (cover,
// spine, index tabs, taskbar, the contents-style home) and keeps a few data-
// attributes current. Marinara's own screens are opened by pressing its own
// top-bar buttons or calling its own UI actions, and data is read through its API.
// The only writes are the ones a person makes on purpose: user notes (hidden,
// tagged lorebooks, see notes.js), lorebook-entry and preset-block switches and
// the four preset sliders (books.js), status / one-line note (plat.js), and picture
// presets (image style profiles, a chat's choice, clearing a connection's base prompt).

const doc = document;
const root = doc.documentElement;
const cleanups = [];
const listen = (target, type, handler, options) => {
  target.addEventListener(type, handler, options);
  cleanups.push(() => target.removeEventListener(type, handler, options));
};
const observe = (target, callback, options) => {
  const observer = new MutationObserver(callback);
  observer.observe(target, options);
  cleanups.push(() => observer.disconnect());
  return observer;
};

// 공용 화면 감시자: 예전에는 모듈마다 body 전체를 따로 감시해서 창 하나를 열고 닫을 때 감시자 여러 개가 동시에 깨어났다.
// 이제 감시자는 하나만 두고, 각 모듈은 자기가 원하는 변화(childList/글자/속성 이름)만 받는다. 각 기록의 위치 확인도 한 번만 한다.
// subscribe(callback, { childList, characterData, attrs: ["이름", ...] | true, scope: "body" | "root", ignoreMessages })
//  - scope "body": body 안의 변화만 (기본). "root": 문서 전체.
//  - ignoreMessages: 채팅 메시지 영역 안의 변화(답장이 써지는 동안 계속 생김)는 받지 않는다.
const bodyHub = (() => {
  const subs = new Set();
  let mo = null;
  const MESSAGE_AREA = ".mari-messages-scroll, [data-message-id]";
  const elementOf = (record) => (record.target instanceof Element ? record.target : record.target.parentElement);

  function dispatch(records) {
    const where = new Array(records.length); // 0 = 아직 안 봄, 1 = body 밖, 2 = body 안, 3 = body 안의 메시지 영역
    const place = (i) => {
      if (where[i]) return where[i];
      const el = elementOf(records[i]);
      if (!el || !(el === doc.body || doc.body?.contains(el))) return (where[i] = 1);
      return (where[i] = el.closest(MESSAGE_AREA) ? 3 : 2);
    };
    for (const sub of [...subs]) {
      const mine = [];
      for (let i = 0; i < records.length; i++) {
        const record = records[i];
        if (record.type === "childList") {
          if (!sub.childList) continue;
        } else if (record.type === "characterData") {
          if (!sub.characterData) continue;
        } else if (!sub.attrs || (sub.attrs !== true && !sub.attrs.has(record.attributeName))) continue;
        if (sub.scope === "body" || sub.ignoreMessages) {
          const w = place(i);
          if (sub.scope === "body" && w === 1) continue;
          if (sub.ignoreMessages && w === 3) continue;
        }
        mine.push(record);
      }
      if (!mine.length) continue;
      try {
        sub.callback(mine);
      } catch (error) {
        marinara.log.warn("MARINARA FRAME: observer callback failed", error);
      }
    }
  }

  function configure() {
    if (!subs.size) {
      mo?.disconnect();
      mo = null;
      return;
    }
    const names = new Set();
    let anyAttrs = false;
    let allNames = false;
    let anyChars = false;
    for (const sub of subs) {
      if (sub.characterData) anyChars = true;
      if (sub.attrs === true) anyAttrs = allNames = true;
      else if (sub.attrs) {
        anyAttrs = true;
        for (const name of sub.attrs) names.add(name);
      }
    }
    const options = { childList: true, subtree: true, characterData: anyChars };
    if (anyAttrs) {
      options.attributes = true;
      if (!allNames) options.attributeFilter = [...names];
    }
    if (!mo) mo = new MutationObserver(dispatch);
    else {
      const pending = mo.takeRecords(); // 설정을 바꾸는 사이 쌓인 변화를 잃지 않게 먼저 내보낸다
      if (pending.length) dispatch(pending);
    }
    mo.observe(doc.documentElement, options); // 같은 대상에 다시 observe하면 옵션이 바뀐다
  }

  function subscribe(callback, opts = {}) {
    const sub = {
      callback,
      childList: opts.childList !== false,
      characterData: !!opts.characterData,
      attrs: opts.attrs === true ? true : Array.isArray(opts.attrs) ? new Set(opts.attrs) : null,
      scope: opts.scope || "body",
      ignoreMessages: !!opts.ignoreMessages,
    };
    subs.add(sub);
    configure();
    return () => {
      if (subs.delete(sub)) configure();
    };
  }
  return { subscribe };
})();

// ── 느려짐 진단 (기본은 꺼짐) ──
// 개발자 도구(F12) 콘솔에서 localStorage.setItem("mf-perf", "1") 를 입력하고 새로고침하면, 화면이 0.1초 넘게 멈춘 순간마다
// 크롬이 알려 주는 원인 스크립트(주소·함수·걸린 시간)를 콘솔에 「[MF perf]」로 남기고 window.__mfPerf 에도 모아 둔다.
// 원인이 마리나라 자체인지 이 확장인지 구분하는 데 쓴다. 끄려면 localStorage.removeItem("mf-perf").
try {
  if (localStorage.getItem("mf-perf") === "1" && typeof PerformanceObserver === "function" && PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) {
    window.__mfPerf = [];
    const perfObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration < 100) continue;
        const scripts = (entry.scripts || [])
          .map((item) => `${item.sourceURL || item.invoker || "?"}${item.sourceFunctionName ? ` ${item.sourceFunctionName}()` : ""} ${Math.round(item.duration)}ms${item.forcedStyleAndLayoutDuration >= 5 ? ` (강제 계산 ${Math.round(item.forcedStyleAndLayoutDuration)}ms)` : ""}`)
          .slice(0, 5);
        const record = { at: new Date().toLocaleTimeString("ko-KR"), ms: Math.round(entry.duration), layoutMs: Math.round((entry.scripts || []).reduce((sum, item) => sum + (item.forcedStyleAndLayoutDuration || 0), 0)), scripts }; // 강제 계산 시간은 스크립트마다 따로 적혀 있다
        window.__mfPerf.push(record);
        if (window.__mfPerf.length > 60) window.__mfPerf.shift();
        console.warn("[MF perf]", `${record.ms}ms (강제 계산 ${record.layoutMs}ms)`, scripts);
      }
    });
    perfObserver.observe({ type: "long-animation-frame", buffered: true });
    cleanups.push(() => perfObserver.disconnect());
  }
} catch {
  /* 진단은 못 켜도 그만 */
}

/** Small element builder: h("div", { class: "x", onClick }, child, "text"). */
function h(tag, props, ...children) {
  const el = doc.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "class") el.className = value;
    else if (key === "text") el.textContent = value;
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) el.append(child);
  return el;
}

const svg = (paths, size = 16) => {
  const el = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  el.setAttribute("width", size);
  el.setAttribute("height", size);
  el.setAttribute("viewBox", "0 0 24 24");
  el.setAttribute("fill", "none");
  el.setAttribute("stroke", "currentColor");
  el.setAttribute("stroke-width", "1.6");
  el.setAttribute("stroke-linecap", "round");
  el.setAttribute("stroke-linejoin", "round");
  el.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    el.append(path);
  }
  return el;
};

// CSS that did not fit in the 256 KiB stylesheet arrives with the script.
const INJECTED_CSS = "";
if (INJECTED_CSS) {
  const style = h("style", { id: "mf-injected-css", text: INJECTED_CSS });
  doc.head.append(style);
  cleanups.push(() => style.remove());
}

// ── Settings (one JSON object in extension storage) ──

const DEFAULTS = { palette: "coral", art: null, cover: "", coverPos: { x: 50, y: 50, zoom: 1 }, note: "", seen: null };
let settings = { ...DEFAULTS };
try {
  const saved = await marinara.storage.get();
  if (saved && typeof saved === "object") settings = { ...DEFAULTS, ...saved };
} catch (error) {
  marinara.log.warn("MARINARA FRAME: could not read settings", error);
}
const save = (patch) => {
  settings = { ...settings, ...patch };
  marinara.storage.patch(patch).catch((error) => marinara.log.warn("MARINARA FRAME: could not save", error));
};

root.dataset.mf = "on";
cleanups.push(() => {
  for (const key of ["mf", "mfScreen", "mfPalette", "mfOverpanel"]) delete root.dataset[key];
  root.style.removeProperty("--mf-user-accent");
});

function applyPalette() {
  if (settings.palette === "theme") root.dataset.mfPalette = "theme";
  else delete root.dataset.mfPalette;
}

// Marinara writes the user's accent inline on <html>; --primary can be animated,
// so the still solid color is preferred.
function syncAccent() {
  const accent = (root.style.getPropertyValue("--marinara-app-accent-static") || root.style.getPropertyValue("--primary")).trim();
  if (accent && root.style.getPropertyValue("--mf-user-accent").trim() !== accent) root.style.setProperty("--mf-user-accent", accent);
}
observe(root, syncAccent, { attributes: true, attributeFilter: ["style"] });
syncAccent();
applyPalette();

// ── Marinara's own screens, reached through its top-bar buttons ──

const STOCK = {
  home: { icon: "lucide-house", label: "홈" },
  chats: { icon: "lucide-message-square-text", label: "채팅 목록" },
  characters: { icon: "lucide-users", label: "캐릭터" },
  personas: { icon: "lucide-venetian-mask", label: "페르소나" },
  lorebooks: { icon: "lucide-book-open", label: "로어북" },
  presets: { icon: "lucide-file-text", label: "프리셋" },
  connections: { icon: "lucide-link", label: "연결" },
  agents: { icon: "lucide-sparkles", label: "에이전트" },
  settings: { icon: "lucide-settings", label: "설정" },
};
const LIBRARY = ["characters", "personas", "lorebooks", "presets"];
const TOOLS = ["connections", "agents"];

const stockButton = (key) =>
  [...doc.querySelectorAll('[data-component="TopBar"] button')].find((button) => button.querySelector(`svg.${STOCK[key].icon}`));

/** Which right-hand panel Marinara shows, read from its top-bar button states. */
function openPanel() {
  for (const key of [...LIBRARY, ...TOOLS, "settings"]) {
    const button = stockButton(key);
    if (button && (button.getAttribute("aria-pressed") === "true" || button.getAttribute("data-active") === "true" || button.getAttribute("aria-current") === "page")) return key;
  }
  return null;
}

let lastPanel = null;
function openStock(key) {
  closeSlips();
  lastPanel = key;
  if (key !== "home" && key !== "chats") {
    const open = engine("openRightPanel");
    if (open) {
      open(key);
      marinara.setTimeout(refresh, 120);
      return;
    }
  }
  stockButton(key)?.click();
  marinara.setTimeout(refresh, 120);
}

const wait = (ms) => new Promise((resolve) => marinara.setTimeout(resolve, ms));
const readOpenChatId = () => doc.querySelector("textarea[data-chat-id]")?.dataset.chatId || null;

/** Opens a chat through Marinara's own chat list, the way a person would. */
async function openChatById(id) {
  closeSlips();
  // 이미 그 대화방이 열려 있어도(패널 뒤에 있어도) 보이게 패널부터 닫는다.
  if (panelOverlayOpen()) engine("closeRightPanel")?.();
  if (readOpenChatId() === id) return;
  const chat = chats.find((item) => item.id === id);
  const row = () => doc.querySelector(`[data-component="ChatSidebarPanel"] [role="button"][data-chat-id="${CSS.escape(id)}"], [data-tour="sidebar"] [role="button"][data-chat-id="${CSS.escape(id)}"]`);
  const listOpen = () => {
    const list = doc.querySelector('[data-component="ChatSidebarPanel"], [data-tour="sidebar"]');
    if (!list || list.getAttribute("aria-hidden") === "true") return false;
    const box = list.getBoundingClientRect();
    return box.width > 40 && box.left < innerWidth - 40;
  };
  let openedList = false;
  for (let tries = 0; tries < 25; tries += 1) {
    const mode = chat?.mode === "visual_novel" ? "roleplay" : chat?.mode;
    const tab = mode && doc.querySelector(`[data-chat-mode-tab="${mode}"]:not([aria-pressed="true"])`);
    if (tab) tab.click();
    const target = row();
    if (target) {
      target.click();
      break;
    }
    if (tries === 3 && !listOpen()) {
      stockButton("chats")?.click();
      openedList = true;
    }
    await wait(100);
  }
  if (openedList) {
    await wait(250);
    if (listOpen() && readOpenChatId() === id && innerWidth >= 1024) stockButton("chats")?.click();
  }
  marinara.setTimeout(refresh, 200);
}

// ── Data from Marinara's API (read only) ──

let chats = [];
const chatTime = (chat) => Date.parse(chat.lastMessageAt ?? "") || Date.parse(chat.updatedAt ?? "") || Date.parse(chat.createdAt ?? "") || 0;
const recentChats = () => [...chats].sort((a, b) => chatTime(b) - chatTime(a));
const chatName = (chat) => (chat?.name || "이름 없는 대화").trim();

async function loadChats() {
  try {
    const response = await marinara.fetch("/api/chats");
    const rows = response.ok ? await response.json() : [];
    chats = Array.isArray(rows) ? rows : [];
  } catch (error) {
    marinara.log.warn("MARINARA FRAME: could not read chats", error);
  }
}

// 최근 메시지 몇 개와 전체 쪽 수만 받는다. (?limit=N은 최근 N개, 각 메시지의 rowid가 전체 번호) 긴 대화방은 전체 목록이 수 MB라서
// 대화방을 열 때마다 받으면 화면이 멈칫한다. rowid가 없으면 message-count로 센다.
async function loadRecentMessages(id, limit = 12) {
  try {
    const base = `/api/chats/${encodeURIComponent(id)}`;
    const response = await marinara.fetch(`${base}/messages?limit=${limit}`);
    const rows = response.ok ? await response.json() : [];
    const list = Array.isArray(rows) ? rows : Array.isArray(rows?.messages) ? rows.messages : [];
    let count = Number(list[list.length - 1]?.rowid);
    if (!Number.isFinite(count) || count < list.length) {
      const counted = await marinara.fetch(`${base}/message-count`);
      count = counted.ok ? Number((await counted.json())?.count) : NaN;
    }
    return { messages: list, count: Number.isFinite(count) ? count : list.length };
  } catch {
    return { messages: [], count: 0 };
  }
}

async function loadMessages(id) {
  try {
    const response = await marinara.fetch(`/api/chats/${encodeURIComponent(id)}/messages`);
    const rows = response.ok ? await response.json() : [];
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function relativeTime(ms) {
  if (!ms) return "";
  const minutes = Math.round((Date.now() - ms) / 60000);
  if (minutes < 2) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.round(hours / 24);
  if (days === 1) return "어제";
  const date = new Date(ms);
  return `${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
}

const modeDot = (mode) => (mode === "roleplay" || mode === "visual_novel" ? "rp" : mode === "game" ? "game" : "talk");

// ── Book parts that Marinara has no element for ──

const ui = h("div", { class: "mf-ui", id: "mf-root" });
doc.body.append(ui);
cleanups.push(() => ui.remove());

const paint = h("div", { class: "mf-paint" }, h("i"), h("i"), h("i"), h("i"));
const clockTime = h("div", { class: "mf-cover__time" });
const clockDate = h("div", { class: "mf-cover__date" });
const cover = h(
  "aside",
  { class: "mf-cover", "aria-label": "표지" },
  paint,
  h("button", { type: "button", class: "mf-cover__change", onClick: () => openCoverEditor() }, "표지 그림 바꾸기"),
  h("div", { class: "mf-cover__clock" }, clockTime, clockDate),
);
const spine = h("div", { class: "mf-spine", "aria-hidden": "true" });
ui.append(cover, spine);

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const taskClock = h("span", { class: "mf-taskbar__clock" });
function tick() {
  const now = new Date();
  const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  clockTime.textContent = time;
  taskClock.textContent = time;
  clockDate.textContent = `${now.getMonth() + 1}월 ${now.getDate()}일 ${WEEKDAYS[now.getDay()]}요일`;
}
tick();
marinara.setInterval(tick, 15000);

// ── Slips: small menus ──

const slips = [];
function closeSlips() {
  for (const slip of slips) slip.remove();
  slips.length = 0;
  for (const opener of doc.querySelectorAll('.mf-ui [aria-expanded="true"]')) opener.setAttribute("aria-expanded", "false");
}

function openSlip(opener, title, items, place) {
  const wasOpen = opener.getAttribute("aria-expanded") === "true";
  closeSlips();
  if (wasOpen) return;
  const slip = h(
    "div",
    { class: "mf-slip", role: "menu", "aria-label": title },
    h("div", { class: "mf-slip__title", text: title }),
    items.map((item) =>
      item === "-"
        ? h("div", { class: "mf-slip__rule", role: "separator" })
        : h("button", { type: "button", role: "menuitem", class: "mf-slip__item", onClick: () => { closeSlips(); item.run(); } }, item.label, item.hint ? h("small", { text: item.hint }) : null),
    ),
  );
  ui.append(slip);
  slips.push(slip);
  opener.setAttribute("aria-expanded", "true");
  const box = opener.getBoundingClientRect();
  const size = slip.getBoundingClientRect();
  if (place === "left") {
    slip.style.left = `${Math.max(8, box.left - size.width - 6)}px`;
    slip.style.top = `${Math.min(innerHeight - size.height - 8, box.top)}px`;
  } else if (place === "down") {
    slip.style.left = `${Math.min(innerWidth - size.width - 8, box.left)}px`;
    slip.style.top = `${Math.max(8, Math.min(innerHeight - size.height - 8, box.bottom + 6))}px`;
  } else {
    slip.style.left = `${Math.min(innerWidth - size.width - 8, box.left)}px`;
    slip.style.top = `${Math.max(8, box.top - size.height - 6)}px`;
  }
  slip.querySelector("button")?.focus();
}

listen(doc, "pointerdown", (event) => {
  if (!slips.length) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest(".mf-slip, .mf-ui [aria-expanded]")) return;
  closeSlips();
}, true);
listen(doc, "keydown", (event) => {
  if (event.key === "Escape" && slips.length) closeSlips();
});

// Lorebooks and presets open the theme's easy pages; their Marinara editors are one click away there.
const EASY = { connections: () => openConnections() };
const stockItem = (key) => ({ label: STOCK[key].label, run: () => (EASY[key] ? EASY[key]() : openStock(key)) });

function openThemeSlip(opener) {
  openSlip(
    opener,
    "THEME · 꾸미기",
    [
      { label: "표지 그림 꾸미기…", run: () => openCoverEditor() },
      readArt().url ? { label: "기본 표지로 되돌리기", run: () => { save({ art: null, cover: "", coverPos: DEFAULTS.coverPos }); applyCover(); } } : null,
      "-",
      { label: "기본 색 (코랄)", hint: settings.palette === "coral" ? "사용 중" : "", run: () => { save({ palette: "coral" }); applyPalette(); } },
      { label: "내 테마 색 따르기", hint: settings.palette === "theme" ? "사용 중" : "", run: () => { save({ palette: "theme" }); applyPalette(); } },
    ].filter(Boolean),
    opener.closest(".mf-tabs") ? "left" : "up",
  );
}

// ── Index tabs ──

const TABS = [
  { id: "home", label: "홈", run: () => goHome() },
  { id: "chat", label: "대화", run: () => openChats() },
  { id: "library", label: "서재", slip: () => ["LIBRARY · 서재", LIBRARY.map(stockItem)] },
  { id: "tools", label: "도구", slip: () => ["TOOLS · 도구", [...TOOLS.map(stockItem), "-", { label: "유저 노트", run: () => openNotes() }, { label: "그림 프리셋", run: () => openArt() }, { label: "API 영수증", run: () => openReceipt() }, { label: "테마 꾸미기", run: () => openThemeSlip(tabButtons.tools) }]] },
  { id: "settings", label: "설정", run: () => openStock("settings") },
];
const tabButtons = {};
const tabs = h(
  "nav",
  { class: "mf-tabs", "aria-label": "색인" },
  TABS.map((tab) => {
    const button = h("button", { type: "button", class: "mf-tab", text: tab.label });
    if (tab.slip) button.setAttribute("aria-expanded", "false");
    button.addEventListener("click", () => {
      if (tab.slip) {
        const [title, items] = tab.slip();
        openSlip(button, title, items, "left");
      } else tab.run();
    });
    tabButtons[tab.id] = button;
    return button;
  }),
);
ui.append(tabs);

function goHome(keepChats) {
  if (!keepChats) {
    closeChats();
    closeViewer();
    editorOpen?.close();
    doc.querySelector(".mf-artd-backdrop")?.remove();
    doc.querySelector(".mf-intro-ed-backdrop")?.remove();
    if (phonePage) closePhonePage();
    doc.dispatchEvent(new CustomEvent("mf:go-home"));
    const closeRight = engine("closeRightPanel");
    if (closeRight) closeRight();
    else {
      const panel = openPanel();
      if (panel) stockButton(panel)?.click();
    }
    const setSidebar = engine("setSidebarOpen");
    if (setSidebar) setSidebar(false);
    engine("closeModal")?.();
    for (const modal of doc.querySelectorAll('.mari-modal [role="dialog"]')) {
      const closeBtn = modal.querySelector('button[aria-label*="닫기"], button[aria-label*="Close"], button[title*="닫기"], button[title*="Close"]');
      if (closeBtn) closeBtn.click();
    }
  }
  closeSlips();
  lastPanel = null;
  const hub = doc.querySelector('[data-component="HomeBrowserHub"]');
  if (!keepChats || !hub || hub.getBoundingClientRect().width === 0 || readOpenChatId()) stockButton("home")?.click();
  marinara.setTimeout(refresh, 120);
}

function openRecentOrList() {
  if (readOpenChatId()) return;
  const latest = recentChats()[0];
  if (latest) void openChatById(latest.id);
  else stockButton("chats")?.click();
}

// ── Taskbar ──

const startButton = h(
  "button",
  { type: "button", class: "mf-start", "aria-expanded": "false" },
  h("span", { class: "mf-start__logo", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i")),
  "시작",
);
startButton.addEventListener("click", () =>
  openSlip(startButton, "INDEX · 찾아보기", [
    { label: "홈", run: goHome },
    stockItem("chats"),
    "-",
    ...LIBRARY.map(stockItem),
    "-",
    ...TOOLS.map(stockItem),
    stockItem("settings"),
    "-",
    { label: "유저 노트", run: () => openNotes() },
    { label: "그림 프리셋", run: () => openArt() },
    { label: "API 영수증", run: () => openReceipt() },
    { label: "테마 꾸미기", run: () => openThemeSlip(startButton) },
  ]),
);
const tasks = h("div", { class: "mf-taskbar__tasks" });
const taskbar = h("footer", { class: "mf-taskbar" }, startButton, h("span", { class: "mf-taskbar__sep", "aria-hidden": "true" }), tasks, taskClock);
ui.append(taskbar);

let tasksKey = "";
function renderTasks() {
  const open = readOpenChatId();
  const list = recentChats().slice(0, 4);
  if (open && !list.some((chat) => chat.id === open)) {
    const current = chats.find((chat) => chat.id === open);
    if (current) list.unshift(current);
  }
  // 아래 작업 막대는 대화 목록·열린 대화방이 그대로면 다시 만들지 않는다.
  const key = `${open}|${list.map((chat) => `${chat.id}:${chatName(chat)}`).join("|")}`;
  if (key === tasksKey) return;
  tasksKey = key;
  tasks.replaceChildren(
    ...list.map((chat) =>
      h("button", { type: "button", class: "mf-task", title: chatName(chat), "aria-current": chat.id === open ? "true" : "false", onClick: () => void openChatById(chat.id), text: chatName(chat) }),
    ),
  );
}

// ── Home: a contents page with a bookmarked page beside it ──

const ROMAN = ["I", "II", "III", "IV", "V"];
const homePaint = h("div", { class: "mf-paint mf-home__paint" }, h("i"), h("i"), h("i"), h("i"));
const noteText = h("p", { class: "mf-home__note" });
const recentList = h("div", { class: "mf-home__recent" });
const pageBox = h("div", { class: "mf-page__body" });
const pageMeta = h("div", { class: "mf-page__meta" });
const pageMore = h("button", { type: "button", class: "mf-page__more", text: "이어서 읽기 →" });

function chapter(index, label, run) {
  return h(
    "button",
    { type: "button", class: "mf-chapter", onClick: run },
    h("span", { class: "mf-chapter__num", text: ROMAN[index] }),
    h("span", { class: "mf-chapter__label", text: label }),
    h("span", { class: "mf-chapter__dots", "aria-hidden": "true" }),
    h("span", { class: "mf-chapter__page", text: String(index + 1) }),
  );
}

const chips = (keys) => h("div", { class: "mf-home__chips" }, keys.map((key) => h("button", { type: "button", class: "mf-chip", text: STOCK[key].label, onClick: () => openStock(key) })));

const home = h(
  "section",
  { class: "mf-ui mf-home", "aria-label": "차례" },
  h(
    "div",
    { class: "mf-home__band" },
    homePaint,
    h("div", { class: "mf-home__band-clock" }),
    h("button", { type: "button", class: "mf-home__art-btn", title: "표지 그림 꾸미기", "aria-label": "표지 그림 꾸미기", onClick: () => openCoverEditor() }, svg(["M4 6h16v12H4z", "M4 15l4.5-4.5 4 4L15 12l5 5", "M15.5 9.2a1 1 0 1 0 0 .01"], 15)),
  ),
  h("div", { class: "mf-home__stitch", "aria-hidden": "true" }),
  h("div", { class: "mf-ribbon", "aria-hidden": "true" }),
  h(
    "div",
    { class: "mf-home__inner" },
    h(
      "div",
      { class: "mf-home__contents" },
      h("div", { class: "mf-heading" }, h("h1", { class: "mf-heading__title", text: "CONTENTS" }), h("span", { class: "mf-heading__sub", text: "차례" })),
      h("div", { class: "mf-heading__rule" }),
      chapter(0, "알림판", () => editNote()),
      noteText,
      chapter(1, "이어 읽기", () => openRecentOrList()),
      recentList,
      chapter(2, "서재", () => openStock("characters")),
      chips(LIBRARY),
      chapter(3, "도구", () => openConnections()),
      chips([...TOOLS, "settings"]),
    ),
    h(
      "div",
      { class: "mf-home__page" },
      h("div", { class: "mf-kicker", text: "책갈피 꽂힌 쪽" }),
      h("article", { class: "mf-page" }, pageMeta, pageBox, pageMore),
    ),
  ),
);
cleanups.push(() => home.remove());

function renderNote() {
  noteText.textContent = settings.note || "여기를 눌러 한 줄 메모를 남겨 두세요.";
  noteText.dataset.empty = settings.note ? "false" : "true";
}

function editNote() {
  if (noteText.querySelector("textarea")) return;
  const field = h("textarea", { class: "mf-home__note-field", rows: 2, maxlength: 200, "aria-label": "알림판 메모" });
  field.value = settings.note;
  const done = () => {
    save({ note: field.value.trim() });
    renderNote();
  };
  field.addEventListener("blur", done);
  field.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      field.blur();
    }
    if (event.key === "Escape") {
      field.value = settings.note;
      field.blur();
    }
  });
  noteText.replaceChildren(field);
  field.focus();
}
listen(noteText, "click", editNote);

function renderRecent() {
  const list = recentChats().slice(0, 3);
  recentList.replaceChildren(
    ...(list.length
      ? list.map((chat) =>
          h(
            "button",
            { type: "button", class: "mf-recent", onClick: () => void openChatById(chat.id) },
            h("span", { class: "mf-recent__dot", "data-mode": modeDot(chat.mode) }),
            h("span", { class: "mf-recent__name", text: chatName(chat) }),
            h("span", { class: "mf-recent__time", text: relativeTime(chatTime(chat)) }),
          ),
        )
      : [h("p", { class: "mf-home__empty", text: "아직 펼친 이야기가 없어요." })]),
  );
}

/** Turns a stored message into a few printed paragraphs: *narration* stays faint, dialogue dark. */
function printParagraphs(text) {
  const blocks = String(text ?? "")
    .replace(/<[^>]+>/g, "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  return blocks.slice(-4).map((line) => {
    const p = h("p", { class: "mf-page__para" });
    const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*|"[^"]+"|“[^”]+”|「[^」]+」|『[^』]+』)/g;
    let last = 0;
    for (const match of line.matchAll(pattern)) {
      if (match.index > last) p.append(h("span", { class: "mf-say", text: line.slice(last, match.index) }));
      const piece = match[0];
      if (piece.startsWith("**")) p.append(h("strong", { class: "mf-say", text: piece.slice(2, -2) }));
      else if (piece.startsWith("*")) p.append(h("em", { class: "mf-tell", text: piece.slice(1, -1) }));
      else if (piece.startsWith("「") || piece.startsWith("『")) p.append(h("mark", { class: "mf-mark", text: piece }));
      else p.append(h("strong", { class: "mf-say", text: piece }));
      last = match.index + piece.length;
    }
    if (last < line.length) p.append(h("span", { class: "mf-say", text: line.slice(last) }));
    if (!p.querySelector(".mf-say:not(span)") && p.querySelector("em")) p.dataset.tell = "true";
    return p;
  });
}

let pageChatId = null;
/** The newest chat that has something written in it (empty new chats are skipped). */
async function latestStory() {
  for (const chat of recentChats().slice(0, 4)) {
    const { messages, count } = await loadRecentMessages(chat.id, 12);
    const story = [...messages].reverse().find((message) => message.role === "assistant" && String(message.content ?? "").trim());
    if (story) return { chat, messages, count, story };
  }
  return null;
}

async function renderPage() {
  const key = recentChats().slice(0, 4).map((chat) => `${chat.id}:${chatTime(chat)}`).join("|");
  if (pageChatId === key) return;
  pageChatId = key;
  const found = await latestStory();
  if (!found) {
    pageMeta.textContent = "";
    pageBox.replaceChildren(h("p", { class: "mf-home__empty", text: "대화를 시작하면 마지막 쪽이 여기에 꽂혀요." }));
    pageMore.hidden = true;
    return;
  }
  const { chat, count, story } = found;
  pageMore.hidden = false;
  pageMore.onclick = () => void openChatById(chat.id);
  pageMeta.textContent = [chatName(chat), `쪽 ${count}`].join(" · ");
  pageBox.replaceChildren(...printParagraphs(story.content));
}

function mountHome() {
  const hub = doc.querySelector('[data-component="HomeBrowserHub"]');
  if (!hub) return;
  if (home.parentElement !== hub) hub.append(home);
  const band = home.querySelector(".mf-home__band-clock");
  band.replaceChildren(h("div", { class: "mf-cover__time", text: clockTime.textContent }), h("div", { class: "mf-cover__date", text: clockDate.textContent }));
}

// ── Chat page head: chapter mark, chat name, page count ──

const headName = h("span", { class: "mf-chat-head__name" });
const headMeta = h("span", { class: "mf-chat-head__meta" });
const chatHead = h("div", { class: "mf-ui mf-chat-head", "aria-hidden": "true" }, h("span", { class: "mf-chat-head__num", text: "II" }), headName, headMeta);
cleanups.push(() => chatHead.remove());
let headChatId = null;
let artReady = false; // 그림 프리셋 구역(아래쪽)이 준비되기 전에 첫 화면을 그릴 수 있다

function mountChatHead() {
  const area = doc.querySelector('[data-component="ChatArea.Roleplay"]');
  const id = readOpenChatId();
  if (!area || !id) {
    chatHead.remove();
    return;
  }
  if (chatHead.parentElement !== area) area.prepend(chatHead);
  if (artReady) syncArtChip();
  if (headChatId === id) return;
  headChatId = id;
  headName.textContent = chatName(chats.find((chat) => chat.id === id));
  headMeta.textContent = "";
  void loadRecentMessages(id, 1).then(({ count }) => {
    if (headChatId === id && count) headMeta.textContent = `쪽 ${count}`;
  });
}

// ── Which screen is showing ──

const shown = (el) => {
  if (!el) return false;
  const box = el.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
};

// 화면 판단은 화면이 바뀔 때마다 하므로 배치 계산(getBoundingClientRect) 없이 한다. 이 페이지는 배치 계산 한 번이 0.2~0.5초라,
// 그 시간만큼 마리나라 원래 홈이 보였다가 FRAME 홈으로 바뀌었다. checkVisibility는 스타일만 본다.
const visible = (el) => !!el && (typeof el.checkVisibility === "function" ? el.checkVisibility() : shown(el));
function currentScreen() {
  if (visible(doc.querySelector('[data-component="HomeBrowserHub"]'))) return "home";
  if ([...doc.querySelectorAll('[data-component^="ChatArea"]')].some(visible)) return "chat";
  return "other";
}

function activeTab(screen) {
  const panel = openPanel() ?? lastPanel;
  if (panel && LIBRARY.includes(panel)) return "library";
  if (panel && TOOLS.includes(panel)) return "tools";
  if (panel === "settings") return "settings";
  if (screen === "chat" || (screen === "home" && root.dataset.mfView === "chats")) return "chat";
  if (screen === "home" && ["notes", "connections", "art"].includes(root.dataset.mfView)) return "tools";
  if (screen === "home" && ["library", "lorebooks", "presets"].includes(root.dataset.mfView)) return "library";
  if (screen === "home") return "home";
  return null;
}

// 마리나라의 「오른쪽 패널이 전체 화면으로 떠 있음」 (2.5.2: 오른쪽 자리, 2.5.3: 열려 있는 사이드바 자리 안의 패널)
const PANEL_OPEN_SELECTOR =
  '[data-component="RightPanelDesktopSlot"][aria-hidden="false"], [data-component="SidebarSlot"][aria-hidden="false"] [data-component="RightPanelDesktop"][aria-hidden="false"]';
const panelOverlayOpen = () => !!doc.querySelector(PANEL_OPEN_SELECTOR);
const DETAIL_SELECTOR = '[data-component="DetailEditor"], [data-component="MobileDetailSheet"]';
let centerSeen = null; // { chat, detail }: 지난번에 본 가운데 화면 상태 (처음 한 번은 기준만 잡는다)

// 패널이 전체 화면으로 떠 있는 동안 가운데 화면에 새 대화방이 열리거나 편집창이 새로 열리면, 그게 패널 뒤에 가려지지 않게 패널을 닫는다.
// 패널을 나중에 여는 경우(대화방·편집창이 그대로)는 건드리지 않는다.
function closePanelForCenter() {
  const chat = readOpenChatId();
  const detail = !!doc.querySelector(DETAIL_SELECTOR);
  const prev = centerSeen;
  centerSeen = { chat, detail };
  if (!prev || trackScreen.hold) return;
  const chatChanged = !!chat && chat !== prev.chat;
  const detailOpened = detail && !prev.detail;
  if ((chatChanged || detailOpened) && panelOverlayOpen()) engine("closeRightPanel")?.();
}

let lastPanelClick = { at: 0, screen: null };
let refreshQueued = false;
function refresh() {
  refreshQueued = false;
  const screen = currentScreen();
  if (
    screen === "other" &&
    !trackScreen.hold &&
    lastPanelClick.screen !== "other" &&
    Date.now() - lastPanelClick.at < 1500 &&
    panelOverlayOpen()
  ) {
    lastPanelClick.at = 0;
    engine("closeRightPanel")?.();
  }
  closePanelForCenter();
  // 패널이 화면을 덮는 동안 떠 있는 창 버튼을 숨기는 표시. 예전에는 CSS의 :root:has(…)로 했는데, 그건 문서 어디서든
  // 아이콘(aria-hidden)이 하나 생길 때마다 문서 전체를 다시 훑게 만들어서 창을 열고 설정을 바꿀 때 느려졌다.
  root.toggleAttribute("data-mf-overpanel", panelOverlayOpen() || !!doc.querySelector('[data-component="RightPanelMobile"]'));
  if (root.dataset.mfScreen !== screen) root.dataset.mfScreen = screen;
  if (screen === "home") mountHome();
  if (screen === "chat") mountChatHead();
  const active = activeTab(screen);
  for (const [id, button] of Object.entries(tabButtons)) {
    if (id === active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  renderTasks();
  queueHighlight();
  trackScreen();
}
const queueRefresh = () => {
  if (refreshQueued) return;
  refreshQueued = true;
  marinara.setTimeout(refresh, 80);
};

// ── 「Quotes」 in chats get the accent marker, drawn with the CSS Custom Highlight
// API so Marinara's message elements are never changed. ──

const QUOTE = /「[^」\n]{1,200}」|『[^』\n]{1,200}』/g;
const canHighlight = typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight !== "undefined";
// 메시지마다 (글 내용 → 범위들)을 기억해 두고, 바뀐 메시지만 다시 훑는다. 예전에는 창을 열고 닫거나 글이 써질 때마다
// 모든 메시지의 글자를 처음부터 끝까지 다시 훑어서 채팅이 길수록 버벅였다.
const quoteCache = new WeakMap(); // 메시지 글 요소 → { text, ranges }
let quoteSeen = []; // 지난번에 칠한 메시지 글 요소들
let quoteDisposed = false;
function quoteRangesOf(content) {
  const text = content.textContent || "";
  const hit = quoteCache.get(content);
  // 글이 같아도 React가 글 노드를 바꿔 끼웠으면 범위가 끊어지므로, 범위가 아직 이 메시지 안에 붙어 있는지도 본다.
  if (hit && hit.text === text && hit.ranges.every((r) => r.startContainer.isConnected && content.contains(r.startContainer))) return { ranges: hit.ranges, fresh: false };
  const ranges = [];
  if (text.includes("「") || text.includes("『")) {
    const walker = doc.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const value = node.nodeValue;
      if (!value || (!value.includes("「") && !value.includes("『"))) continue;
      for (const match of value.matchAll(QUOTE)) {
        const range = new Range();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        ranges.push(range);
      }
    }
  }
  quoteCache.set(content, { text, ranges });
  return { ranges, fresh: true };
}
function highlightQuotes() {
  if (!canHighlight || quoteDisposed) return;
  const contents = [...doc.querySelectorAll(".mari-message-content")];
  const ranges = [];
  let changed = contents.length !== quoteSeen.length;
  contents.forEach((content, i) => {
    const got = quoteRangesOf(content);
    if (got.fresh || quoteSeen[i] !== content) changed = true;
    ranges.push(...got.ranges);
  });
  if (!changed) return; // 아무 메시지도 안 바뀌었으면 다시 칠하지 않는다
  quoteSeen = contents;
  CSS.highlights.set("mf-quote", new Highlight(...ranges));
}
// 화면 전환 직후(창이 움직이는 동안)에는 피하고, 브라우저가 한가할 때 한 번만 칠한다.
let quoteTimer = 0;
function queueHighlight() {
  if (!canHighlight || quoteTimer || quoteDisposed) return;
  quoteTimer = marinara.setTimeout(() => {
    quoteTimer = 0;
    const run = () => {
      if (!quoteDisposed) highlightQuotes();
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 1500 });
    else run(); // 아이폰 사파리 등 requestIdleCallback이 없는 곳
  }, 400);
}
if (canHighlight)
  cleanups.push(() => {
    quoteDisposed = true;
    quoteSeen = [];
    CSS.highlights.delete("mf-quote");
  });

// ── Start ──

const SCREEN_ROOTS = '[data-component="HomeBrowserHub"], [data-component^="ChatArea"]';

cleanups.push(
  bodyHub.subscribe(
    (records) => {
      let onlyText = false;
      for (const record of records) {
        // 마리나라 홈이나 대화방이 새로 생긴 순간에는 기다리지 않고 바로(그림이 그려지기 전에) FRAME 화면으로 바꾼다.
        for (const node of record.addedNodes) {
          if (node instanceof Element && !node.closest("#mf-root, .mf-home") && (node.matches(SCREEN_ROOTS) || node.querySelector(SCREEN_ROOTS))) {
            refresh();
            return;
          }
        }
      }
      for (const record of records) {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        if (target?.closest("#mf-root, .mf-home")) continue;
        // 답장이 써지는 동안 생기는 메시지 글자 변화는 인용 표시만 다시 하면 된다. 화면 전체를 다시 살필 필요는 없다.
        if (target?.closest(".mari-message-content")) {
          onlyText = true;
          continue;
        }
        queueRefresh();
        return;
      }
      if (onlyText) queueHighlight();
    },
    { childList: true, characterData: true, attrs: ["aria-pressed", "data-active", "aria-hidden"] },
  ),
);

renderNote();
applyCover();
await loadChats();
renderRecent();
refresh();
void renderPage();

// Chats change while you write; the home page and taskbar catch up now and then.
marinara.setInterval(async () => {
  await loadChats();
  renderRecent();
  renderTasks();
  if (root.dataset.mfScreen === "home") void renderPage();
}, 30000);

marinara.onCleanup(() => {
  closeSlips();
  for (const cleanup of cleanups.splice(0).reverse()) {
    try {
      cleanup();
    } catch (error) {
      marinara.log.warn("MARINARA FRAME: cleanup failed", error);
    }
  }
});

// ── Library shelf: character and persona cards, a hero at the top of each list,
// and a character viewer that opens instead of the editor. Marinara's own rows
// stay where they are (the CSS lays them out as cards); the viewer's 편집 button
// hands the click back to the row, so the stock editor opens as before. ──

const TONES = [
  { tile: "#f3d9cc", glyph: "#e2b39f", cover: "#7d645e", side: "#8c726b" },
  { tile: "#dde4f1", glyph: "#b3c1dd", cover: "#5d6a85", side: "#6b7893" },
  { tile: "#dde9dc", glyph: "#b2cbb4", cover: "#5f7a63", side: "#6d8872" },
  { tile: "#f3e7c9", glyph: "#dcc38a", cover: "#8a7550", side: "#988360" },
  { tile: "#e9e0f0", glyph: "#c6b3d6", cover: "#75648a", side: "#83729a" },
  { tile: "#d9eaec", glyph: "#a9cbd0", cover: "#547a80", side: "#628890" },
];
const toneIndex = (name) => {
  let hash = 0;
  for (const char of name || "?") hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return hash % TONES.length;
};

const HEART = ["M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"];
const PERSON = ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4 21c0-4 3.6-7 8-7s8 3 8 7"];
const glyph = (size) => h("span", { class: "mf-glyph", "aria-hidden": "true" }, svg(PERSON, size));

const parseCard = (row) => {
  let data = row?.data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch {
      data = {};
    }
  }
  return data && typeof data === "object" ? data : {};
};
const clip = (text, max) => {
  const value = String(text ?? "").replace(/\*\*|__|~~|`/g, "").trim();
  return value.length > max ? `${value.slice(0, max).trimEnd()}…` : value;
};
const formatDay = (value) => {
  const ms = typeof value === "number" ? value : Date.parse(value ?? "");
  if (!ms) return "";
  const date = new Date(ms);
  return `${date.getFullYear()}. ${date.getMonth() + 1}. ${date.getDate()}.`;
};

let characters = [];
let charactersAt = 0;
// 마리나라 2.5.3부터 GET /api/characters가 전체 배열 대신 한 번에 최대 100명씩 {items, limit, offset, hasMore}로 답한다.
// (2.5.2는 배열) 둘 다 읽을 수 있게 페이지를 끝까지 모은다.
async function fetchAllCharacterRows() {
  const rows = [];
  const seen = new Set();
  let offset = 0;
  for (let page = 0; page < 500; page += 1) {
    const response = await marinara.fetch(`/api/characters?limit=100&offset=${offset}`);
    if (!response.ok) return page === 0 ? [] : rows;
    const body = await response.json();
    if (Array.isArray(body)) return body; // 페이지 없이 전체 배열로 주는 버전
    const items = Array.isArray(body?.items) ? body.items : [];
    for (const row of items) {
      const id = row?.id;
      if (id !== undefined && seen.has(id)) continue;
      if (id !== undefined) seen.add(id);
      rows.push(row);
    }
    if (!body?.hasMore || items.length === 0) break;
    offset = (Number(body.offset) || offset) + items.length;
  }
  return rows;
}

async function loadCharacters(force) {
  if (!force && characters.length && Date.now() - charactersAt < 60000) return characters;
  try {
    const list = await fetchAllCharacterRows();
    if (Array.isArray(list)) {
      characters = list.map((row) => ({ ...row, card: parseCard(row) }));
      charactersAt = Date.now();
    }
  } catch (error) {
    marinara.log.warn("MARINARA FRAME: could not load characters", error);
  }
  return characters;
}

let personas = [];
async function loadPersonas() {
  try {
    const list = await marinara.fetch("/api/characters/personas/list").then((response) => (response.ok ? response.json() : []));
    if (Array.isArray(list)) personas = list;
  } catch (error) {
    marinara.log.warn("MARINARA FRAME: could not load personas", error);
  }
  return personas;
}

const characterRow = (id) => doc.querySelector(`[data-touch-drag-card="character"][data-character-id="${CSS.escape(id)}"]`);
const rowName = (row) => row.querySelector(".text-sm.font-medium, [data-character-row-name]")?.textContent.trim() ?? "";
const rowAvatar = (row) => row?.querySelector(".mari-avatar-placeholder img")?.getAttribute("src") || "";
const chatsWith = (id) => recentChats().filter((chat) => Array.isArray(chat.characterIds) && chat.characterIds.includes(id));

// Icon-only tool buttons keep their words as tooltips.
function titleTools() {
  for (const button of doc.querySelectorAll('[data-component="RightPanel"] :is(.mari-chrome-segmented, .flex.gap-2:has(> .mari-panel-gradient-button)) > button, [data-component="RightPanel"] .mari-chrome-control--small:only-child')) {
    if (button.title || button.getAttribute("aria-label")) continue;
    const text = button.textContent.trim();
    if (text) button.title = text;
  }
}

// Cards take one of six soft tones from the name, like book cloth.
function toneRows() {
  for (const row of doc.querySelectorAll('[data-touch-drag-card="character"], [data-touch-drag-card="persona"]')) {
    const tone = String(toneIndex(rowName(row)));
    if (row.dataset.mfTone !== tone) row.dataset.mfTone = tone;
  }
}

// ── Hero at the top of the list ──

const charHero = h("section", { class: "mf-ui mf-hero", "aria-label": "오늘의 캐릭터" });
const personaHero = h("section", { class: "mf-ui mf-hero", "aria-label": "지금 쓰는 페르소나" });
cleanups.push(() => {
  charHero.remove();
  personaHero.remove();
});

function heroTile(name, src) {
  const tone = TONES[toneIndex(name)];
  const tile = h("div", { class: "mf-hero__tile", style: `background:${tone.tile};color:${tone.glyph}` });
  if (src) {
    const img = h("img", { src, alt: "", loading: "lazy" });
    img.addEventListener("error", () => tile.replaceChildren(glyph(56)), { once: true });
    tile.append(img);
  } else {
    tile.append(glyph(56));
  }
  return tile;
}

let charHeroKey = "";
async function renderCharHero(scroll) {
  if (charHero.parentElement !== scroll) scroll.prepend(charHero);
  const list = await loadCharacters();
  const day = new Date().toDateString();
  const key = `${day}|${list.length}`;
  if (charHeroKey === key) return;
  charHeroKey = key;
  if (!list.length) {
    charHero.replaceChildren(heroTile("", ""), h("div", { class: "mf-hero__text" }, h("span", { class: "mf-hero__kicker", text: "PICK OF THE DAY" }), h("h3", { class: "mf-hero__name", text: "캐릭터가 아직 없어요" }), h("p", { class: "mf-hero__desc", text: "새로 만들거나 카드를 가져와 시작해 보세요." })));
    return;
  }
  let seed = 0;
  for (const char of day) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const pick = list[seed % list.length];
  const name = pick.card.name || "이름 없음";
  const count = chatsWith(pick.id).length;
  charHero.replaceChildren(
    heroTile(name, pick.avatarPath || rowAvatar(characterRow(pick.id))),
    h(
      "div",
      { class: "mf-hero__text" },
      h("span", { class: "mf-hero__kicker", text: "PICK OF THE DAY" }),
      h("h3", { class: "mf-hero__name", text: name }),
      h("p", { class: "mf-hero__desc", text: clip(pick.card.creator_notes || pick.comment || pick.card.description, 120) || "아직 소개가 없어요." }),
      h("p", { class: "mf-hero__meta", text: count ? `대화 ${count}개` : "아직 나눈 대화가 없어요" }),
      h("div", { class: "mf-hero__actions" }, h("button", { type: "button", class: "mf-btn mf-btn--primary", text: "정보 보기", onClick: () => openViewer(pick.id) })),
    ),
  );
}

let personaHeroKey = "";
async function renderPersonaHero(scroll) {
  if (personaHero.parentElement !== scroll) scroll.prepend(personaHero);
  const list = await loadPersonas();
  const lastUsed = recentChats().find((chat) => chat.personaId)?.personaId;
  const active = list.find((persona) => persona.isActive) ?? list.find((persona) => persona.id === lastUsed) ?? null;
  const key = active ? `${active.id}|${active.updatedAt}` : `none|${list.length}`;
  if (personaHeroKey === key) return;
  personaHeroKey = key;
  // Marinara has no global persona any more: each chat keeps its own, picked in chat settings › 페르소나.
  const howTo = h("p", { class: "mf-hero__meta", text: "페르소나는 대화마다 따로 정해요. 대화를 연 뒤 채팅 설정 › 페르소나에서 고르세요." });
  if (!active) {
    personaHero.replaceChildren(heroTile("", ""), h("div", { class: "mf-hero__text" }, h("span", { class: "mf-hero__kicker", text: "PERSONA" }), h("h3", { class: "mf-hero__name", text: "아직 페르소나를 쓴 대화가 없어요" }), howTo));
    return;
  }
  const count = chats.filter((chat) => chat.personaId === active.id).length;
  const personaRow = [...doc.querySelectorAll('[data-touch-drag-card="persona"]')].find((row) => rowName(row) === active.name);
  const avatarSrc = active.avatarPath || active.avatar || rowAvatar(personaRow);
  personaHero.replaceChildren(
    heroTile(active.name, avatarSrc),
    h(
      "div",
      { class: "mf-hero__text" },
      h("span", { class: "mf-hero__kicker", text: active.isActive ? "NOW PLAYING AS" : "LAST PLAYED AS" }),
      h("h3", { class: "mf-hero__name", text: active.name }),
      h("p", { class: "mf-hero__desc", text: clip(active.comment || active.description, 120) || "아직 소개가 없어요." }),
      h("p", { class: "mf-hero__meta", text: count ? `대화 ${count}개에 쓰는 중` : "아직 쓴 대화가 없어요" }),
      howTo,
      h(
        "div",
        { class: "mf-hero__actions" },
        h("button", {
          type: "button",
          class: "mf-btn mf-btn--primary",
          text: "프로필 편집",
          onClick: () => {
            const row = [...doc.querySelectorAll('[data-touch-drag-card="persona"]')].find((r) => rowName(r) === active.name);
            row?.click();
            marinara.setTimeout(() => engine("closeRightPanel")?.(), 80);
          },
        }),
      ),
    ),
  );
}

// ── Character viewer ──

let passThrough = false;
let viewerClose = null;

function closeViewer() {
  viewerClose?.();
  viewerClose = null;
  closeViewer.charId = null;
}
cleanups.push(closeViewer);

function section(title, text) {
  if (!String(text ?? "").trim()) return null;
  return h("section", { class: "mf-viewer__section" }, h("h4", { text: title }), h("p", { text: clip(text, 1600) }));
}

async function openViewer(id) {
  closeViewer();
  closeSlips();
  const list = await loadCharacters();
  const char = list.find((item) => item.id === id);
  if (!char) {
    passThrough = true;
    characterRow(id)?.click();
    passThrough = false;
    return;
  }
  const card = char.card;
  const name = card.name || "이름 없음";
  const tone = TONES[toneIndex(name)];
  const row = characterRow(id);
  const avatar = char.avatarPath || rowAvatar(row);
  const tokens = row?.querySelector('[title*="토큰"], [title*="token"]')?.textContent.trim() ?? "";
  const tags = Array.isArray(card.tags) ? card.tags.filter(Boolean) : [];
  const ext = card.extensions ?? {};
  const own = chatsWith(id);

  const edit = async () => {
    closeViewer();
    // Straight into Marinara's character editor (the character panel holds the
    // action, so it may open for a moment to fetch it).
    const open = await engineSoon("openCharacterDetail");
    if (open) {
      hideView();
      engine("closeRightPanel")?.();
      open(id);
      marinara.setTimeout(refresh, 150);
      return;
    }
    const target = characterRow(id);
    if (!target) return openStock("characters");
    passThrough = true;
    target.click();
    passThrough = false;
    marinara.setTimeout(() => engine("closeRightPanel")?.(), 80);
  };

  const goChat = (chatId) => {
    closeViewer();
    void openChatById(chatId);
  };
  const startNew = () => {
    closeViewer();
    void startWith(char);
  };
  const modeLabel = (chat) => (modeDot(chat.mode) === "rp" ? "롤플레이" : modeDot(chat.mode) === "game" ? "게임" : "대화");

  // The picture: big and rounded on the left, like a cover on a shelf.
  const art = h("div", { class: "mf-viewer__art", style: `background:${tone.side}` });
  if (avatar) art.append(h("img", { src: avatar, alt: "" }));
  else art.append(h("span", { class: "mf-viewer__art-glyph" }, svg(PERSON, 96)));

  // Favorite: the same flag Marinara's editor sets.
  const heart = h("button", { type: "button", class: "mf-viewer__round mf-viewer__heart", "aria-pressed": String(!!ext.fav), "aria-label": "즐겨찾기", title: "즐겨찾기" }, svg(HEART, 18));
  heart.addEventListener("click", async () => {
    const next = !(heart.getAttribute("aria-pressed") === "true");
    heart.setAttribute("aria-pressed", String(next));
    heart.disabled = true;
    try {
      await saveCharExtensions(id, { ...ext, fav: next });
      ext.fav = next;
      card.extensions = { ...ext };
    } catch (error) {
      heart.setAttribute("aria-pressed", String(!next));
      marinara.log.warn("MARINARA FRAME: could not change the favorite", error);
    }
    heart.disabled = false;
  });

  const tagline = String(card.creator_notes || card.description || "").replace(/[*_~`#>]+/g, "").split(/\n+/).map((line) => line.trim()).find(Boolean) ?? "";
  const chips = tags.slice(0, 5);
  const hashes = tags.slice(5, 16);
  const stat = (path, text, label) => (text ? h("span", { class: "mf-viewer__stat", title: label }, svg(path, 15), text) : null);

  // Play row: continue the latest chat (▾ lists the others) or start a new one.
  let menu = null;
  const closeMenu = () => {
    menu?.remove();
    menu = null;
  };
  const play = h("div", { class: "mf-viewer__play" });
  if (own.length) {
    const caret = h("button", { type: "button", class: "mf-viewer__play-caret", "aria-label": "다른 대화 고르기", "aria-expanded": "false" }, svg(["M6 9l6 6 6-6"], 14));
    caret.addEventListener("click", (event) => {
      event.stopPropagation();
      if (menu) {
        closeMenu();
        caret.setAttribute("aria-expanded", "false");
        return;
      }
      caret.setAttribute("aria-expanded", "true");
      menu = h(
        "div",
        { class: "mf-viewer__menu", role: "menu" },
        own.slice(0, 8).map((chat) =>
          h("button", { type: "button", role: "menuitem", class: "mf-viewer__menu-item", onClick: () => goChat(chat.id) }, h("b", { text: chatName(chat) }), h("small", { text: `${modeLabel(chat)} · ${relativeTime(chatTime(chat))}` })),
        ),
      );
      play.append(menu);
    });
    play.append(
      h("button", { type: "button", class: "mf-viewer__play-main", title: "이어서 읽기", onClick: () => goChat(own[0].id) }, h("span", { class: "mf-viewer__play-label", text: chatName(own[0]) }), h("small", { text: "이어서 읽기" })),
      caret,
      h("button", { type: "button", class: "mf-viewer__play-new", text: "새 대화", onClick: startNew }),
    );
  } else play.append(h("button", { type: "button", class: "mf-viewer__play-main mf-viewer__play-main--only", onClick: startNew }, h("span", { class: "mf-viewer__play-label", text: "새 대화 시작" }), h("small", { text: `${name}와(과) 첫 장을 열어요` })));

  const coverBlock = h(
    "div",
    { class: "mf-viewer__top" },
    art,
    h(
      "div",
      { class: "mf-viewer__info" },
      h(
        "div",
        { class: "mf-viewer__head" },
        h("h2", { class: "mf-viewer__name", text: name }),
        heart,
        h("button", { type: "button", class: "mf-viewer__round", "aria-label": "편집", title: "편집", onClick: edit }, svg(NIB, 17)),
      ),
      card.creator || card.character_version
        ? h(
            "div",
            { class: "mf-viewer__maker" },
            card.creator ? h("span", { class: "mf-viewer__maker-face", "aria-hidden": "true", text: Array.from(card.creator)[0] }) : null,
            card.creator ? h("b", { text: clip(card.creator, 40) }) : null,
            card.character_version ? h("span", { class: "mf-viewer__ver", text: `v${card.character_version}` }) : null,
          )
        : null,
      tagline ? h("p", { class: "mf-viewer__tagline", text: clip(tagline, 140) }) : null,
      chips.length ? h("div", { class: "mf-viewer__chips" }, chips.map((tag) => h("span", { text: tag }))) : null,
      hashes.length ? h("div", { class: "mf-viewer__hashes" }, hashes.map((tag) => h("span", { text: `#${tag}` }))) : null,
      h(
        "div",
        { class: "mf-viewer__stats" },
        stat(["M4 5h16v11H8l-4 4z"], `${own.length}`, "나눈 대화"),
        stat(["M4 6h16", "M4 12h10", "M4 18h13"], tokens, "토큰"),
        stat(["M12 7v5l3 2", "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z"], own.length ? relativeTime(chatTime(own[0])) : "", "마지막 대화"),
      ),
      play,
    ),
  );

  const chatList = own.length
    ? h(
        "ol",
        { class: "mf-viewer__chats" },
        own.slice(0, 20).map((chat, index) =>
          h(
            "li",
            null,
            h(
              "button",
              { type: "button", class: "mf-viewer__chat", onClick: () => goChat(chat.id) },
              h("span", { class: "mf-viewer__chat-no", text: String(index + 1).padStart(2, "0") }),
              h("span", { class: `mf-viewer__chat-mode mf-viewer__chat-mode--${modeDot(chat.mode)}`, text: modeLabel(chat) }),
              h("span", { class: "mf-viewer__chat-name", text: chatName(chat) }),
              h("span", { class: "mf-viewer__chat-date", text: formatDay(chatTime(chat)) }),
            ),
          ),
        ),
      )
    : h("p", { class: "mf-viewer__empty", text: `아직 ${name}와(과) 나눈 대화가 없어요.` });

  const facts = [
    own.length ? ["처음 만남", formatDay(Math.min(...own.map((chat) => Date.parse(chat.createdAt ?? "") || chatTime(chat))))] : null,
    own.length ? ["마지막 대화", relativeTime(chatTime(own[0]))] : null,
    char.createdAt ? ["만든 날", formatDay(char.createdAt)] : null,
    char.updatedAt ? ["고친 날", formatDay(char.updatedAt)] : null,
  ].filter(Boolean);
  const aboutPane = h("div", { class: "mf-viewer__pane", role: "tabpanel" });
  const renderAbout = () => {
    const intro = String(ext[INTRO_KEY] ?? "").trim();
    const plain = !intro;
    aboutPane.replaceChildren(
      ...[
        h(
          "div",
          { class: "mf-viewer__about-bar" },
          h("span", { class: "mf-viewer__about-hint", text: intro ? "직접 꾸민 소개" : "소개를 HTML로 꾸며 둘 수 있어요" }),
          h(
            "button",
            {
              type: "button",
              class: "mf-viewer__about-edit",
              onClick: () =>
                openIntroEditor(name, intro, async (html) => {
                  await saveCharExtensions(id, { ...ext, [INTRO_KEY]: html });
                  ext[INTRO_KEY] = html;
                  card.extensions = { ...ext };
                  renderAbout();
                }),
            },
            svg(NIB, 14),
            intro ? "소개 고치기" : "소개 쓰기",
          ),
        ),
        intro ? introFrame(intro, name) : null,
        plain && card.creator_notes ? h("p", { class: "mf-viewer__notes", text: clip(card.creator_notes, 1200) }) : null,
        plain && card.first_mes ? h("h4", { class: "mf-viewer__subhead", text: "첫 장면" }) : null,
        plain && card.first_mes ? h("blockquote", { class: "mf-viewer__scene", text: clip(String(card.first_mes).replace(/[*_~`#>]+/g, "").replace(/\s+/g, " ").trim(), 320) }) : null,
        facts.length ? h("dl", { class: "mf-viewer__facts" }, facts.map(([label, value]) => h("div", null, h("dt", { text: label }), h("dd", { text: value })))) : null,
        plain && !card.creator_notes && !card.first_mes ? h("p", { class: "mf-viewer__empty", text: "아직 소개가 없어요." }) : null,
      ].filter(Boolean),
    );
  };
  renderAbout();
  const talkPane = h("div", { class: "mf-viewer__pane", role: "tabpanel" }, chatList);

  const detailParts = [section("설명", card.description), section("성격", card.personality), section("시나리오", card.scenario), section("첫 메시지", card.first_mes)].filter(Boolean);
  const detailPane = h(
    "div",
    { class: "mf-viewer__pane", role: "tabpanel" },
    detailParts.length ? detailParts : h("p", { class: "mf-viewer__empty", text: "아직 작성된 세부 정보가 없어요." }),
  );

  const panes = [aboutPane, talkPane, detailPane];
  const tabButtons = [];
  const tabList = h("div", { class: "mf-viewer__tabs", role: "tablist", "aria-label": "정보 보기" });
  const pick = (index) => {
    tabButtons.forEach((item, i) => item.setAttribute("aria-selected", i === index ? "true" : "false"));
    panes.forEach((pane, i) => (pane.hidden = i !== index));
  };
  [
    ["소개", ""],
    ["대화 이어가기", own.length ? String(own.length) : ""],
    ["세부 정보", ""],
  ].forEach(([label, count], index) => {
    const button = h("button", { type: "button", role: "tab", class: "mf-viewer__tab", onClick: () => pick(index) }, label, count ? h("em", { text: count }) : null);
    tabButtons.push(button);
    tabList.append(button);
  });
  pick(own.length ? 1 : 0);

  const closeButton = h("button", { type: "button", class: "mf-viewer__close", "aria-label": "닫기", onClick: closeViewer }, svg(["M6 6l12 12", "M18 6L6 18"], 16));
  const scroll = h("div", { class: "mf-viewer__scroll" }, coverBlock, h("div", { class: "mf-viewer__body" }, tabList, ...panes));
  const dialog = h(
    "div",
    { class: "mf-viewer", role: "dialog", "aria-modal": "true", "aria-label": `${name} 정보`, onClick: (event) => menu && !event.target.closest?.(".mf-viewer__menu") && closeMenu() },
    h(
      "div",
      { class: "mf-viewer__titlebar" },
      avatar ? h("img", { class: "mf-viewer__mini", src: avatar, alt: "" }) : h("span", { class: "mf-viewer__mini", style: `background:${tone.side}`, "aria-hidden": "true" }),
      h("span", { class: "mf-viewer__title", text: name }),
      closeButton,
    ),
    scroll,
  );
  const backdrop = h("div", { class: "mf-ui mf-viewer-backdrop", onClick: (event) => event.target === backdrop && closeViewer() }, dialog);
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeViewer();
    }
  };
  doc.addEventListener("keydown", onKey, true);
  doc.body.append(backdrop);
  closeButton.focus({ preventScroll: true });
  closeViewer.charId = id;
  viewerClose = () => {
    doc.removeEventListener("keydown", onKey, true);
    backdrop.remove();
  };
}

// ── HTML intro: written per character, kept in the card's extensions so it travels
// with the card and every device on the server sees it. It is shown in a sandboxed
// frame: its own <style> works, scripts never run. ──

const INTRO_KEY = "frame_intro";

async function saveCharExtensions(id, extensions) {
  await api(`/api/characters/${encodeURIComponent(id)}`, "PATCH", { data: { extensions }, skipVersionSnapshot: true });
  void loadCharacters(true).then(() => refresh());
}

function introDoc(html, name) {
  const css = getComputedStyle(root);
  const look = (key, fallback) => css.getPropertyValue(key).trim() || fallback;
  const body = String(html).replace(/\{\{char\}\}/gi, name).replace(/\{\{user\}\}/gi, "당신");
  return `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>
html,body{margin:0;padding:0;background:transparent}
body{font-family:${look("--mf-font", "sans-serif")};color:${look("--mf-ink", "#2b2824")};font-size:14px;line-height:1.75;overflow-wrap:anywhere}
img,video,iframe{max-width:100%;height:auto}
a{color:${look("--mf-accent", "#c96f5a")}}
</style></head><body>${body}</body></html>`;
}

/** A frame as tall as its content. */
function introFrame(html, name, className = "mf-viewer__intro") {
  const frame = h("iframe", { class: className, title: `${name} 소개`, sandbox: "allow-same-origin allow-popups allow-popups-to-escape-sandbox", referrerpolicy: "no-referrer" });
  frame.srcdoc = introDoc(html, name);
  let watch = null;
  const fit = () => {
    const page = frame.contentDocument?.documentElement;
    if (page) frame.style.height = `${Math.max(40, page.scrollHeight)}px`;
  };
  frame.addEventListener("load", () => {
    watch?.disconnect();
    fit();
    const body = frame.contentDocument?.body;
    if (body && typeof ResizeObserver === "function") {
      watch = new ResizeObserver(fit);
      watch.observe(body);
    }
    frame.contentDocument?.addEventListener("load", fit, true);
  });
  return frame;
}

const INTRO_SAMPLE = (name) => `<style>
  .intro { padding: 20px 22px; border-radius: 16px; background: #f6f1ea; }
  .intro h2 { margin: 0 0 4px; font-size: 22px; }
  .intro .sub { margin: 0 0 14px; color: #8a7f74; font-size: 13px; }
  .intro .line { margin: 16px 0 0; padding-left: 12px; border-left: 3px solid #c96f5a; color: #6b6259; font-style: italic; }
  .intro ul { margin: 12px 0 0; padding-left: 18px; }
</style>
<div class="intro">
  <h2>${name}</h2>
  <p class="sub">한 줄로 캐릭터를 소개해 보세요.</p>
  <p>어떤 이야기를 함께할 수 있는지, 어떤 분위기인지 적어 주세요.</p>
  <ul>
    <li>나이 · 직업</li>
    <li>좋아하는 것</li>
  </ul>
  <p class="line">"대표 대사 한 줄"</p>
</div>`;

/** Writes the HTML intro with a live preview. */
function openIntroEditor(name, current, onSave) {
  const area = h("textarea", { class: "mf-intro-ed__code", spellcheck: "false", "aria-label": "소개 HTML", placeholder: "<p>여기에 소개를 HTML로 써 보세요.</p>" });
  area.value = current || "";
  const preview = h("div", { class: "mf-intro-ed__preview" });
  const status = h("span", { class: "mf-intro-ed__status" });
  const paint = () => {
    const html = area.value.trim();
    preview.replaceChildren(html ? introFrame(html, name, "mf-intro-ed__frame") : h("p", { class: "mf-viewer__empty", text: "쓰는 대로 여기에 보여요." }));
  };
  let timer = 0;
  area.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(paint, 300);
  });
  paint();

  const close = () => {
    clearTimeout(timer);
    window.removeEventListener("keydown", onKey, true);
    backdrop.remove();
  };
  const onKey = (event) => {
    if (event.key !== "Escape") return;
    event.stopImmediatePropagation();
    event.preventDefault();
    close();
  };
  const save = h("button", { type: "button", class: "mf-btn mf-btn--primary", text: "저장" });
  save.addEventListener("click", async () => {
    save.disabled = true;
    status.textContent = "저장하는 중…";
    try {
      await onSave(area.value.trim());
      close();
    } catch (error) {
      marinara.log.warn("MARINARA FRAME: could not save the intro", error);
      status.textContent = "저장하지 못했어요. 다시 해 보세요.";
      save.disabled = false;
    }
  });

  const dialog = h(
    "div",
    { class: "mf-intro-ed", role: "dialog", "aria-modal": "true", "aria-label": `${name} 소개 꾸미기` },
    h(
      "div",
      { class: "mf-intro-ed__head" },
      h("b", { text: "소개 꾸미기" }),
      h("small", { text: "HTML과 <style>을 쓸 수 있어요. {{char}}는 이름, {{user}}는 '당신'으로 바뀌어요. 스크립트는 실행되지 않아요." }),
      h("button", { type: "button", class: "mf-viewer__close", "aria-label": "닫기", onClick: close }, svg(["M6 6l12 12", "M18 6L6 18"], 16)),
    ),
    h(
      "div",
      { class: "mf-intro-ed__body" },
      h("div", { class: "mf-intro-ed__col" }, h("span", { class: "mf-intro-ed__label", text: "HTML" }), area),
      h("div", { class: "mf-intro-ed__col" }, h("span", { class: "mf-intro-ed__label", text: "미리보기" }), preview),
    ),
    h(
      "div",
      { class: "mf-intro-ed__foot" },
      h("button", { type: "button", class: "mf-btn", text: "예시 넣기", onClick: () => { area.value = INTRO_SAMPLE(name); paint(); area.focus(); } }),
      current ? h("button", { type: "button", class: "mf-btn", text: "소개 지우기", onClick: () => { area.value = ""; paint(); } }) : null,
      status,
      h("span", { class: "mf-un__spacer" }),
      h("button", { type: "button", class: "mf-btn", text: "취소", onClick: close }),
      save,
    ),
  );
  const backdrop = h("div", { class: "mf-ui mf-intro-ed-backdrop", onClick: (event) => event.target === backdrop && close() }, dialog);
  window.addEventListener("keydown", onKey, true);
  doc.body.append(backdrop);
  area.focus({ preventScroll: true });
}

// A plain click on a character card opens the viewer; buttons, tags and
// selection mode inside the card keep working as Marinara made them.
listen(
  doc,
  "click",
  (event) => {
    if (passThrough || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const target = event.target instanceof Element ? event.target : null;
    const row = target?.closest('[data-touch-drag-card="character"][data-character-id]');
    if (!row) return;
    if (target.closest("button, a, input, label, .mari-chrome-muted-badge, .mari-chrome-tag")) return;
    if (row.querySelector("button.border-2")) return;
    event.preventDefault();
    event.stopPropagation();
    void openViewer(row.dataset.characterId);
  },
  true,
);

// ── Chat list: counts on the mode tabs; a date and a short line on each row ──

const MODE_OF = { conversation: ["conversation"], roleplay: ["roleplay", "visual_novel"], game: ["game"] };
function dressChatList() {
  const list = doc.querySelector(".mari-chat-sidebar");
  if (!list || !shown(list)) return;
  for (const tab of list.querySelectorAll("[data-chat-mode-tab]")) {
    const modes = MODE_OF[tab.dataset.chatModeTab];
    if (!modes) continue;
    const count = String(chats.filter((chat) => modes.includes(chat.mode)).length);
    if (tab.dataset.mfCount !== count) tab.dataset.mfCount = count;
  }
  const openId = readOpenChatId();
  for (const row of list.querySelectorAll('[role="button"][data-chat-id]')) {
    const chat = chats.find((item) => item.id === row.dataset.chatId);
    if (row.dataset.chatId === openId) row.dataset.mfOpen = "";
    else delete row.dataset.mfOpen;
    const body = row.querySelector(":scope > .min-w-0.flex-1");
    if (!body) continue;
    const tone = String(toneIndex(body.firstElementChild?.textContent.trim() ?? ""));
    if (row.dataset.mfTone !== tone) row.dataset.mfTone = tone;
    if (!chat) continue;
    const time = relativeTime(chatTime(chat));
    const summary = clip(chat.metadata?.summary, 70);
    const key = `${time}|${summary}`;
    if (body.dataset.mfKey === key && body.querySelector(".mf-row-time")) continue;
    body.dataset.mfKey = key;
    body.querySelectorAll(".mf-row-time, .mf-row-sub").forEach((node) => node.remove());
    body.append(
      h("span", { class: "mf-ui mf-row-time", text: time }),
      h("span", { class: "mf-ui mf-row-sub" }, h("b", { text: "▷ 이어서" }), summary || ""),
    );
  }
}
cleanups.push(() => {
  doc.querySelectorAll(".mf-row-time, .mf-row-sub").forEach((node) => node.remove());
  doc.querySelectorAll("[data-mf-key]").forEach((node) => delete node.dataset.mfKey);
  doc.querySelectorAll("[data-mf-open], [data-mf-tone], [data-mf-count]").forEach((node) => {
    delete node.dataset.mfOpen;
    delete node.dataset.mfTone;
    delete node.dataset.mfCount;
  });
});

// ── Keep the shelf in step with whatever panel is open ──

let shelfQueued = false;

// ── 책장 배치 (마리나라 2.5.3) ──
// 2.5.3의 사이드 패널 목록은 화면에 보이는 줄만 그리는 가상 목록이고, 줄마다 카드 하나가 위아래로만 놓인다.
// 그대로는 예전 같은 책장(타일 격자)이 안 되므로, 카드마다 칸(열·행) 위치를 계산해서 옮겨 놓는다.
//  - 줄 하나가 차지하는 칸 높이를 「책장 한 줄 높이 ÷ 열 수」로 맞춰서, 가상 목록이 스크롤 위치에 맞는 카드를 그려 주게 한다.
//  - 목록 전체 높이는 실제 책장 높이로 직접 정한다.
const SHELF_CARD = ':scope > [data-index] > :is([data-touch-drag-card="character"], [data-touch-drag-card="persona"])';
const shelves = new Map(); // 목록 요소 → { gap, mutate, resize, busy }
// 가상 목록은 아직 안 그려 본 줄의 높이를 「추정값」으로 치기 때문에, 목록이 아주 길면 멀리 점프한 스크롤에서 책장 칸이 잠깐 비어 보일 수 있다.
// 실제 가상 스크롤 엔진으로 실험해 보니 100개까지는 비는 곳이 없어서, 그보다 긴 목록은 책장 대신 가로 줄 카드로 둔다.
const SHELF_MAX = 100;
const SHELF_GAP_X = 12;
const SHELF_GAP_Y = 20;
const SHELF_TEXT_H = 58; // 표지 아래 이름·정보 칸 높이

function shelfRowY(row) {
  const m = /translateY\(\s*(-?[\d.]+)px\s*\)/.exec(row.style.transform || "");
  return m ? Number(m[1]) : null;
}

function setShelfVar(el, name, value) {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
}

function clearShelfVars(list) {
  for (const name of ["--mf-shelf-w", "--mf-shelf-h", "--mf-shelf-card-h", "--mf-shelf-total"]) list.style.removeProperty(name);
  for (const row of list.children) {
    row.style?.removeProperty("--mf-x");
    row.style?.removeProperty("--mf-y");
  }
}

function placeShelf(list) {
  const entry = shelves.get(list);
  if (!entry || entry.busy) return;
  const rows = [...list.children].filter((el) => el.hasAttribute("data-index"));
  const width = list.clientWidth;
  if (!rows.length || width < 80) return;
  const total = Number(list.dataset.count) || rows.length;
  if (total > SHELF_MAX) {
    // 너무 긴 목록: 책장 배치를 풀고 가로 줄 카드 모양으로 돌아간다.
    if (list.hasAttribute("data-mf-shelf")) {
      delete list.dataset.mfShelf;
      clearShelfVars(list);
    }
    return;
  }
  if (!list.hasAttribute("data-mf-shelf")) list.dataset.mfShelf = "";
  entry.busy = true;
  try {
    // 예전 격자 규칙과 같은 열 수: 한 칸 최소 150px(좁은 화면은 3열), 칸 사이 12px
    const minTile = Math.min(150, (width - 24) / 3);
    const cols = Math.max(1, Math.floor((width + SHELF_GAP_X) / (minTile + SHELF_GAP_X)));
    const colW = (width - SHELF_GAP_X * (cols - 1)) / cols;
    const cardH = Math.round((colW * 4) / 3) + SHELF_TEXT_H;
    const tile = cardH + SHELF_GAP_Y; // 책장 한 줄이 차지하는 높이
    // 가상 목록이 줄 사이에 두는 간격(gap)은 처음 한 번, 아직 우리가 높이를 바꾸기 전의 두 줄로 읽는다.
    if (entry.gap === undefined && rows.length >= 2) {
      const [a, b] = rows;
      const ya = shelfRowY(a);
      const yb = shelfRowY(b);
      if (ya !== null && yb !== null && Number(b.dataset.index) === Number(a.dataset.index) + 1) {
        const gap = yb - ya - a.getBoundingClientRect().height;
        if (gap >= -0.5 && gap <= 14) entry.gap = Math.max(0, Math.round(gap * 2) / 2);
      }
    }
    const gap = entry.gap ?? 4;
    const slot = Math.max(1, tile / cols - gap); // 줄 하나의 높이
    const count = Number(list.dataset.count) || rows.length;
    const shelfRows = Math.ceil(count / cols);
    setShelfVar(list, "--mf-shelf-w", `${colW}px`);
    setShelfVar(list, "--mf-shelf-h", `${slot}px`);
    setShelfVar(list, "--mf-shelf-card-h", `${cardH}px`);
    setShelfVar(list, "--mf-shelf-total", `${Math.max(0, shelfRows * tile - SHELF_GAP_Y)}px`);
    for (const row of rows) {
      const index = Number(row.dataset.index);
      if (!Number.isFinite(index)) continue;
      setShelfVar(row, "--mf-x", `${(index % cols) * (colW + SHELF_GAP_X)}px`);
      setShelfVar(row, "--mf-y", `${Math.floor(index / cols) * tile}px`);
    }
  } finally {
    entry.busy = false;
  }
}

function releaseShelf(list) {
  const entry = shelves.get(list);
  if (!entry) return;
  entry.mutate.disconnect();
  entry.resize.disconnect();
  shelves.delete(list);
  if (!list.isConnected) return;
  delete list.dataset.mfShelf;
  clearShelfVars(list);
}

function layoutShelves() {
  for (const list of [...shelves.keys()]) if (!list.isConnected) releaseShelf(list);
  for (const list of doc.querySelectorAll('[data-component="RightPanel"] [data-virtual-list]')) {
    if (shelves.has(list) || !list.querySelector(SHELF_CARD)) continue;
    // 줄이 새로 그려지거나 위치 값이 바뀔 때마다 바로(그림 그리기 전에) 다시 배치한다.
    const mutate = new MutationObserver(() => placeShelf(list));
    const resize = new ResizeObserver(() => placeShelf(list));
    shelves.set(list, { gap: undefined, mutate, resize, busy: false });
    // (같은 대상을 observe로 두 번 부르면 앞의 옵션이 덮어써지므로 한 번에 건다.) 줄 style = 가상 목록이 매기는 위치.
    mutate.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-count", "style"] });
    resize.observe(list);
    placeShelf(list);
  }
}
cleanups.push(() => {
  for (const list of [...shelves.keys()]) releaseShelf(list);
});

function refreshShelf() {
  shelfQueued = false;
  layoutShelves();
  toneRows();
  titleTools();
  dressChatList();
  const charScroll = doc.querySelector('[data-component="CharactersPanelScroll"]');
  if (charScroll && shown(charScroll)) void renderCharHero(charScroll);
  else charHero.remove();
  const personaScroll = openPanel() === "personas" ? doc.querySelector('[data-component="RightPanel"] > div > .absolute.inset-0.overflow-y-auto > div') : null;
  if (personaScroll && shown(personaScroll)) void renderPersonaHero(personaScroll);
  else {
    personaHero.remove();
    personaHeroKey = "";
  }
}
cleanups.push(
  bodyHub.subscribe(
    (records) => {
      // 새 목록이 생기면 책장 배치는 기다리지 않고 바로(그림 그리기 전에) 건다. 이미 건 목록은 건너뛰므로 가볍다.
      // (예전엔 0.12초 뒤에 걸어서 서재를 열 때 마리나라 원래 목록이 잠깐 보였다.)
      layoutShelves();
      if (shelfQueued) return;
      for (const record of records) {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        if (target?.closest(".mf-ui, .mf-home")) continue;
        shelfQueued = true;
        marinara.setTimeout(refreshShelf, 120);
        return;
      }
    },
    { childList: true, ignoreMessages: true },
  ),
);
refreshShelf();

// ── Platform home (0.2): a "me" card on the cover (persona, status, one line),
// favorites and recent chats as card rows, the taskbar status and alerts, and
// a cover picture editor. Status and the one line are Marinara's own values:
// the theme reads them from the saved UI state and changes them only through
// the same store actions Marinara's chat-list footer calls. ──

// ── Marinara's own screen actions, found in its React hook snapshots ──

const ENGINE = ["setUserStatusManual", "setUserActivity", "openModal", "closeModal", "setSidebarOpen", "openRightPanel", "closeRightPanel"];
const engineFns = {};
function scanEngine() {
  const host = doc.getElementById("root");
  const key = host ? Object.keys(host).find((name) => name.startsWith("__reactContainer$")) : "";
  let fiber = key ? host[key] : null;
  if (!fiber) return;
  fiber = fiber.stateNode?.current || fiber;
  const wanted = new Set(ENGINE.filter((name) => typeof engineFns[name] !== "function"));
  if (!wanted.size) return;
  const accept = (value) => {
    try {
      if (typeof value === "function") {
        if (wanted.has(value.name)) engineFns[value.name] = value;
        return;
      }
      if (!value || typeof value !== "object" || Array.isArray(value)) return;
      for (const name of wanted) if (typeof value[name] === "function") engineFns[name] = value[name];
    } catch {
      // Exotic snapshots are skipped.
    }
  };
  const stack = [fiber];
  let budget = 0;
  while (stack.length && budget++ < 60000) {
    const node = stack.pop();
    for (let hook = node.memoizedState, index = 0; hook && typeof hook === "object" && index < 200; hook = hook.next, index += 1) {
      accept(hook.memoizedState);
      for (const holder of [hook.queue, hook.memoizedState]) {
        if (!holder || typeof holder !== "object") continue;
        accept(holder.value);
        if (typeof holder.getSnapshot === "function") {
          try {
            accept(holder.getSnapshot());
          } catch {
            // Not a store we need.
          }
        }
      }
    }
    if (ENGINE.every((name) => typeof engineFns[name] === "function")) return;
    if (node.sibling) stack.push(node.sibling);
    if (node.child) stack.push(node.child);
  }
}
function engine(name) {
  if (typeof engineFns[name] !== "function") scanEngine();
  return typeof engineFns[name] === "function" ? engineFns[name] : null;
}

// Some actions are only held by screens that are closed right now (the status
// footer lives in the chat list, the start window in the character panel).
// Those screens are opened for a moment, the action is noted, and they close again.
const ENGINE_HOME = { setUserStatusManual: "sidebar", setUserActivity: "sidebar", openModal: "characters", openCharacterDetail: "characters" };
async function engineSoon(name) {
  let fn = engine(name);
  if (fn) return fn;
  trackScreen.hold = true;
  try {
    return await findEngineSoon(name);
  } finally {
    trackScreen.hold = false;
    trackScreen();
  }
}

async function findEngineSoon(name) {
  let fn = null;
  const place = ENGINE_HOME[name];
  // 마리나라 2.5.3부터 채팅 목록과 오른쪽 패널이 한 자리를 나눠 써서, 하나를 열면 다른 하나가 닫힌다.
  // 잠깐 열었다 닫은 뒤에 원래 보던 쪽(열려 있던 패널 또는 채팅 목록)을 되돌려 놓는다.
  const chatListOpen = () => {
    const panel = doc.querySelector('[data-component="ChatSidebarPanel"]');
    // 2.5.3은 사이드바 자리가 닫혀 있어도 마지막에 쓰던 쪽의 aria-hidden이 false로 남으므로, 위쪽 어디에도 숨김 표시가 없어야 「열림」이다.
    return !!panel && !panel.closest('[aria-hidden="true"]');
  };
  if (place === "sidebar") {
    const setOpen = engine("setSidebarOpen");
    if (!setOpen) return null;
    const wasOpen = chatListOpen();
    const prevPanel = openPanel();
    setOpen(true);
    for (let tries = 0; tries < 25 && !fn; tries += 1) {
      await wait(80);
      fn = engine(name);
    }
    if (prevPanel) engine("openRightPanel")?.(prevPanel);
    else if (!wasOpen) setOpen(false);
  } else if (place) {
    const open = engine("openRightPanel");
    const close = engine("closeRightPanel");
    if (!open || !close) return null;
    const wasOpen = chatListOpen();
    const prevPanel = openPanel();
    open(place);
    for (let tries = 0; tries < 25 && !fn; tries += 1) {
      await wait(80);
      fn = engine(name);
    }
    close();
    if (prevPanel) open(prevPanel);
    else if (wasOpen) engine("setSidebarOpen")?.(true);
  }
  return fn;
}

/** Marinara's saved UI state (status and the one line live here). Marinara writes it
 *  about a second after a change, so a value just set here wins for a few seconds. */
const justSet = {};
let uiRawCache = { text: null, state: {} };
function readUI() {
  let state = {};
  try {
    // 저장된 화면 상태(JSON)가 그대로면 다시 파싱하지 않는다. 화면이 바뀔 때마다 여러 번 불린다.
    const text = localStorage.getItem("marinara-engine-ui") || "{}";
    if (uiRawCache.text !== text) {
      const raw = JSON.parse(text);
      uiRawCache = { text, state: raw?.state ?? raw ?? {} };
    }
    state = uiRawCache.state;
  } catch {
    // Unreadable state: show the defaults.
  }
  for (const [key, entry] of Object.entries(justSet)) if (entry.until > Date.now()) state = { ...state, [key]: entry.value };
  return state;
}
const remember = (key, value) => {
  justSet[key] = { value, until: Date.now() + 4000 };
  void renderMe();
};

const STATUS = [
  { value: "active", label: "활동 중", color: "#5fa36a" },
  { value: "idle", label: "자리 비움", color: "#e0b44a" },
  { value: "dnd", label: "방해 금지", color: "#d0604f" },
  { value: "invisible", label: "오프라인 표시", color: "#b5b0a8" },
];
const statusOf = (value) => STATUS.find((item) => item.value === value) ?? STATUS[0];

async function setStatus(value) {
  const fn = await engineSoon("setUserStatusManual");
  if (!fn) return marinara.log.warn("MARINARA FRAME: could not reach the status setting");
  fn(value);
  remember("userStatusManual", value);
}

async function setActivity(text) {
  const value = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (value === (readUI().userActivity ?? "")) return;
  const fn = await engineSoon("setUserActivity");
  if (!fn) return marinara.log.warn("MARINARA FRAME: could not reach the one-line status");
  fn(value);
  remember("userActivity", value);
}

function openStatusSlip(opener) {
  const now = readUI().userStatusManual ?? "active";
  openSlip(
    opener,
    "STATUS · 내 상태",
    STATUS.map((item) => ({ label: `● ${item.label}`, hint: item.value === now ? "지금" : "", run: () => void setStatus(item.value) })),
    "up",
  );
}

const modeLabel = (mode) => (modeDot(mode) === "rp" ? "롤플레이" : modeDot(mode) === "game" ? "게임" : "대화");

function pictureTile(name, src, className) {
  const tone = TONES[toneIndex(name)];
  const tile = h("span", { class: className, style: `background:${tone.tile};color:${tone.glyph}` });
  if (src) tile.append(h("img", { src, alt: "", loading: "lazy" }));
  else tile.append(glyph(40));
  return tile;
}

// ── The "me" card on the cover ──

const meGreet = h("p", { class: "mf-me__greet" });
const meAvatar = h("span", { class: "mf-me__avatar" });
const meDot = h("span", { class: "mf-me__dot" });
const meName = h("b", { class: "mf-me__name" });
const meStatus = h("button", { type: "button", class: "mf-me__status", "aria-expanded": "false", title: "상태 바꾸기" });
const meInput = h("input", { type: "text", class: "mf-me__input", maxlength: "120", placeholder: "지금 무엇을 하고 있나요?", "aria-label": "한마디" });
const meCard = h(
  "div",
  { class: "mf-me" },
  meGreet,
  h(
    "div",
    { class: "mf-me__card" },
    h(
      "div",
      { class: "mf-me__row" },
      h("button", { type: "button", class: "mf-me__who", title: "페르소나 바꾸기", onClick: () => openStock("personas") }, h("span", { class: "mf-me__face" }, meAvatar, meDot), h("span", { class: "mf-me__id" }, meName, h("small", { text: "페르소나 · 바꾸기" }))),
      meStatus,
    ),
    h("label", { class: "mf-me__say" }, h("span", { "aria-hidden": "true", text: "💬" }), meInput),
  ),
);
cover.append(meCard);
meStatus.addEventListener("click", () => openStatusSlip(meStatus));
meInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") meInput.blur();
  if (event.key === "Escape") {
    meInput.value = readUI().userActivity ?? "";
    meInput.blur();
  }
});
meInput.addEventListener("blur", () => void setActivity(meInput.value));
meInput.addEventListener("change", () => void setActivity(meInput.value));

// ── Taskbar: my status and the alert bell ──

const BELL = ["M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z", "M10 20a2 2 0 0 0 4 0"];
const tbDot = h("span", { class: "mf-tb-status__dot" });
const tbText = h("span", { class: "mf-tb-status__text" });
const tbStatus = h("button", { type: "button", class: "mf-tb-status", "aria-expanded": "false", title: "내 상태" }, tbDot, tbText);
const bellCount = h("span", { class: "mf-bell__count" });
const bell = h("button", { type: "button", class: "mf-bell", "aria-expanded": "false", "aria-label": "알림" }, svg(BELL, 16), bellCount);
taskbar.insertBefore(tbStatus, taskClock);
taskbar.insertBefore(bell, taskClock);
tbStatus.addEventListener("click", () => openStatusSlip(tbStatus));

let mePersona = null;
let meShownKey = "";
async function renderMe() {
  const state = readUI();
  const status = statusOf(state.userStatusManual);
  const activity = state.userActivity ?? "";
  const list = personas.length ? personas : await loadPersonas();
  const lastUsed = recentChats().find((chat) => chat.personaId)?.personaId;
  mePersona = list.find((item) => item.isActive) ?? list.find((item) => item.id === lastUsed) ?? mePersona;
  const name = mePersona?.name || "";
  // 화면이 바뀔 때마다 불리므로, 보이는 내용이 그대로면 그림(img)과 글을 새로 만들지 않는다. (새로 만들면 다른 감시자들이 또 깨어난다)
  const meKey = [name, mePersona?.avatarPath || "", status.color, status.label, activity].join("\u0001");
  if (meKey === meShownKey) return;
  meShownKey = meKey;
  meGreet.replaceChildren(name ? `어서 와요, ${name}.` : "어서 와요.", h("br"), "오늘은 어떤 이야기를 펼칠까요?");
  meName.textContent = name || "페르소나 고르기";
  meAvatar.replaceChildren(mePersona?.avatarPath ? h("img", { src: mePersona.avatarPath, alt: "" }) : glyph(18));
  meDot.style.background = status.color;
  meStatus.replaceChildren(h("i", { style: `background:${status.color}` }), status.label, " ▾");
  if (doc.activeElement !== meInput) meInput.value = activity;
  tbDot.style.background = status.color;
  tbText.textContent = [name, activity || status.label].filter(Boolean).join(" · ");
}

// ── Alerts: chats that moved on since you last looked ──
// Only "when did I last see each chat" is kept, in extension storage.

const seenMap = () => (settings.seen && typeof settings.seen === "object" ? settings.seen : null);
let seenSavedAt = 0;
function keepSeen(seen) {
  const ids = Object.keys(seen).sort((a, b) => seen[b] - seen[a]).slice(0, 300);
  save({ seen: Object.fromEntries(ids.map((id) => [id, seen[id]])) });
  seenSavedAt = Date.now();
}
function initSeen() {
  if (seenMap()) return;
  const seen = {};
  for (const chat of chats) seen[chat.id] = chatTime(chat);
  keepSeen(seen);
}
function markOpenSeen() {
  const id = readOpenChatId();
  if (!id || !seenMap()) return;
  if ((seenMap()[id] ?? 0) > Date.now() - 20000 && Date.now() - seenSavedAt < 20000) return;
  keepSeen({ ...seenMap(), [id]: Date.now() });
}
const unread = () => {
  const seen = seenMap() ?? {};
  const open = readOpenChatId();
  return recentChats().filter((chat) => chat.id !== open && chatTime(chat) > (seen[chat.id] ?? 0) + 1000);
};

function renderBell() {
  const count = unread().length;
  bellCount.textContent = count > 9 ? "9+" : String(count);
  bellCount.hidden = count === 0;
  bell.setAttribute("aria-label", count ? `알림 ${count}개` : "알림");
}

function openAlerts() {
  const wasOpen = bell.getAttribute("aria-expanded") === "true";
  closeSlips();
  if (wasOpen) return;
  const all = unread();
  const row = (chat) => {
    const char = characters.find((item) => chat.characterIds?.[0] === item.id);
    const who = char?.card?.name || chatName(chat);
    return h(
      "button",
      { type: "button", class: "mf-alert", onClick: () => { closeSlips(); void openChatById(chat.id); } },
      pictureTile(who, char?.avatarPath, "mf-alert__tile"),
      h("span", { class: "mf-alert__body" }, h("b", { text: chatName(chat) }), h("small", { text: `${modeLabel(chat.mode)} · 새 이야기가 있어요` })),
      h("span", { class: "mf-alert__time", text: relativeTime(chatTime(chat)) }),
      h("span", { class: "mf-alert__dot", "aria-hidden": "true" }),
    );
  };
  const panel = h(
    "div",
    { class: "mf-slip mf-alerts", role: "dialog", "aria-label": "알림" },
    h(
      "div",
      { class: "mf-alerts__head" },
      h("b", { text: "알림" }),
      h("span", { text: all.length ? `새 소식 ${all.length}` : "" }),
      all.length
        ? h("button", {
            type: "button",
            class: "mf-alerts__all",
            text: "모두 읽음",
            onClick: () => {
              const seen = { ...(seenMap() ?? {}) };
              for (const chat of all) seen[chat.id] = Date.now();
              keepSeen(seen);
              closeSlips();
              renderBell();
            },
          })
        : null,
    ),
    all.length ? all.slice(0, 8).map(row) : h("p", { class: "mf-alerts__empty", text: "새 소식이 없어요." }),
  );
  ui.append(panel);
  slips.push(panel);
  bell.setAttribute("aria-expanded", "true");
  const box = bell.getBoundingClientRect();
  panel.style.right = `${Math.max(8, innerWidth - box.right)}px`;
  panel.style.bottom = `${innerHeight - box.top + 6}px`;
}
bell.addEventListener("click", openAlerts);

// ── Home: search, bookmarked page, today's character, favorites, recent chats ──

const SEARCH = ["M11 17a6 6 0 1 0 0-12 6 6 0 0 0 0 12z", "M20 20l-4-4"];
const pSearch = h("input", { type: "search", class: "mf-p-search__input", placeholder: "캐릭터, 대화 찾기", "aria-label": "캐릭터, 대화 찾기" });
const pResults = h("div", { class: "mf-p-results", role: "listbox", hidden: true });
const todayBox = h("div", { class: "mf-p-today" });
const favBox = h("div", { class: "mf-p-row mf-p-favs" });
const recentBox = h("div", { class: "mf-p-row mf-p-recent" });

async function newStory() {
  const panel = doc.querySelector('[data-component="ChatSidebarPanel"]');
  if (!doc.querySelector('[data-component="ChatSidebar"]') || panel?.getAttribute("aria-hidden") === "true") {
    stockButton("chats")?.click();
    await wait(300);
  }
  doc.querySelector('[data-component="ChatSidebar"] .mari-chat-mode-action')?.click();
}

const sectionHead = (title, more, run) =>
  h("div", { class: "mf-p-sec" }, h("h2", { class: "mf-p-sec__title" }, title), more ? h("button", { type: "button", class: "mf-p-sec__more", text: more, onClick: run }) : null);

const pInner = h(
  "div",
  { class: "mf-home__inner mf-p" },
  h(
    "div",
    { class: "mf-p-head" },
    h("h1", { class: "mf-p-head__title", text: "HOME" }),
    h("label", { class: "mf-p-search" }, svg(SEARCH, 15), pSearch, pResults),
    h("button", { type: "button", class: "mf-btn mf-btn--primary mf-p-new", text: "+ 새 이야기", onClick: () => void newStory() }),
  ),
  h("div", { class: "mf-p-hero" }, h("article", { class: "mf-p-book" }, h("div", { class: "mf-kicker", text: "책갈피 꽂힌 쪽" }), pageMeta, pageBox, pageMore), todayBox),
  sectionHead(h("span", null, "즐겨찾기 ", h("span", { class: "mf-p-star", text: "★" })), "서재에서 고르기 →", () => openStock("characters")),
  favBox,
  sectionHead("최근 대화", "전체 보기 →", () => openChats()),
  recentBox,
);
home.querySelector(".mf-home__inner")?.replaceWith(pInner);
home.querySelector(".mf-ribbon")?.remove();

// Search: characters by name or tag, chats by name.
function renderResults() {
  const query = pSearch.value.trim().toLowerCase();
  if (!query) {
    pResults.hidden = true;
    return;
  }
  const people = characters
    .filter((char) => [char.card?.name, ...(Array.isArray(char.card?.tags) ? char.card.tags : [])].some((text) => String(text ?? "").toLowerCase().includes(query)))
    .slice(0, 6);
  const talks = recentChats().filter((chat) => chatName(chat).toLowerCase().includes(query)).slice(0, 6);
  const item = (label, sub, run) => h("button", { type: "button", role: "option", class: "mf-p-result", onMouseDown: (event) => event.preventDefault(), onClick: () => { pSearch.value = ""; pResults.hidden = true; run(); } }, h("b", { text: label }), h("small", { text: sub }));
  pResults.replaceChildren(
    ...(people.length ? [h("div", { class: "mf-p-results__label", text: "캐릭터" }), ...people.map((char) => item(char.card?.name || "이름 없음", `대화 ${chatsWith(char.id).length}`, () => void openViewer(char.id)))] : []),
    ...(talks.length ? [h("div", { class: "mf-p-results__label", text: "대화" }), ...talks.map((chat) => item(chatName(chat), `${modeLabel(chat.mode)} · ${relativeTime(chatTime(chat))}`, () => void openChatById(chat.id)))] : []),
    ...(!people.length && !talks.length ? [h("p", { class: "mf-p-results__empty", text: "찾은 것이 없어요." })] : []),
  );
  pResults.hidden = false;
}
pSearch.addEventListener("input", () => {
  void loadCharacters().then(renderResults);
  renderResults();
});
pSearch.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    pSearch.value = "";
    pResults.hidden = true;
  }
});
pSearch.addEventListener("blur", () => marinara.setTimeout(() => (pResults.hidden = true), 150));

/** Opens your latest chat with this character in that mode, or starts a new one through Marinara's own start window. */
async function quickStart(char, mode) {
  const kinds = MODE_OF[mode] ?? [mode];
  const existing = chatsWith(char.id).find((chat) => kinds.includes(chat.mode));
  if (existing) return openChatById(existing.id);
  const openModal = await engineSoon("openModal");
  if (!openModal) return openViewer(char.id);
  openModal("start-character-chat", { characterId: char.id, characterName: char.card?.name || "" });
  const index = { conversation: 0, roleplay: 1, game: 2 }[mode] ?? 0;
  for (let tries = 0; tries < 30; tries += 1) {
    const box = doc.querySelector('[data-component="ChatModeSelectorModal"]');
    const buttons = box ? [...box.children].filter((child) => child.tagName === "BUTTON") : [];
    if (buttons[index]) {
      buttons[index].click();
      return;
    }
    await wait(100);
  }
}

let todayKey = "";
function renderToday() {
  if (!characters.length) {
    todayBox.replaceChildren();
    return;
  }
  const fresh = characters.filter((char) => !chatsWith(char.id).length);
  const pool = fresh.length ? fresh : characters;
  const day = new Date();
  const seed = day.getFullYear() * 400 + day.getMonth() * 31 + day.getDate();
  const char = pool[seed % pool.length];
  const key = `${char.id}:${fresh.length}`;
  if (todayKey === key) return;
  todayKey = key;
  const name = char.card?.name || "이름 없음";
  const tags = Array.isArray(char.card?.tags) ? char.card.tags.filter(Boolean).slice(0, 3) : [];
  todayBox.replaceChildren(
    h(
      "button",
      { type: "button", class: "mf-p-today__card", onClick: () => void openViewer(char.id) },
      pictureTile(name, char.avatarPath, "mf-p-today__tile"),
      h(
        "span",
        { class: "mf-p-today__body" },
        h("span", { class: "mf-p-today__kicker", text: "오늘의 캐릭터" }),
        h("span", { class: "mf-p-today__name", text: name }),
        h("span", { class: "mf-p-today__desc", text: clip(char.card?.creator_notes || char.card?.description, 90) || (fresh.length ? "아직 한 번도 대화하지 않았어요." : "") }),
        tags.length ? h("span", { class: "mf-p-today__tags" }, tags.map((tag) => h("span", { text: `#${tag}` }))) : null,
        h("span", { class: "mf-p-today__go", text: fresh.length ? "처음 만나 보기 →" : "정보 보기 →" }),
      ),
    ),
  );
}

let favKey = "";
function renderFavs() {
  const list = characters.filter((char) => char.card?.extensions?.fav);
  const key = list.map((char) => `${char.id}:${char.avatarPath ?? ""}`).join("|");
  if (favKey === key && favBox.childElementCount) return;
  favKey = key;
  if (!list.length) {
    favBox.replaceChildren(h("p", { class: "mf-home__empty", text: "캐릭터 편집기에서 ☆를 누르면 여기에 나와요. 대화·롤플로 바로 들어갈 수 있어요." }));
    return;
  }
  const modeButton = (char, mode, label) => h("button", { type: "button", class: `mf-p-mode mf-p-mode--${mode}`, text: label, title: `${label}: 최근 대화를 열거나 새로 시작해요`, onClick: () => void quickStart(char, mode) });
  favBox.replaceChildren(
    ...list.slice(0, 12).map((char) => {
      const name = char.card?.name || "이름 없음";
      const playsGame = chatsWith(char.id).some((chat) => chat.mode === "game");
      return h(
        "div",
        { class: "mf-p-fav" },
        h("button", { type: "button", class: "mf-p-fav__face", title: `${name} 정보`, onClick: () => void openViewer(char.id) }, pictureTile(name, char.avatarPath, "mf-p-fav__tile")),
        h(
          "div",
          { class: "mf-p-fav__body" },
          h("b", { class: "mf-p-fav__name", text: name }),
          h("div", { class: "mf-p-fav__modes" }, playsGame ? modeButton(char, "game", "게임") : modeButton(char, "conversation", "대화"), modeButton(char, "roleplay", "롤플")),
        ),
      );
    }),
  );
}

let recentKey = "";
function renderRecentCards() {
  const list = recentChats().slice(0, 5);
  const key = list.map((chat) => `${chat.id}:${chatTime(chat)}`).join("|") + `#${characters.length}`;
  if (recentKey === key) return;
  recentKey = key;
  recentBox.replaceChildren(
    ...list.map((chat) => {
      const char = characters.find((item) => chat.characterIds?.[0] === item.id);
      const tile = pictureTile(char?.card?.name || chatName(chat), char?.avatarPath, "mf-p-card__tile");
      tile.append(h("span", { class: `mf-p-card__mode mf-p-card__mode--${modeDot(chat.mode)}`, text: modeLabel(chat.mode) }));
      return h(
        "button",
        { type: "button", class: "mf-p-card", onClick: () => void openChatById(chat.id) },
        tile,
        h("span", { class: "mf-p-card__name", text: chatName(chat) }),
        h("span", { class: "mf-p-card__time", text: relativeTime(chatTime(chat)) }),
      );
    }),
    h(
      "button",
      { type: "button", class: "mf-p-card mf-p-card--new", onClick: () => void newStory() },
      h("span", { class: "mf-p-card__tile mf-p-card__tile--new" }, "+", h("small", { text: "새 이야기" })),
      h("span", { class: "mf-p-card__name", text: "대화 목록" }),
      h("span", { class: "mf-p-card__time", text: `대화 ${chats.length}개` }),
    ),
  );
}

async function renderPlatform() {
  await loadCharacters();
  renderToday();
  renderFavs();
  renderRecentCards();
}

// ── Keep it all current ──

let platQueued = false;
function refreshPlatform() {
  platQueued = false;
  markOpenSeen();
  renderBell();
  void renderMe();
  if (root.dataset.mfScreen === "home") void renderPlatform();
}
cleanups.push(
  bodyHub.subscribe(
    (records) => {
      for (const record of records) {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        if (target?.closest("#mf-root, .mf-home, .mf-ui")) continue;
        if (platQueued) return;
        platQueued = true;
        marinara.setTimeout(refreshPlatform, 200);
        return;
      }
    },
    { childList: true, attrs: ["aria-hidden", "data-active"], ignoreMessages: true },
  ),
);

initSeen();
applyCover();
refreshPlatform();
marinara.setInterval(refreshPlatform, 30000);

// ── Cover picture editor (표지 그림 꾸미기): two previews (the desktop cover column and the
// phone header) on the left, the controls on the right: the picture, fit, zoom, a darkening
// for readable text, the clock's letter color, a 3×3 position grid and the color behind
// the picture. Pictures come from Marinara's background library or a new upload, so they
// live on the server; the settings are kept in the extension's storage on the server too,
// and every device that opens Marinara shows the same cover. Nothing is saved until 적용. ──

// Functions, not constants: frame.js paints the cover before this file has run.
function artDefaults() {
  return { url: "", fit: "cover", focusX: 0.5, focusY: 0.5, zoom: 1, fillColor: "#e6e3dc", textTone: "auto", dim: 0 };
}

function clampNum(value, min, max, fallback) {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}

/** The saved cover, read from settings (older versions kept a small JPEG and a spot). */
function readArt() {
  const raw = settings.art && typeof settings.art === "object" ? settings.art : null;
  if (!raw) {
    if (!settings.cover) return artDefaults();
    const pos = settings.coverPos ?? {};
    return { ...artDefaults(), url: settings.cover, focusX: clampNum((pos.x ?? 50) / 100, 0, 1, 0.5), focusY: clampNum((pos.y ?? 50) / 100, 0, 1, 0.5), zoom: clampNum(pos.zoom, 1, 2, 1) };
  }
  return {
    url: typeof raw.url === "string" ? raw.url : "",
    fit: raw.fit === "contain" || raw.fit === "none" ? raw.fit : "cover",
    focusX: clampNum(raw.focusX, 0, 1, 0.5),
    focusY: clampNum(raw.focusY, 0, 1, 0.5),
    zoom: clampNum(raw.zoom, 1, 2, 1),
    fillColor: typeof raw.fillColor === "string" && /^#[0-9a-f]{6}$/i.test(raw.fillColor) ? raw.fillColor : artDefaults().fillColor,
    textTone: raw.textTone === "light" || raw.textTone === "dark" ? raw.textTone : "auto",
    dim: clampNum(raw.dim, 0, 0.4, 0),
  };
}

/** Style for the picture layer; zoom scales around the focus point. */
function artLayerStyle(art) {
  const size = art.fit === "cover" ? "cover" : art.fit === "contain" ? "contain" : "auto";
  const spot = `${Math.round(art.focusX * 100)}% ${Math.round(art.focusY * 100)}%`;
  return `background:${art.fillColor} url("${art.url.replace(/"/g, '\\"')}") ${spot} / ${size} no-repeat;transform:${art.zoom > 1 ? `scale(${art.zoom})` : "none"};transform-origin:${spot}`;
}

/** Paints a cover box: the default watercolor, or the picture with its darkening. */
function paintArt(target, art) {
  target.querySelectorAll(":scope > .mf-paint__layer, :scope > .mf-paint__dim, :scope > img.mf-paint__img").forEach((node) => node.remove());
  if (!art.url) {
    delete target.dataset.image;
    return;
  }
  target.append(h("div", { class: "mf-paint__layer", style: artLayerStyle(art) }));
  if (art.dim > 0) target.append(h("div", { class: "mf-paint__dim", style: `background:rgba(0,0,0,${art.dim})` }));
  target.dataset.image = "";
}

function applyCover() {
  const art = readArt();
  for (const target of [paint, homePaint]) paintArt(target, art);
  if (art.url && art.textTone !== "auto") root.dataset.mfArtTone = art.textTone;
  else delete root.dataset.mfArtTone;
}
cleanups.push(() => delete root.dataset.mfArtTone);

/** Size, see-through pixels and edge color of a picture, to pick a fit and a fill. */
async function inspectArt(url) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  const w = Math.min(64, img.naturalWidth || 64);
  const ht = Math.min(64, img.naturalHeight || 64);
  const canvas = h("canvas", { width: w, height: ht });
  const ctx = canvas.getContext("2d");
  const size = { width: img.naturalWidth, height: img.naturalHeight };
  if (!ctx) return { fit: "cover", edgeColor: null, transparent: false, ...size };
  ctx.drawImage(img, 0, 0, w, ht);
  const { data } = ctx.getImageData(0, 0, w, ht);
  let clear = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = 0; y < ht; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 200) clear += 1;
      if ((x === 0 || y === 0 || x === w - 1 || y === ht - 1) && data[i + 3] > 200) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
        n += 1;
      }
    }
  }
  const hex = (v) => Math.round(v).toString(16).padStart(2, "0");
  const transparent = clear / (w * ht) > 0.05;
  return { fit: transparent ? "none" : "cover", edgeColor: n ? `#${hex(r / n)}${hex(g / n)}${hex(b / n)}` : null, transparent, ...size };
}

function describeArt(info) {
  if (!info?.width || !info?.height) return "그림";
  const shape = info.transparent ? "투명 그림" : info.height > info.width * 1.08 ? "세로 사진" : info.width > info.height * 1.08 ? "가로 사진" : "정사각형";
  return `${shape} · ${info.width} × ${info.height}`;
}

const ART_FITS = [
  ["cover", "꽉 채우기", "칸을 가득, 넘치는 곳은 잘려요"],
  ["contain", "전체 보이기", "그림 전체, 빈 곳은 색으로"],
  ["none", "원래 크기", "작은 그림·캐릭터용"],
];
const ART_TONES = [
  ["auto", "자동"],
  ["light", "밝게"],
  ["dark", "어둡게"],
];
const ART_SPOTS = [
  [0, 0, "왼쪽 위"], [0.5, 0, "위"], [1, 0, "오른쪽 위"],
  [0, 0.5, "왼쪽"], [0.5, 0.5, "가운데"], [1, 0.5, "오른쪽"],
  [0, 1, "왼쪽 아래"], [0.5, 1, "아래"], [1, 1, "오른쪽 아래"],
];
const ART_SWATCHES = [
  ["#f4ece2", "크림"], ["#eeece7", "종이"], ["#e3e6dc", "세이지"],
  ["#dfe5ef", "하늘"], ["#f6e1dc", "살구"], ["#2b2b2b", "먹색"],
];
const watercolor = (extra = "") => h("div", { class: `mf-paint ${extra}`.trim() }, h("i"), h("i"), h("i"), h("i"));

function openCoverEditor() {
  closeSlips();
  doc.querySelector(".mf-artd-backdrop")?.remove();
  let draft = readArt();
  let info = null;
  let picking = false;
  let library = null;
  let busy = "";

  const backdrop = h("div", { class: "mf-ui mf-artd-backdrop" });
  const dialog = h("div", { class: "mf-artd", role: "dialog", "aria-modal": "true", "aria-label": "표지 그림 꾸미기", tabindex: "-1" });
  backdrop.append(dialog);
  const upload = h("input", { type: "file", accept: "image/*", hidden: true });
  const previous = doc.activeElement;

  const close = () => {
    backdrop.remove();
    doc.removeEventListener("keydown", onKey, true);
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  };
  const onKey = (event) => {
    if (event.key !== "Escape") return;
    event.stopImmediatePropagation();
    close();
  };
  backdrop.addEventListener("mousedown", (event) => event.target === backdrop && close());

  const set = (patch) => {
    draft = { ...draft, ...patch };
    render();
  };
  const setFocus = (x, y) => set({ focusX: Math.min(1, Math.max(0, x)), focusY: Math.min(1, Math.max(0, y)) });

  async function describe() {
    const url = draft.url;
    if (!url) {
      info = null;
      return render();
    }
    try {
      const next = await inspectArt(url);
      if (draft.url === url) info = next;
    } catch {
      info = null;
    }
    render();
  }

  async function choose(url) {
    picking = false;
    draft = { ...draft, url };
    render();
    try {
      const next = await inspectArt(url);
      info = next;
      if (draft.url === url) draft = { ...draft, fit: next.fit, fillColor: next.edgeColor ?? draft.fillColor, focusX: 0.5, focusY: 0.5, zoom: 1 };
    } catch {
      /* The picture still works; the fit stays. */
    }
    render();
  }

  async function loadLibrary() {
    try {
      const rows = await api("/api/backgrounds");
      library = (Array.isArray(rows) ? rows : []).filter((item) => item.url && item.source !== "game_asset");
    } catch {
      library = [];
    }
    render();
  }

  upload.addEventListener("change", async () => {
    const file = upload.files?.[0];
    upload.value = "";
    if (!file) return;
    busy = "upload";
    render();
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await marinara.fetch("/api/backgrounds/upload", { method: "POST", body: form });
      const result = response.ok ? await response.json() : null;
      if (!result?.url) throw new Error(`upload → ${response.status}`);
      library = null;
      await choose(result.url);
      void loadLibrary();
    } catch (error) {
      marinara.log.warn("MARINARA FRAME: could not upload a cover picture", error);
      notice("그림을 올리지 못했어요.");
    } finally {
      busy = "";
      render();
    }
  });

  const preview = (variant) => {
    const layer = draft.url
      ? h("div", { class: "mf-artd__layer", style: artLayerStyle(draft) })
      : watercolor(`mf-artd__layer${variant === "mobile" ? " mf-artd__layer--wide" : ""}`);
    const box = h(
      "div",
      { class: "mf-artd__frame", role: "slider", tabindex: "0", "aria-label": variant === "desktop" ? "데스크톱 그림 칸 초점" : "모바일 머리 초점", "aria-valuetext": `가로 ${Math.round(draft.focusX * 100)}%, 세로 ${Math.round(draft.focusY * 100)}%` },
      layer,
      h("div", { class: "mf-artd__dim", style: `background:rgba(0,0,0,${draft.dim})` }),
      h("span", { class: "mf-artd__clock", "data-tone": draft.url ? draft.textTone : "auto", text: clockTime.textContent || "12:00" }),
      h("span", { class: "mf-artd__focus", style: `left:${draft.focusX * 100}%;top:${draft.focusY * 100}%`, "aria-hidden": "true" }, h("i")),
    );
    let dragging = false;
    const pick = (event) => {
      const rect = box.getBoundingClientRect();
      setFocus((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
    };
    box.addEventListener("pointerdown", (event) => {
      dragging = true;
      box.setPointerCapture?.(event.pointerId);
      pick(event);
    });
    box.addEventListener("pointermove", (event) => dragging && pick(event));
    box.addEventListener("pointerup", () => (dragging = false));
    box.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] }[event.key];
      if (!step) return;
      event.preventDefault();
      setFocus(draft.focusX + step[0], draft.focusY + step[1]);
    });
    return h("div", { class: "mf-artd__preview", "data-variant": variant }, h("span", { class: "mf-artd__preview-label", text: variant === "desktop" ? "데스크톱 그림 칸" : "모바일 머리" }), box);
  };

  const picker = () => {
    if (library === null) void loadLibrary();
    return h(
      "div",
      { class: "mf-artd__picker", role: "group", "aria-label": "그림 고르기" },
      h(
        "div",
        { class: "mf-artd__picker-head" },
        h("b", { class: "mf-artd__label mf-artd__picker-title", text: "배경 보관함" }),
        h("button", { type: "button", class: "mf-artd__btn", disabled: !!busy, text: busy === "upload" ? "올리는 중…" : "그림 올리기", onClick: () => upload.click() }),
        h("button", { type: "button", class: "mf-artd__btn mf-artd__btn--quiet", text: "닫기", onClick: () => { picking = false; render(); } }),
      ),
      h(
        "div",
        { class: "mf-artd__grid" },
        library === null
          ? h("p", { class: "mf-artd__note", text: "불러오는 중…" })
          : library.length
            ? library.map((item) =>
                h("button", { type: "button", class: "mf-artd__thumb", "aria-pressed": String(draft.url === item.url), title: item.originalName || item.filename || "", style: `background-image:url("${item.url}")`, onClick: () => void choose(item.url) }),
              )
            : h("p", { class: "mf-artd__note", text: "배경 보관함이 비어 있어요. 그림을 올려 보세요." }),
      ),
      h("p", { class: "mf-artd__note", text: "올린 그림은 Marinara 배경 보관함에 들어가서, 다른 기기에서도 같은 표지가 보여요." }),
    );
  };

  const radios = (label, options, current, onPick, cls) =>
    h("div", { class: cls, role: "radiogroup", "aria-label": label }, options.map(([value, text, desc]) => h("button", { type: "button", role: "radio", "aria-checked": String(current === value), onClick: () => onPick(value) }, desc ? [h("b", { text }), h("small", { text: desc })] : text)));

  const range = (label, value, show, min, max, step, onInput) => {
    const out = h("span", { text: show(value) });
    const input = h("input", { type: "range", min: String(min), max: String(max), step: String(step), "aria-label": label });
    input.value = String(value);
    input.addEventListener("input", () => {
      out.textContent = show(Number(input.value));
      onInput(Number(input.value), false);
    });
    input.addEventListener("change", () => onInput(Number(input.value), true));
    return h("label", { class: "mf-artd__group" }, h("span", { class: "mf-artd__label mf-artd__label--row" }, h("b", { text: label }), out), input);
  };
  const dimLabel = (v) => `${v === 0 ? "그대로" : v <= 0.15 ? "살짝 어둡게" : v <= 0.3 ? "어둡게" : "많이 어둡게"} · ${Math.round(v * 100)}%`;
  // Sliders change the previews live without rebuilding the controls under the pointer.
  const live = (patch, done) => {
    draft = { ...draft, ...patch };
    if (done) render();
    else for (const node of dialog.querySelectorAll(".mf-artd__preview")) node.replaceWith(preview(node.dataset.variant));
  };

  const controls = () => {
    const custom = ART_SWATCHES.every(([color]) => color !== draft.fillColor.toLowerCase());
    return [
      h(
        "div",
        { class: "mf-artd__picture" },
        h("span", { class: "mf-artd__picture-thumb" }, draft.url ? h("img", { src: draft.url, alt: "" }) : watercolor()),
        h("span", { class: "mf-artd__picture-text" }, h("b", { text: draft.url ? describeArt(info) : "기본 수채화" }), h("small", { text: draft.url ? "그림 모양을 보고 맞춤을 골라 뒀어요" : "그림을 고르면 여기에 보여요" })),
        h("button", { type: "button", class: "mf-artd__btn", "aria-expanded": String(picking), text: "바꾸기", onClick: () => { picking = !picking; render(); } }),
        h("button", { type: "button", class: "mf-artd__btn mf-artd__btn--quiet", disabled: !draft.url, text: "기본 그림으로", onClick: () => { info = null; set({ url: "" }); } }),
      ),
      ...(picking
        ? [picker()]
        : [
            h("div", { class: "mf-artd__group" }, h("span", { class: "mf-artd__label", text: "맞춤" }), radios("맞춤", ART_FITS, draft.fit, (fit) => set({ fit }), "mf-artd__fits")),
            h(
              "div",
              { class: "mf-artd__split" },
              h(
                "div",
                { class: "mf-artd__sliders" },
                range("확대", draft.zoom, (v) => `${Math.round(v * 100)}%`, 1, 2, 0.02, (zoom, done) => live({ zoom }, done)),
                range("글자 잘 보이게", draft.dim, dimLabel, 0, 0.4, 0.01, (dim, done) => live({ dim }, done)),
                h("div", { class: "mf-artd__group" }, h("span", { class: "mf-artd__label", text: "시계 글자색" }), radios("시계 글자색", ART_TONES, draft.textTone, (textTone) => set({ textTone }), "mf-artd__chips")),
              ),
              h(
                "div",
                { class: "mf-artd__group" },
                h("span", { class: "mf-artd__label", text: "위치" }),
                h(
                  "div",
                  { class: "mf-artd__positions", role: "radiogroup", "aria-label": "위치" },
                  ART_SPOTS.map(([x, y, label]) => {
                    const on = Math.abs(draft.focusX - x) < 0.17 && Math.abs(draft.focusY - y) < 0.17;
                    return h("button", { type: "button", role: "radio", "aria-checked": String(on), "aria-label": label, title: label, onClick: () => setFocus(x, y) }, h("i"));
                  }),
                ),
              ),
            ),
            h(
              "div",
              { class: "mf-artd__group" },
              h("span", { class: "mf-artd__label" }, "빈 곳 색 ", h("small", { text: "전체 보이기 · 투명한 그림일 때 바탕" })),
              h(
                "div",
                { class: "mf-artd__swatches" },
                ART_SWATCHES.map(([color, label]) => h("button", { type: "button", class: "mf-artd__swatch", "aria-label": label, title: label, "aria-pressed": String(draft.fillColor.toLowerCase() === color), style: `background:${color}`, onClick: () => set({ fillColor: color }) })),
                (() => {
                  const input = h("input", { type: "color", "aria-label": "빈 곳 색 직접 고르기" });
                  input.value = draft.fillColor;
                  input.addEventListener("input", () => live({ fillColor: input.value }, false));
                  input.addEventListener("change", () => set({ fillColor: input.value }));
                  return h("label", { class: "mf-artd__swatch mf-artd__swatch--custom", title: "직접 고르기", "data-on": custom ? "true" : null, style: `background:${draft.fillColor}` }, input);
                })(),
                h("button", {
                  type: "button",
                  class: "mf-artd__btn mf-artd__btn--pill",
                  disabled: !draft.url,
                  text: "그림에서 색 뽑기",
                  onClick: async () => {
                    try {
                      const next = await inspectArt(draft.url);
                      if (next.edgeColor) set({ fillColor: next.edgeColor });
                    } catch {
                      notice("그림에서 색을 읽지 못했어요.");
                    }
                  },
                }),
              ),
            ),
          ]),
    ];
  };

  function render() {
    const scroll = dialog.querySelector(".mf-artd__controls")?.scrollTop ?? 0;
    dialog.replaceChildren(
      h(
        "div",
        { class: "mf-artd__head" },
        h("span", { class: "mf-artd__title", text: "표지 그림 꾸미기" }),
        h("span", { class: "mf-artd__subtitle", text: "홈 왼쪽 그림 칸" }),
        h("button", { type: "button", class: "mf-artd__close", "aria-label": "닫기", onClick: close }, svg(["M6 6l12 12", "M18 6L6 18"], 14)),
      ),
      h(
        "div",
        { class: "mf-artd__body" },
        h(
          "div",
          { class: "mf-artd__stage" },
          h("div", { class: "mf-artd__previews" }, preview("desktop"), preview("mobile")),
          h("span", { class: "mf-artd__hint", text: "그림을 누른 곳이 초점이에요. 하얀 동그라미 하나로 두 화면을 같이 맞춰요." }),
        ),
        h("div", { class: "mf-artd__controls" }, controls()),
      ),
      h(
        "div",
        { class: "mf-artd__foot" },
        h("button", { type: "button", class: "mf-artd__btn mf-artd__btn--quiet mf-artd__reset", text: "처음으로", onClick: () => { info = null; draft = artDefaults(); render(); } }),
        h("button", { type: "button", class: "mf-artd__btn", text: "취소", onClick: close }),
        h("button", {
          type: "button",
          class: "mf-artd__btn mf-artd__btn--primary",
          text: "적용",
          onClick: () => {
            save({ art: draft, cover: "", coverPos: DEFAULTS.coverPos });
            applyCover();
            close();
          },
        }),
      ),
      upload,
    );
    const controlsBox = dialog.querySelector(".mf-artd__controls");
    if (controlsBox) controlsBox.scrollTop = scroll;
  }

  render();
  void describe();
  ui.append(backdrop);
  doc.addEventListener("keydown", onKey, true);
  dialog.focus({ preventScroll: true });
}

// ── Chat list: every chat on one page, grouped by character or listed by date,
// with a preview of the picked chat on the right. It sits inside the home page,
// so the cover, index tabs and taskbar stay. Renaming and deleting stay in
// Marinara's own list. ──

const CHAPTERS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const roman = (n) => CHAPTERS[n - 1] ?? String(n);
const CL_MODES = [
  { id: "all", label: "전체", kinds: null },
  { id: "rp", label: "롤플레이", kinds: ["roleplay", "visual_novel"] },
  { id: "talk", label: "대화", kinds: ["conversation"] },
  { id: "game", label: "게임", kinds: ["game"] },
];
const CL_SORTS = [
  { id: "char", label: "캐릭터별" },
  { id: "recent", label: "최근순" },
  { id: "fav", label: "즐겨찾기 ★" },
];

const clState = { mode: "all", sort: "char", query: "", pick: null, more: new Set() };
const clSearch = h("input", { type: "search", class: "mf-cl__search-input", placeholder: "대화 이름, 캐릭터 찾기", "aria-label": "대화 찾기" });
const clCount = h("span", { class: "mf-cl__count" });
const clModes = h("div", { class: "mf-cl__modes", role: "tablist", "aria-label": "모드" });
const clSorts = h("div", { class: "mf-cl__sorts", role: "radiogroup", "aria-label": "정렬" });
const clList = h("div", { class: "mf-cl__list" });
const clPreview = h("aside", { class: "mf-cl__preview", "aria-label": "미리 보기" });

const clInner = h(
  "div",
  { class: "mf-home__inner mf-cl", hidden: true },
  h(
    "div",
    { class: "mf-p-head mf-cl__head" },
    h("div", { class: "mf-cl__title" }, h("h1", { class: "mf-p-head__title", text: "CHATS" }), clCount),
    h("label", { class: "mf-p-search" }, svg(SEARCH, 15), clSearch),
    h("button", { type: "button", class: "mf-btn mf-btn--primary mf-p-new", text: "+ 새 이야기", onClick: () => void newStory() }),
  ),
  h("div", { class: "mf-cl__bar" }, clModes, clSorts),
  h("div", { class: "mf-cl__body" }, clList, clPreview),
);
home.append(clInner);

clSearch.addEventListener("input", () => {
  clState.query = clSearch.value.trim().toLowerCase();
  renderChatList();
});

// ── Pages inside the home (chat list, user notes): one shows at a time in place of the home's own page. ──

const views = { chats: clInner };
let viewOpen = null;

function showView(name) {
  closeSlips();
  closeViewer();
  if (phonePage) closePhonePage();
  // The page sits under Marinara's panels, so an open one closes.
  const panel = openPanel();
  lastPanel = null;
  if (panel) {
    const close = engine("closeRightPanel");
    if (close) close();
    else stockButton(panel)?.click();
  }
  viewOpen = name;
  root.dataset.mfView = name;
  delete root.dataset.mfSub;
  if (root.dataset.mfScreen !== "home" || readOpenChatId()) goHome(true);
  pInner.hidden = true;
  for (const [key, inner] of Object.entries(views)) inner.hidden = key !== name;
  home.closest('[data-component="HomeBrowserHub"]')?.scrollTo?.({ top: 0 });
  marinara.setTimeout(refresh, 120);
}

function hideView() {
  if (!viewOpen) return;
  viewOpen = null;
  delete root.dataset.mfView;
  delete root.dataset.mfSub;
  trackScreen();
  pInner.hidden = false;
  for (const inner of Object.values(views)) inner.hidden = true;
}
cleanups.push(() => {
  for (const inner of Object.values(views)) inner.remove();
  delete root.dataset.mfView;
});

function openChats() {
  showView("chats");
  void Promise.all([loadChats(), loadCharacters(), loadPersonas()]).then(renderChatList);
  renderChatList();
}

const closeChats = () => hideView();

const charOf = (chat) => characters.find((char) => chat.characterIds?.[0] === char.id) ?? null;
const charLabel = (chat) => charOf(chat)?.card?.name || "";
const isFav = (char) => !!char?.card?.extensions?.fav;

function filteredChats() {
  const mode = CL_MODES.find((item) => item.id === clState.mode);
  return recentChats().filter((chat) => {
    if (mode.kinds && !mode.kinds.includes(chat.mode)) return false;
    if (clState.sort === "fav" && !isFav(charOf(chat))) return false;
    if (!clState.query) return true;
    return [chatName(chat), charLabel(chat)].some((text) => text.toLowerCase().includes(clState.query));
  });
}

/** The chapter number of a chat among its character's chats in the same mode, oldest first. */
function chapterOf(chat) {
  if (modeDot(chat.mode) === "talk") return "—";
  const key = chat.characterIds?.[0];
  const same = chats
    .filter((item) => item.characterIds?.[0] === key && modeDot(item.mode) === modeDot(chat.mode))
    .sort((a, b) => (Date.parse(a.createdAt ?? "") || 0) - (Date.parse(b.createdAt ?? "") || 0));
  return roman(same.findIndex((item) => item.id === chat.id) + 1);
}

/** "와의" after a vowel, "과의" after a final consonant. */
function withJosa(name) {
  const code = name.trim().charCodeAt(name.trim().length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 ? "과의" : "와의";
}

function chatRow(chat) {
  const summary = clip(chat.metadata?.summary, 90);
  return h(
    "button",
    {
      type: "button",
      class: "mf-cl-row",
      "aria-current": clState.pick === chat.id ? "true" : null,
      onClick: () => {
        if (isPhone() || clInner.clientWidth < 760) {
          closeChats();
          void openChatById(chat.id);
          return;
        }
        clState.pick = chat.id;
        renderChatList();
      },
      onDblclick: () => {
        closeChats();
        void openChatById(chat.id);
      },
    },
    h("span", { class: "mf-cl-row__no", text: chapterOf(chat) }),
    h("span", { class: "mf-cl-row__text" }, h("b", { text: chatName(chat) }), h("small", { text: summary || (charLabel(chat) ? `${charLabel(chat)}${withJosa(charLabel(chat))} 이야기` : "요약이 아직 없어요") })),
    h("span", { class: `mf-p-card__mode mf-p-card__mode--${modeDot(chat.mode)} mf-cl-row__mode`, text: modeLabel(chat.mode) }),
    h("span", { class: "mf-cl-row__time", text: relativeTime(chatTime(chat)) }),
  );
}

function renderGroups(list) {
  const groups = new Map();
  for (const chat of list) {
    const key = chat.characterIds?.[0] ?? "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(chat);
  }
  return [...groups].map(([key, items]) => {
    const char = characters.find((item) => item.id === key);
    const name = char?.card?.name || (key ? "지워진 캐릭터" : "캐릭터 없이");
    const expanded = clState.more.has(key) || clState.query;
    const shownItems = expanded ? items : items.slice(0, 3);
    return h(
      "section",
      { class: "mf-cl-group" },
      h(
        "div",
        { class: "mf-cl-group__head" },
        pictureTile(name, char?.avatarPath, "mf-cl-group__tile"),
        h("b", { text: name }),
        isFav(char) ? h("span", { class: "mf-p-star", text: "★" }) : null,
        h("small", { text: `이야기 ${items.length} · ${relativeTime(chatTime(items[0]))}` }),
        char ? h("button", { type: "button", class: "mf-cl-group__new", text: "+ 이 캐릭터와 새 이야기", onClick: () => void startWith(char) }) : null,
      ),
      shownItems.map(chatRow),
      items.length > shownItems.length
        ? h("button", {
            type: "button",
            class: "mf-cl-group__more",
            text: `이야기 ${items.length - shownItems.length}개 더 보기 ›`,
            onClick: () => {
              clState.more.add(key);
              renderChatList();
            },
          })
        : null,
    );
  });
}

/** Opens Marinara's own start window for this character, where the mode is picked. */
async function startWith(char) {
  const openModal = await engineSoon("openModal");
  if (!openModal) return openViewer(char.id);
  closeChats();
  openModal("start-character-chat", { characterId: char.id, characterName: char.card?.name || "" });
}

let previewToken = 0;
function renderPreview(chat) {
  const token = (previewToken += 1);
  if (!chat) {
    clPreview.replaceChildren(h("p", { class: "mf-cl__empty", text: "왼쪽에서 이야기를 고르면 여기에서 미리 볼 수 있어요." }));
    return;
  }
  const char = charOf(chat);
  const persona = personas.find((item) => item.id === chat.personaId);
  const lore = Array.isArray(chat.metadata?.activeLorebookIds) ? chat.metadata.activeLorebookIds.length : 0;
  const meta = h("p", { class: "mf-cl-pv__meta", text: [charLabel(chat), relativeTime(chatTime(chat))].filter(Boolean).join(" · ") });
  const excerpt = h("blockquote", { class: "mf-cl-pv__quote", text: clip(chat.metadata?.summary, 220) || "…" });
  const kv = (label, value) => h("div", { class: "mf-cl-pv__kv" }, h("span", { text: label }), h("b", { text: value }));
  clPreview.replaceChildren(
    h(
      "div",
      { class: "mf-cl-pv" },
      h("div", { class: "mf-cl-pv__cover" }, pictureTile(charLabel(chat) || chatName(chat), char?.avatarPath, "mf-cl-pv__tile"), h("span", { class: `mf-p-card__mode mf-p-card__mode--${modeDot(chat.mode)}`, text: modeLabel(chat.mode) })),
      h("h2", { class: "mf-cl-pv__name", text: chatName(chat) }),
      meta,
      excerpt,
      h(
        "div",
        { class: "mf-cl-pv__kvs" },
        kv("나", persona?.name || "기본"),
        kv("로어북", lore ? `${lore}개 켜짐` : "없음"),
        kv("시작한 날", new Date(Date.parse(chat.createdAt ?? "") || Date.now()).toLocaleDateString("ko-KR")),
      ),
      h("button", { type: "button", class: "mf-btn mf-btn--primary mf-cl-pv__go", text: "이어서 읽기 →", onClick: () => { closeChats(); void openChatById(chat.id); } }),
      char ? h("button", { type: "button", class: "mf-cl-pv__side", text: "캐릭터 보기", onClick: () => void openViewer(char.id) }) : null,
      h("button", { type: "button", class: "mf-cl-pv__side", text: "이름 바꾸기 · 지우기는 Marinara 목록에서 ›", onClick: () => { closeChats(); openStock("chats"); } }),
    ),
  );
  void loadRecentMessages(chat.id, 12).then(({ messages, count }) => {
    if (token !== previewToken || !messages.length) return;
    meta.textContent = [charLabel(chat), `쪽 ${count}`, relativeTime(chatTime(chat))].filter(Boolean).join(" · ");
    const last = [...messages].reverse().find((message) => message.role === "assistant" && String(message.content ?? "").trim());
    if (last) excerpt.textContent = clip(String(last.content).replace(/[*_~`#>]+/g, "").replace(/\s+/g, " ").trim(), 220);
  });
}

function renderChatList() {
  if (viewOpen !== "chats") return;
  const people = new Set(chats.map((chat) => chat.characterIds?.[0]).filter(Boolean));
  clCount.textContent = `이야기 ${chats.length} · 캐릭터 ${people.size}`;
  clModes.replaceChildren(
    ...CL_MODES.map((item) => {
      const count = item.kinds ? chats.filter((chat) => item.kinds.includes(chat.mode)).length : chats.length;
      return h(
        "button",
        { type: "button", role: "tab", class: "mf-cl__mode", "aria-selected": String(clState.mode === item.id), onClick: () => { clState.mode = item.id; renderChatList(); } },
        item.label,
        h("em", { text: String(count) }),
      );
    }),
  );
  clSorts.replaceChildren(
    ...CL_SORTS.map((item) =>
      h("button", { type: "button", role: "radio", class: "mf-cl__sort", "aria-checked": String(clState.sort === item.id), text: item.label, onClick: () => { clState.sort = item.id; renderChatList(); } }),
    ),
  );
  const list = filteredChats();
  if (!list.some((chat) => chat.id === clState.pick)) clState.pick = list[0]?.id ?? null;
  if (!list.length) {
    clList.replaceChildren(h("p", { class: "mf-cl__empty", text: clState.sort === "fav" ? "즐겨찾기한 캐릭터와의 이야기가 아직 없어요." : clState.query ? "찾은 이야기가 없어요." : "아직 이야기가 없어요. + 새 이야기로 시작해 보세요." }));
  } else if (clState.sort === "recent") {
    clList.replaceChildren(h("section", { class: "mf-cl-group mf-cl-group--flat" }, list.map(chatRow)));
  } else {
    clList.replaceChildren(...renderGroups(list));
  }
  renderPreview(list.find((chat) => chat.id === clState.pick));
}

// Leave the list when the home page goes away (a chat or panel opened).
observe(root, () => {
  if (viewOpen && root.dataset.mfScreen !== "home") hideView();
}, { attributes: true, attributeFilter: ["data-mf-screen"] });
listen(doc, "keydown", (event) => {
  if (event.key === "Escape" && viewOpen && !doc.querySelector(".mf-crop, .mf-viewer, .mf-slip, .mf-note-ed") && !phonePage) goHome();
});

// ── User notes: memos the AI always sees, shared across chats.
// Each note is one hidden lorebook (left out of the lorebook library) holding one
// always-on entry. "In every chat" sets the lorebook's scope to all chats;
// otherwise it is on only in the chats you switch it on for.
// Notes made by the 밤의 서재 theme use the same layout and show up here too.
// Only lorebooks tagged as user notes are ever changed. ──

const NOTE_TAGS = ["mf-user-note", "bs-user-note"];
const NOTE_COMMAND_TAGS = ["mf-note-command", "bs-note-command"];
const NOTE_MAX = 20000;

let noteBooks = [];
let notesAt = 0;
const noteBodies = new Map();

async function api(path, method = "GET", body) {
  const response = await marinara.fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`${method} ${path} → ${response.status}`);
  return response.status === 204 ? null : response.json().catch(() => null);
}

const isNoteBook = (book) => Array.isArray(book?.tags) && book.tags.some((tag) => NOTE_TAGS.includes(tag));

function notes() {
  return noteBooks.map((book) => ({
    id: String(book.id),
    title: String(book.name || "이름 없는 노트"),
    chatIds: Array.isArray(book.scope?.chatIds) ? book.scope.chatIds.map(String) : [],
    everywhere: book.scope?.mode === "all",
    command: book.tags.some((tag) => NOTE_COMMAND_TAGS.includes(tag)),
    content: noteBodies.get(String(book.id))?.content ?? null,
    updatedAt: Date.parse(book.updatedAt ?? "") || 0,
    book,
  }));
}

const noteOn = (note, chatId) => note.everywhere || note.chatIds.includes(String(chatId));

async function loadNotes(force) {
  if (!force && Date.now() - notesAt < 15000) return notes();
  try {
    const rows = await api("/api/lorebooks");
    noteBooks = (Array.isArray(rows) ? rows : []).filter(isNoteBook);
    notesAt = Date.now();
  } catch (error) {
    marinara.log.warn("MARINARA FRAME: could not read user notes", error);
  }
  await Promise.all(
    noteBooks
      .filter((book) => force || !noteBodies.has(String(book.id)))
      .map(async (book) => {
        try {
          const entries = await api(`/api/lorebooks/${encodeURIComponent(book.id)}/entries`);
          const entry = Array.isArray(entries) ? entries[0] : null;
          noteBodies.set(String(book.id), { entryId: entry ? String(entry.id) : "", content: String(entry?.content ?? "") });
        } catch {
          noteBodies.set(String(book.id), { entryId: "", content: "" });
        }
      }),
  );
  return notes();
}

/** Keeps the tag family a note was made with (this theme's or 밤의 서재's). */
function noteTags(book, command) {
  const family = book?.tags?.includes("bs-user-note") ? 1 : 0;
  const rest = (book?.tags ?? []).filter((tag) => !NOTE_TAGS.includes(tag) && !NOTE_COMMAND_TAGS.includes(tag));
  return [...rest, NOTE_TAGS[family], ...(command ? [NOTE_COMMAND_TAGS[family]] : [])];
}

async function patchScope(note, scope) {
  const before = note.book.scope;
  note.book.scope = scope;
  rerenderNotes();
  try {
    await api(`/api/lorebooks/${encodeURIComponent(note.id)}`, "PATCH", { scope });
  } catch (error) {
    note.book.scope = before;
    rerenderNotes();
    marinara.log.warn("MARINARA FRAME: could not switch a user note", error);
    notice("노트를 켜고 끄지 못했어요. 잠시 뒤 다시 해 보세요.");
  }
}

/** Switches a note on or off in one chat. A note that is on everywhere is changed from the notes page. */
function toggleNoteIn(note, chatId) {
  if (note.everywhere || !chatId) return;
  const id = String(chatId);
  const chatIds = note.chatIds.includes(id) ? note.chatIds.filter((item) => item !== id) : [...note.chatIds, id];
  return patchScope(note, { mode: "specific", chatIds });
}

/** Turning "every chat" off keeps the chats the note was on in before. */
function toggleNoteEverywhere(note) {
  return patchScope(note, { mode: note.everywhere ? "specific" : "all", chatIds: note.chatIds });
}

// ── A short message at the bottom of the screen ──

let noticeTimer = 0;
const noticeBox = h("div", { class: "mf-ui mf-notice", role: "status", hidden: true });
doc.body.append(noticeBox);
cleanups.push(() => noticeBox.remove());
function notice(text) {
  noticeBox.textContent = text;
  noticeBox.hidden = false;
  marinara.clearTimeout?.(noticeTimer);
  noticeTimer = marinara.setTimeout(() => (noticeBox.hidden = true), 2600);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    notice("내용을 복사했어요.");
  } catch {
    notice("복사하지 못했어요.");
  }
}

const noteSwitch = (on, label, run, disabled) =>
  h("button", { type: "button", role: "switch", class: "mf-switch", "aria-checked": String(!!on), "aria-label": label, disabled: !!disabled, onClick: run }, h("i"));

const COPY = ["M9 9h10v10H9z", "M5 15V5h10"];
const PEN = ["M4 20h4L19 9l-4-4L4 16z", "M13 7l4 4"];

// ── Note editor ──

let editorOpen = null;
function openNoteEditor(note, options = {}) {
  editorOpen?.close();
  const draft = {
    title: note?.title ?? "",
    content: note?.content ?? "",
    everywhere: note ? note.everywhere : !!options.everywhere,
    command: note ? note.command : false,
  };
  let busy = false;
  const title = h("input", { type: "text", class: "mf-note-ed__title", maxlength: "120", placeholder: "예: 문체 지침", "aria-label": "노트 이름" });
  title.value = draft.title;
  const area = h("textarea", { class: "mf-note-ed__area", rows: "10", maxlength: String(NOTE_MAX), placeholder: "AI에게 늘 알려 줄 내용을 적어요. 지침, 기억해 둘 설정, 인물 메모 같은 것." });
  area.value = draft.content;
  const count = h("small", { class: "mf-note-ed__count" });
  const counted = () => (count.textContent = `${area.value.length.toLocaleString("ko-KR")} / ${NOTE_MAX.toLocaleString("ko-KR")}자`);
  area.addEventListener("input", counted);
  counted();
  const insert = (value) => {
    const start = area.selectionStart ?? area.value.length;
    area.setRangeText(value, start, area.selectionEnd ?? start, "end");
    area.focus();
    counted();
  };
  const option = (label, hint, key) => {
    const button = noteSwitch(draft[key], label, () => {
      draft[key] = !draft[key];
      button.setAttribute("aria-checked", String(draft[key]));
    });
    return h("div", { class: "mf-note-ed__option" }, h("span", null, h("b", { text: label }), h("small", { text: hint })), button);
  };
  const save = h("button", { type: "button", class: "mf-btn mf-btn--primary", text: "저장" });
  const close = () => {
    backdrop.remove();
    doc.removeEventListener("keydown", onKey, true);
    editorOpen = null;
  };
  const onKey = (event) => {
    if (event.key !== "Escape") return;
    event.stopImmediatePropagation();
    close();
  };
  save.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    save.textContent = "저장 중…";
    try {
      await saveNote(note, { ...draft, title: title.value.trim() || "이름 없는 노트", content: area.value }, options.enableFor);
      close();
      notice("유저 노트를 저장했어요.");
    } catch (error) {
      marinara.log.warn("MARINARA FRAME: could not save a user note", error);
      notice("저장하지 못했어요. 잠시 뒤 다시 해 보세요.");
      busy = false;
      save.textContent = "저장";
    }
  });
  const remove = note
    ? h("button", {
        type: "button",
        class: "mf-note-ed__delete",
        text: "지우기",
        onClick: async () => {
          if (busy || !confirm(`'${note.title}' 노트를 지울까요? 지우면 되돌릴 수 없어요.`)) return;
          busy = true;
          try {
            await api(`/api/lorebooks/${encodeURIComponent(note.id)}`, "DELETE");
            noteBooks = noteBooks.filter((book) => String(book.id) !== note.id);
            noteBodies.delete(note.id);
            close();
            rerenderNotes();
            notice("노트를 지웠어요.");
          } catch (error) {
            marinara.log.warn("MARINARA FRAME: could not delete a user note", error);
            notice("지우지 못했어요.");
            busy = false;
          }
        },
      })
    : null;
  const box = h(
    "div",
    { class: "mf-note-ed", role: "dialog", "aria-modal": "true", "aria-label": note ? "노트 고치기" : "새 노트" },
    h("header", { class: "mf-note-ed__head" }, h("b", { text: note ? "노트 고치기" : "새 노트" }), h("button", { type: "button", class: "mf-note-ed__x", "aria-label": "닫기", text: "✕", onClick: close })),
    h("label", { class: "mf-note-ed__field" }, h("span", null, "이름 ", h("em", { text: "AI에게는 전달되지 않아요" })), title),
    h("label", { class: "mf-note-ed__field" }, h("span", { text: "내용" }), area),
    h(
      "div",
      { class: "mf-note-ed__tools" },
      h("button", { type: "button", class: "mf-note-ed__chip", text: "+ 캐릭터 이름", title: "캐릭터 이름이 들어갈 자리", onClick: () => insert("{{char}}") }),
      h("button", { type: "button", class: "mf-note-ed__chip", text: "+ 유저 이름", title: "내 이름이 들어갈 자리", onClick: () => insert("{{user}}") }),
      h("span", { class: "mf-note-ed__gap" }),
      count,
      h("button", { type: "button", class: "mf-note-ed__icon", title: "내용 복사", "aria-label": "내용 복사", onClick: () => void copyText(area.value) }, svg(COPY, 15)),
    ),
    option("모든 이야기에서 켜기", "끄면 채팅마다 따로 켜요", "everywhere"),
    option("명령·지침으로 표시", "목록에서 메모와 구분해 보여요", "command"),
    h("footer", { class: "mf-note-ed__foot" }, remove, h("span", { class: "mf-note-ed__gap" }), h("button", { type: "button", class: "mf-btn", text: "취소", onClick: close }), save),
  );
  const backdrop = h("div", { class: "mf-note-ed__backdrop", onMousedown: (event) => event.target === backdrop && close() }, box);
  ui.append(backdrop);
  doc.addEventListener("keydown", onKey, true);
  editorOpen = { close };
  (note ? area : title).focus();
}
cleanups.push(() => editorOpen?.close());

async function saveNote(note, draft, enableFor) {
  if (note) {
    const scope = { mode: draft.everywhere ? "all" : "specific", chatIds: note.chatIds };
    const tags = noteTags(note.book, draft.command);
    await api(`/api/lorebooks/${encodeURIComponent(note.id)}`, "PATCH", { name: draft.title, tags, scope });
    Object.assign(note.book, { name: draft.title, tags, scope, updatedAt: new Date().toISOString() });
    const stored = noteBodies.get(note.id);
    if (stored?.entryId) {
      await api(`/api/lorebooks/${encodeURIComponent(note.id)}/entries/${encodeURIComponent(stored.entryId)}`, "PATCH", { name: draft.title, content: draft.content });
      noteBodies.set(note.id, { entryId: stored.entryId, content: draft.content });
    } else {
      const entry = await api(`/api/lorebooks/${encodeURIComponent(note.id)}/entries`, "POST", { name: draft.title, content: draft.content, constant: true, position: 2, depth: 4, role: "system", keys: [] });
      noteBodies.set(note.id, { entryId: String(entry?.id ?? ""), content: draft.content });
    }
  } else {
    const book = await api("/api/lorebooks", "POST", {
      name: draft.title,
      description: "MARINARA FRAME user note",
      category: "uncategorized",
      isGlobal: true,
      hiddenFromLibrary: true,
      tags: noteTags(null, draft.command),
      scope: { mode: draft.everywhere ? "all" : "specific", chatIds: enableFor ? [String(enableFor)] : [] },
    });
    const entry = await api(`/api/lorebooks/${encodeURIComponent(book.id)}/entries`, "POST", { name: draft.title, content: draft.content, constant: true, position: 2, depth: 4, role: "system", keys: [] });
    noteBodies.set(String(book.id), { entryId: String(entry?.id ?? ""), content: draft.content });
    noteBooks = [...noteBooks, book];
  }
  rerenderNotes();
}

// ── Notes page (inside the home, like the chat list) ──

const unState = { filter: "all" };
const unCount = h("span", { class: "mf-cl__count" });
const unFilters = h("div", { class: "mf-cl__modes", role: "tablist", "aria-label": "노트 종류" });
const unList = h("div", { class: "mf-un__list" });
const unInner = h(
  "div",
  { class: "mf-home__inner mf-cl mf-un", hidden: true },
  h(
    "div",
    { class: "mf-p-head mf-cl__head" },
    h("div", { class: "mf-cl__title" }, h("h1", { class: "mf-p-head__title", text: "USER NOTES" }), unCount),
    h("span", { class: "mf-un__spacer" }),
    h("button", { type: "button", class: "mf-btn mf-btn--primary mf-p-new", text: "+ 새 노트", onClick: () => openNoteEditor(null) }),
  ),
  h("p", { class: "mf-un__lead", text: "여러 이야기에 함께 쓰는 메모예요. 왼쪽 스위치를 켜면 모든 이야기에 들어가고, 끄면 채팅 설정 › 유저 노트에서 이야기마다 켜고 끌 수 있어요." }),
  h("div", { class: "mf-cl__bar" }, unFilters),
  unList,
);
home.append(unInner);
views.notes = unInner;

function openNotes() {
  showView("notes");
  renderNotesPage();
  void loadNotes(true).then(renderNotesPage);
}

// ── API 영수증 · 크레딧: 파일 끝의 말랑 영수증 모듈이 이 쪽의 .mf-rcv__body 안에 그린다. ──

const rcInner = h(
  "div",
  { class: "mf-home__inner mf-cl mf-rcv", hidden: true },
  h(
    "div",
    { class: "mf-p-head mf-cl__head" },
    h("div", { class: "mf-cl__title" }, h("h1", { class: "mf-p-head__title", text: "RECEIPT" }), h("span", { class: "mf-cl__count", text: "API 영수증 · 크레딧" })),
  ),
  h("p", { class: "mf-un__lead", text: "채팅에 남은 토큰과 모델 단가로 API 사용액을 어림해요. 실제 청구액과 다를 수 있으니 정확한 금액은 각 사이트에서도 확인해 주세요." }),
  h("div", { class: "mf-rcv__body" }),
);
home.append(rcInner);
views.receipt = rcInner;

function openReceipt() {
  showView("receipt");
  doc.dispatchEvent(new CustomEvent("mf:receipt-view"));
}
// 대화 화면의 영수증 쪽지에서 「API 영수증 열기」를 누르면
doc.addEventListener("mf:open-receipt", openReceipt);
cleanups.push(() => doc.removeEventListener("mf:open-receipt", openReceipt));

const lineOf = (text, fallback) => String(text ?? "").replace(/\s+/g, " ").trim() || fallback;
const dateOf = (ms) => (ms ? new Date(ms).toLocaleDateString("ko-KR", { month: "2-digit", day: "2-digit" }).replace(/\.\s?/g, ".").replace(/\.$/, "") : "");

function scopeLabel(note) {
  if (note.everywhere) return "모든 이야기에서";
  return note.chatIds.length ? `이야기 ${note.chatIds.length}곳에서 켜짐` : "아직 켜진 곳 없음";
}

function renderNotesPage() {
  if (viewOpen !== "notes") return;
  const all = notes();
  const on = all.filter((note) => note.everywhere).length;
  unCount.textContent = `노트 ${all.length}개 · 모든 이야기에 켜짐 ${on}`;
  const FILTERS = [
    ["all", "전체", () => true],
    ["command", "명령·지침", (note) => note.command],
    ["memo", "메모", (note) => !note.command],
    ["everywhere", "모든 이야기", (note) => note.everywhere],
  ];
  unFilters.replaceChildren(
    ...FILTERS.map(([id, label, test]) =>
      h("button", { type: "button", role: "tab", class: "mf-cl__mode", "aria-selected": String(unState.filter === id), onClick: () => { unState.filter = id; renderNotesPage(); } }, label, h("em", { text: String(all.filter(test).length) })),
    ),
  );
  const shown = all.filter(FILTERS.find(([id]) => id === unState.filter)[2]);
  if (!shown.length) {
    unList.replaceChildren(h("p", { class: "mf-cl__empty", text: all.length ? "이 종류의 노트가 없어요." : "아직 유저 노트가 없어요. + 새 노트로 자주 쓰는 지침이나 설정을 적어 두세요." }));
    return;
  }
  unList.replaceChildren(
    ...shown.map((note) =>
      h(
        "article",
        { class: `mf-un-card${note.everywhere ? " mf-un-card--on" : ""}` },
        noteSwitch(note.everywhere, `${note.title} 모든 이야기에서 켜기`, () => void toggleNoteEverywhere(note)),
        h(
          "button",
          { type: "button", class: "mf-un-card__main", onClick: () => openNoteEditor(note) },
          h("span", { class: "mf-un-card__scope", text: scopeLabel(note) }),
          h("span", { class: "mf-un-card__head" }, h("span", { class: `mf-un-badge${note.command ? " mf-un-badge--cmd" : ""}`, text: note.command ? "명령·지침" : "메모" }), h("b", { text: note.title })),
          h("span", { class: "mf-un-card__text", text: note.content === null ? "불러오는 중…" : lineOf(note.content, "내용이 없어요.") }),
          h("small", { class: "mf-un-card__meta", text: [note.content === null ? "" : `${note.content.length.toLocaleString("ko-KR")}자`, note.updatedAt ? `${dateOf(note.updatedAt)} 고침` : ""].filter(Boolean).join(" · ") }),
        ),
        h(
          "span",
          { class: "mf-un-card__tools" },
          h("button", { type: "button", class: "mf-note-ed__icon", title: "내용 복사", "aria-label": `${note.title} 내용 복사`, onClick: () => void copyText(note.content ?? "") }, svg(COPY, 15)),
          h("button", { type: "button", class: "mf-note-ed__icon", title: "고치기", "aria-label": `${note.title} 고치기`, onClick: () => openNoteEditor(note) }, svg(PEN, 15)),
        ),
      ),
    ),
  );
}

/** The notes list for one chat, used by the chat settings window. */
function chatNotesBlock(chatId) {
  const all = notes();
  const on = all.filter((note) => noteOn(note, chatId)).length;
  return h(
    "div",
    { class: "mf-cs-notes" },
    h(
      "div",
      { class: "mf-cs-notes__head" },
      h("b", { text: "함께 쓰는 노트" }),
      h("small", { text: `켜짐 ${on} / ${all.length}` }),
      h("span", { class: "mf-note-ed__gap" }),
      h("button", { type: "button", class: "mf-cs-notes__new", text: "+ 새 노트", onClick: () => openNoteEditor(null, { enableFor: chatId }) }),
    ),
    all.length
      ? all.map((note) =>
          h(
            "div",
            { class: `mf-cs-note${noteOn(note, chatId) ? " mf-cs-note--on" : ""}` },
            noteSwitch(noteOn(note, chatId), `${note.title} 이 이야기에서 켜기`, () => void toggleNoteIn(note, chatId), note.everywhere),
            h(
              "span",
              { class: "mf-cs-note__body" },
              h("b", null, note.title, note.command ? h("span", { class: "mf-un-badge mf-un-badge--cmd", text: "명령·지침" }) : null, note.everywhere ? " 🔒" : null),
              h("small", { text: note.everywhere ? "모든 이야기에서 켜짐 · 유저 노트 페이지에서 바꿔요" : note.content === null ? "불러오는 중…" : lineOf(note.content, "내용이 없어요.") }),
            ),
            h("button", { type: "button", class: "mf-note-ed__icon", title: "내용 복사", "aria-label": `${note.title} 내용 복사`, onClick: () => void copyText(note.content ?? "") }, svg(COPY, 15)),
            h("button", { type: "button", class: "mf-note-ed__icon", title: "고치기", "aria-label": `${note.title} 고치기`, onClick: () => openNoteEditor(note) }, svg(PEN, 15)),
          ),
        )
      : h("p", { class: "mf-cs-notes__empty", text: "아직 노트가 없어요. + 새 노트로 만들면 이 이야기에서 바로 켜져요." }),
    h("button", { type: "button", class: "mf-cs-notes__all", text: "유저 노트 전체 관리 ›", onClick: () => openNotes() }),
  );
}

function rerenderNotes() {
  renderNotesPage();
  renderNotesSection();
}

// ── Easy lorebook and preset pages (inside the home, like the chat list).
// Lorebooks read as a book of settings: where each one switches on, and for
// every page when it goes in ("always" or "when these words come up").
// Presets read as a style guide: the blocks in the order the AI reads them,
// and four plain sliders for the generation values.
// Small switches (an entry or a block on/off, the four sliders) save here;
// everything else opens Marinara's own editor. ──

ENGINE.push("openLorebookDetail", "openPresetDetail", "openCharacterDetail");

const BOOK = ["M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z", "M4 19V5", "M8 7h7"];
/** A fountain-pen nib: presets are the AI's writing guide. */
const NIB = ["M12 21l-5-9 2-7h6l2 7z", "M12 21v-7.5", "M12 11.5a1.4 1.4 0 1 0 0 .01", "M9.5 3h5"];
const leadIcon = (paths) => h("span", { class: "mf-bk__lead-icon", "aria-hidden": "true" }, svg(paths, 15));

function openStockDetail(kind, id) {
  const open = engine(kind === "lorebook" ? "openLorebookDetail" : "openPresetDetail");
  hideView();
  if (open) {
    engine("closeRightPanel")?.();
    open(id);
    marinara.setTimeout(refresh, 150);
  } else openStock(kind === "lorebook" ? "lorebooks" : "presets");
}

/** One line of text without markdown marks. */
const plain = (text, fallback) => lineOf(String(text ?? "").replace(/[*_~`#>]+/g, ""), fallback);

const chatsUsing = (test) => chats.filter(test).length;

/** The page inside a view (one lorebook, preset or connection) shows on its own; the list hides. */
function setSub(inner, id) {
  inner.dataset.mfMode = id ? "detail" : "list";
  if (root.dataset.mfView !== inner.dataset.mfName) return;
  if (id) root.dataset.mfSub = id;
  else delete root.dataset.mfSub;
  trackScreen();
}

const toTop = () => home.closest('[data-component="HomeBrowserHub"]')?.scrollTo?.({ top: 0 });
const backLink = (label, run) => h("button", { type: "button", class: "mf-bk-back", onClick: run }, h("span", { "aria-hidden": "true", text: "←" }), label);

/** Search box and sort menu over a list. */
function listTools(placeholder, sorts, state, render) {
  const input = h("input", { type: "search", class: "mf-cl__search-input", placeholder, "aria-label": placeholder });
  input.addEventListener("input", () => {
    state.find = input.value.trim().toLowerCase();
    render();
  });
  const select = h("select", { class: "mf-ly__sort", "aria-label": "정렬" }, sorts.map(([id, label]) => h("option", { value: id, text: label })));
  select.value = state.sort;
  select.addEventListener("change", () => {
    state.sort = select.value;
    render();
  });
  return h("div", { class: "mf-bk-find" }, h("label", { class: "mf-p-search mf-bk-find__search" }, svg(SEARCH, 14), input), select);
}

const byName = (a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), "ko");
const byRecent = (a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? ""));

// ── Lorebooks ──

const lbState = { filter: "all", pick: null, query: "", find: "", sort: "name", entries: new Map() };
const lbCount = h("span", { class: "mf-cl__count" });
const lbFilters = h("div", { class: "mf-cl__modes", role: "tablist", "aria-label": "로어북 종류" });
const lbList = h("div", { class: "mf-bk__list" });
const lbDetail = h("section", { class: "mf-bk__detail", "aria-label": "로어북 내용" });
const lbInner = h(
  "div",
  { class: "mf-home__inner mf-cl mf-bk", "data-mf-name": "lorebooks", "data-mf-mode": "list", hidden: true },
  h(
    "div",
    { class: "mf-p-head mf-cl__head" },
    h("div", { class: "mf-cl__title" }, h("h1", { class: "mf-p-head__title", text: "LOREBOOKS" }), lbCount),
    h("span", { class: "mf-un__spacer" }),
    h("button", { type: "button", class: "mf-btn mf-p-new", text: "Marinara에서 열기", onClick: () => { hideView(); openStock("lorebooks"); } }),
  ),
  h("p", { class: "mf-bk__lead" }, leadIcon(BOOK), "로어북은 AI가 필요할 때 펼쳐 보는 ", h("b", { text: "설정집" }), "이에요. 대화에 특정 낱말이 나오면 그 쪽만 꺼내 읽어요."),
  h("div", { class: "mf-cl__bar mf-bk__bar" }, lbFilters),
  listTools("로어북 이름 찾기", [["name", "이름순"], ["recent", "최근 고친 순"], ["pages", "쪽 많은 순"]], lbState, () => renderLorebooks()),
  h("div", { class: "mf-bk__body" }, lbList, lbDetail),
);
home.append(lbInner);
views.lorebooks = lbInner;

let lorebooks = [];
async function loadLorebooks() {
  try {
    const rows = await api("/api/lorebooks");
    lorebooks = (Array.isArray(rows) ? rows : []).filter((book) => !book.hiddenFromLibrary && !isNoteBook(book));
  } catch (error) {
    marinara.log.warn("MARINARA FRAME: could not read lorebooks", error);
  }
}

async function loadEntries(id, force) {
  if (!force && lbState.entries.has(id)) return lbState.entries.get(id);
  try {
    const rows = await api(`/api/lorebooks/${encodeURIComponent(id)}/entries`);
    lbState.entries.set(id, Array.isArray(rows) ? rows : []);
  } catch {
    lbState.entries.set(id, []);
  }
  return lbState.entries.get(id);
}

function openLorebooks() {
  showView("lorebooks");
  lbState.pick = null;
  renderLorebooks();
  void Promise.all([loadLorebooks(), loadCharacters(), loadChats()]).then(async () => {
    await Promise.all(lorebooks.map((book) => loadEntries(book.id)));
    renderLorebooks();
  });
}

function showLorebook(id) {
  lbState.pick = id;
  lbState.query = "";
  renderLorebooks();
  toTop();
}

const chatsWithBook = (book) => chatsUsing((chat) => Array.isArray(chat.metadata?.activeLorebookIds) && chat.metadata.activeLorebookIds.includes(book.id));

/** Where a lorebook switches on, in one short line. */
function bookScope(book) {
  if (!book.enabled) return { kind: "off", label: "꺼짐", long: "지금은 꺼져 있어요" };
  const ids = Array.isArray(book.characterIds) && book.characterIds.length ? book.characterIds : book.characterId ? [book.characterId] : [];
  if (ids.length) {
    const names = ids.map((id) => characters.find((char) => char.id === id)?.card?.name).filter(Boolean);
    const label = names.length ? names.join(", ") : `캐릭터 ${ids.length}명`;
    return { kind: "char", label: `캐릭터: ${label}`, long: `${label}${withJosa(label)} 대화할 때 켜져요` };
  }
  if (book.isGlobal) {
    if (book.scope?.mode === "specific") return { kind: "chat", label: `채팅 ${book.scope.chatIds?.length ?? 0}곳`, long: `고른 채팅 ${book.scope.chatIds?.length ?? 0}곳에서 켜져요` };
    return { kind: "all", label: "어디서나", long: "모든 이야기에서 켜져요" };
  }
  const used = chatsWithBook(book);
  return { kind: "chat", label: used ? `채팅 ${used}곳` : "채팅에서 켤 때", long: used ? `이 로어북을 켠 채팅 ${used}곳에서 쓰여요` : "채팅 설정 › 로어북에서 켜면 쓰여요" };
}

const LB_FILTERS = [
  ["all", "전체", () => true],
  ["anywhere", "어디서나", (book) => bookScope(book).kind === "all"],
  ["char", "캐릭터", (book) => bookScope(book).kind === "char"],
  ["chat", "채팅", (book) => bookScope(book).kind === "chat"],
  ["off", "꺼짐", (book) => bookScope(book).kind === "off"],
];

function renderLorebooks() {
  if (viewOpen !== "lorebooks") return;
  lbCount.textContent = `로어북 ${lorebooks.length}`;
  lbFilters.replaceChildren(
    ...LB_FILTERS.map(([id, label, test]) =>
      h("button", { type: "button", role: "tab", class: "mf-cl__mode", "aria-selected": String(lbState.filter === id), onClick: () => { lbState.filter = id; renderLorebooks(); } }, label, h("em", { text: String(lorebooks.filter(test).length) })),
    ),
  );
  const pages = (book) => lbState.entries.get(book.id)?.length ?? 0;
  const sorter = lbState.sort === "recent" ? byRecent : lbState.sort === "pages" ? (x, y) => pages(y) - pages(x) || byName(x, y) : byName;
  const shown = lorebooks
    .filter(LB_FILTERS.find(([id]) => id === lbState.filter)[2])
    .filter((item) => !lbState.find || [item.name, item.description].some((text) => String(text ?? "").toLowerCase().includes(lbState.find)))
    .sort(sorter);
  const book = lorebooks.find((item) => item.id === lbState.pick) ?? null;
  if (lbState.pick && !book && lorebooks.length) lbState.pick = null;
  setSub(lbInner, lbState.pick);
  lbList.replaceChildren(
    ...(shown.length
      ? shown.map((item) => {
          const scope = bookScope(item);
          const count = lbState.entries.get(item.id)?.length;
          return h(
            "button",
            { type: "button", class: `mf-bk-item mf-bk-item--card mf-bk-item--${scope.kind}`, onClick: () => showLorebook(item.id) },
            h("span", { class: "mf-bk-item__icon", "aria-hidden": "true" }, svg(BOOK, 17)),
            h(
              "span",
              { class: "mf-bk-item__text" },
              h("b", { text: item.name || "이름 없는 로어북" }),
              h("small", { class: "mf-bk-item__scope", text: scope.label }),
              h("small", { text: [count === undefined ? "" : `쪽 ${count}`, plain(item.description, "")].filter(Boolean).join(" · ") }),
            ),
          );
        })
      : [h("p", { class: "mf-cl__empty", text: !lorebooks.length ? "아직 로어북이 없어요." : lbState.find ? "찾은 로어북이 없어요." : "이 종류의 로어북이 없어요." })]),
  );
  renderBookDetail(book);
}

function entryWhen(entry) {
  if (entry.constant) return h("span", { class: "mf-bk-when" }, h("span", { class: "mf-bk-when__label", text: "언제 들어가나" }), h("span", { class: "mf-bk-key mf-bk-key--always", text: "늘" }));
  const keys = (entry.keys ?? []).filter(Boolean);
  const also = (entry.selective ? entry.secondaryKeys ?? [] : []).filter(Boolean);
  return h(
    "span",
    { class: "mf-bk-when" },
    h("span", { class: "mf-bk-when__label", text: keys.length ? "이 낱말이 나오면" : "낱말이 아직 없어요" }),
    keys.slice(0, 8).map((key) => h("span", { class: "mf-bk-key", text: key })),
    keys.length > 8 ? h("span", { class: "mf-bk-when__more", text: `외 ${keys.length - 8}` }) : null,
    also.length ? h("span", { class: "mf-bk-when__more", text: `· 그리고 ${also.slice(0, 3).join(", ")} 도 함께` }) : null,
  );
}

async function toggleEntry(book, entry) {
  const next = !entry.enabled;
  entry.enabled = next;
  renderLorebooks();
  try {
    await api(`/api/lorebooks/${encodeURIComponent(book.id)}/entries/${encodeURIComponent(entry.id)}`, "PATCH", { enabled: next });
  } catch (error) {
    entry.enabled = !next;
    renderLorebooks();
    marinara.log.warn("MARINARA FRAME: could not switch a lorebook entry", error);
    notice("쪽을 켜고 끄지 못했어요.");
  }
}

const lbSearch = h("input", { type: "search", class: "mf-cl__search-input", placeholder: "쪽 찾기", "aria-label": "쪽 찾기" });
lbSearch.addEventListener("input", () => {
  lbState.query = lbSearch.value.trim().toLowerCase();
  renderLorebooks();
});

function renderBookDetail(book) {
  if (!book) {
    lbDetail.replaceChildren();
    return;
  }
  const scope = bookScope(book);
  const entries = lbState.entries.get(book.id);
  const always = entries?.filter((entry) => entry.enabled !== false && entry.constant).length ?? 0;
  const keyed = entries?.filter((entry) => entry.enabled !== false && !entry.constant).length ?? 0;
  const off = entries?.filter((entry) => entry.enabled === false).length ?? 0;
  const tokens = entries ? Math.round(entries.reduce((sum, entry) => sum + String(entry.content ?? "").length, 0) / 2.2) : 0;
  if (lbSearch.value.trim().toLowerCase() !== lbState.query) lbSearch.value = lbState.query;
  const list = (entries ?? []).filter((entry) => !lbState.query || [entry.name, entry.content, ...(entry.keys ?? [])].some((text) => String(text ?? "").toLowerCase().includes(lbState.query)));
  lbDetail.replaceChildren(...[
    backLink("로어북 목록", () => showLorebook(null)),
    h(
      "header",
      { class: "mf-bk-head" },
      h("span", { class: "mf-bk-head__icon", "aria-hidden": "true" }, svg(BOOK, 22)),
      h("span", { class: "mf-bk-head__text" }, h("h2", { text: book.name || "이름 없는 로어북" }), h("small", { text: [scope.long, entries ? `쪽 ${entries.length}` : "", tokens ? `약 ${tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : tokens} 토큰` : ""].filter(Boolean).join(" · ") })),
      h("button", { type: "button", class: "mf-btn", text: "어디에 켤까요?", onClick: () => openStockDetail("lorebook", book.id) }),
    ),
    h(
      "div",
      { class: "mf-bk-tools" },
      h("label", { class: "mf-p-search mf-bk-tools__search" }, svg(SEARCH, 14), lbSearch),
      h("span", { class: "mf-bk-tools__sum", text: entries ? `늘 넣기 ${always} · 낱말이 나오면 ${keyed} · 꺼짐 ${off}` : "불러오는 중…" }),
      h("button", { type: "button", class: "mf-cs-notes__new", text: "+ 새 쪽", onClick: () => openStockDetail("lorebook", book.id) }),
    ),
    entries && !list.length ? h("p", { class: "mf-cl__empty", text: entries.length ? "찾은 쪽이 없어요." : "아직 쪽이 없어요. + 새 쪽으로 첫 설정을 적어 보세요." }) : null,
    h(
      "div",
      { class: "mf-bk-entries" },
      list.map((entry) =>
        h(
          "article",
          { class: `mf-bk-entry${entry.enabled === false ? " mf-bk-entry--off" : ""}` },
          h(
            "div",
            { class: "mf-bk-entry__top" },
            h("b", { text: entry.name || "이름 없는 쪽" }),
            entry.enabled === false ? h("span", { class: "mf-un-badge", text: "꺼둠" }) : null,
            h("span", { class: "mf-note-ed__gap" }),
            noteSwitch(entry.enabled !== false, `${entry.name || "쪽"} 켜기`, () => void toggleEntry(book, entry)),
            h("button", { type: "button", class: "mf-note-ed__icon", title: "Marinara에서 고치기", "aria-label": `${entry.name || "쪽"} 고치기`, onClick: () => { const open = engine("openLorebookDetail"); hideView(); if (open) open(book.id, { entryId: entry.id }); else openStock("lorebooks"); } }, svg(PEN, 15)),
          ),
          h("p", { class: "mf-bk-entry__text", text: plain(entry.content, "내용이 없어요.") }),
          entryWhen(entry),
        ),
      ),
    ),
    h("p", { class: "mf-bk-foot" }, "넣는 순서·깊이, 확률 같은 세부 값은 ", h("button", { type: "button", class: "mf-bk-link", text: "Marinara 편집기", onClick: () => openStockDetail("lorebook", book.id) }), "에서 고쳐요."),
  ].filter(Boolean));
}

// ── Presets ──

const prState = { pick: null, find: "", sort: "name", full: new Map() };
const prCount = h("span", { class: "mf-cl__count" });
const prList = h("div", { class: "mf-bk__list" });
const prDetail = h("section", { class: "mf-bk__detail", "aria-label": "프리셋 내용" });
const prInner = h(
  "div",
  { class: "mf-home__inner mf-cl mf-bk mf-pr", "data-mf-name": "presets", "data-mf-mode": "list", hidden: true },
  h(
    "div",
    { class: "mf-p-head mf-cl__head" },
    h("div", { class: "mf-cl__title" }, h("h1", { class: "mf-p-head__title", text: "PRESETS" }), prCount),
    h("span", { class: "mf-un__spacer" }),
    h("button", { type: "button", class: "mf-btn mf-p-new", text: "Marinara에서 열기", onClick: () => { hideView(); openStock("presets"); } }),
  ),
  h("p", { class: "mf-bk__lead" }, leadIcon(NIB), "프리셋은 AI에게 주는 ", h("b", { text: "말투 지침서" }), "예요. 위에서 아래 순서로 읽어요."),
  listTools("프리셋 이름 찾기", [["name", "이름순"], ["recent", "최근 고친 순"], ["used", "많이 쓰는 순"]], prState, () => renderPresets()),
  h("div", { class: "mf-bk__body" }, prList, prDetail),
);
home.append(prInner);
views.presets = prInner;

let presets = [];
async function loadPresets() {
  try {
    const rows = await api("/api/prompts");
    presets = Array.isArray(rows) ? rows : [];
  } catch (error) {
    marinara.log.warn("MARINARA FRAME: could not read presets", error);
  }
}

async function loadPresetFull(id, force) {
  if (!force && prState.full.has(id)) return prState.full.get(id);
  try {
    prState.full.set(id, await api(`/api/prompts/${encodeURIComponent(id)}/full`));
  } catch {
    prState.full.set(id, null);
  }
  return prState.full.get(id);
}

function openPresets() {
  showView("presets");
  prState.pick = null;
  renderPresets();
  void Promise.all([loadPresets(), loadChats()]).then(renderPresets);
}

async function showPreset(id) {
  prState.pick = id;
  renderPresets();
  toTop();
  if (!id) return;
  await loadPresetFull(id);
  renderPresets();
}

const parseJson = (value, fallback) => {
  if (value && typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};
const truthy = (value) => value === true || value === "true";
const readOnlyPreset = (preset) => !!preset?.systemKey;

function renderPresets() {
  if (viewOpen !== "presets") return;
  prCount.textContent = `프리셋 ${presets.length}`;
  const used = (preset) => chatsUsing((chat) => chat.promptPresetId === preset.id);
  const sorter = prState.sort === "recent" ? byRecent : prState.sort === "used" ? (x, y) => used(y) - used(x) || byName(x, y) : byName;
  const shown = presets.filter((preset) => !prState.find || [preset.name, preset.description].some((text) => String(text ?? "").toLowerCase().includes(prState.find))).sort(sorter);
  const picked = presets.find((preset) => preset.id === prState.pick) ?? null;
  if (prState.pick && !picked && presets.length) prState.pick = null;
  setSub(prInner, prState.pick);
  prList.replaceChildren(
    ...(shown.length
      ? shown.map((preset) => {
          const count = used(preset);
          const blocks = parseJson(preset.sectionOrder, []).length;
          return h(
            "button",
            { type: "button", class: `mf-bk-item mf-bk-item--card${count ? " mf-bk-item--all" : ""}`, onClick: () => void showPreset(preset.id) },
            h("span", { class: "mf-bk-item__icon", "aria-hidden": "true" }, svg(NIB, 17)),
            h(
              "span",
              { class: "mf-bk-item__text" },
              h("b", { text: preset.name || "이름 없는 프리셋" }),
              h("small", { class: "mf-bk-item__scope", text: count ? `● 대화 ${count}곳에서 쓰는 중` : readOnlyPreset(preset) ? "기본 제공" : preset.isDefault ? "기본" : "쉬는 중" }),
              h("small", { text: [`블록 ${blocks}`, plain(preset.description, "")].filter(Boolean).join(" · ") }),
            ),
          );
        })
      : [h("p", { class: "mf-cl__empty", text: presets.length ? "찾은 프리셋이 없어요." : "아직 프리셋이 없어요." })]),
  );
  renderPresetDetail(picked);
}

const SLIDERS = [
  { key: "temperature", label: "창의성", low: "차분하게", high: "엉뚱하게", min: 0, max: 2, step: 0.05, show: (v) => v.toFixed(2).replace(/0$/, "") },
  { key: "maxTokens", label: "답 길이", low: "짧게", high: "길게", min: 256, max: 16384, step: 256, show: (v) => `약 ${Math.round(v * 0.9).toLocaleString("ko-KR")}자` },
  { key: "frequencyPenalty", label: "같은 말 피하기", low: "안 함", high: "강하게", min: 0, max: 2, step: 0.05, show: (v) => (v === 0 ? "안 함" : v < 0.5 ? "조금" : v < 1.2 ? "보통" : "강하게") },
  { key: "maxContext", label: "기억하는 양", low: "적게", high: "많이", min: 4096, max: 200000, step: 4096, show: (v) => `${Math.round(v / 1000)}k 토큰` },
];

async function saveParameter(preset, key, value) {
  try {
    await api(`/api/prompts/${encodeURIComponent(preset.id)}`, "PATCH", { parameters: { [key]: value } });
    const params = parseJson(preset.parameters, {});
    params[key] = value;
    preset.parameters = JSON.stringify(params);
    notice("저장했어요.");
  } catch (error) {
    marinara.log.warn("MARINARA FRAME: could not save a preset value", error);
    notice("저장하지 못했어요.");
    renderPresets();
  }
}

async function toggleBlock(preset, section) {
  const next = !truthy(section.enabled);
  section.enabled = next;
  renderPresets();
  try {
    await api(`/api/prompts/${encodeURIComponent(preset.id)}/sections/${encodeURIComponent(section.id)}`, "PATCH", { enabled: next });
  } catch (error) {
    section.enabled = !next;
    renderPresets();
    marinara.log.warn("MARINARA FRAME: could not switch a preset block", error);
    notice("블록을 켜고 끄지 못했어요.");
  }
}

function renderPresetDetail(preset) {
  if (!preset) {
    prDetail.replaceChildren();
    return;
  }
  const full = prState.full.get(preset.id);
  const locked = readOnlyPreset(preset);
  const order = parseJson(preset.sectionOrder, []);
  const sections = full?.sections ? [...full.sections].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : null;
  const on = sections?.filter((section) => truthy(section.enabled)).length ?? 0;
  const params = parseJson(preset.parameters, {});
  const slider = (spec) => {
    const value = Number(params[spec.key] ?? spec.min);
    const out = h("b", { class: "mf-pr-slider__value", text: spec.show(value) });
    const input = h("input", { type: "range", min: String(spec.min), max: String(spec.max), step: String(spec.step), "aria-label": spec.label, disabled: locked });
    input.value = String(Math.min(spec.max, Math.max(spec.min, value)));
    input.addEventListener("input", () => (out.textContent = spec.show(Number(input.value))));
    input.addEventListener("change", () => void saveParameter(preset, spec.key, Number(input.value)));
    return h("div", { class: "mf-pr-slider" }, h("div", { class: "mf-pr-slider__top" }, h("span", { text: spec.label }), out), input, h("div", { class: "mf-pr-slider__ends" }, h("small", { text: spec.low }), h("small", { text: spec.high })));
  };
  prDetail.replaceChildren(...[
    backLink("프리셋 목록", () => void showPreset(null)),
    h(
      "header",
      { class: "mf-bk-head" },
      h("span", { class: "mf-bk-head__icon", "aria-hidden": "true" }, svg(NIB, 22)),
      h("span", { class: "mf-bk-head__text" }, h("h2", { text: preset.name || "이름 없는 프리셋" }), h("small", { text: preset.description ? clip(preset.description, 90) : locked ? "Marinara 기본 제공 프리셋" : "" })),
      h("button", { type: "button", class: "mf-btn", text: "자세히 고치기", onClick: () => openStockDetail("preset", preset.id) }),
    ),
    locked ? h("p", { class: "mf-pr-lock", text: "기본 제공 프리셋은 여기서 바꿀 수 없어요. Marinara에서 복제하면 내 프리셋으로 고칠 수 있어요." }) : null,
    h("div", { class: "mf-bk-tools" }, h("b", { class: "mf-pr-sub", text: "AI가 읽는 순서" }), h("span", { class: "mf-bk-tools__sum", text: sections ? `켜진 블록 ${on} / ${sections.length}` : "불러오는 중…" })),
    h(
      "ol",
      { class: "mf-pr-blocks" },
      (sections ?? []).map((section) => {
        const marker = truthy(section.isMarker);
        return h(
          "li",
          { class: `mf-pr-block${truthy(section.enabled) ? "" : " mf-pr-block--off"}${marker ? " mf-pr-block--auto" : ""}` },
          h("span", { class: "mf-pr-block__text" }, h("b", { text: section.name || "이름 없는 블록" }), h("small", { text: marker ? "자동으로 채워져요" : plain(section.content, "비어 있어요").slice(0, 80) })),
          h("span", { class: `mf-un-badge${marker ? "" : " mf-un-badge--cmd"}`, text: marker ? "자동" : section.role === "assistant" ? "AI 말" : section.role === "user" ? "내 말" : "지시" }),
          noteSwitch(truthy(section.enabled), `${section.name || "블록"} 켜기`, () => void toggleBlock(preset, section), locked),
        );
      }),
    ),
    h("div", { class: "mf-bk-tools" }, h("b", { class: "mf-pr-sub", text: "답 만들기 값" }), h("span", { class: "mf-bk-tools__sum", text: "모르겠으면 그대로 두셔도 돼요." })),
    h("div", { class: "mf-pr-sliders" }, SLIDERS.map(slider)),
    h("p", { class: "mf-bk-foot" }, "temperature · top_p 같은 다른 값과 블록 순서는 ", h("button", { type: "button", class: "mf-bk-link", text: "Marinara 편집기", onClick: () => openStockDetail("preset", preset.id) }), "에서 고쳐요."),
  ].filter(Boolean));
}

// ── Easy connections page (inside the home, like the lorebooks): every AI connection
// as a card with its model and what it is used for, a page per connection, and a
// check that it answers. Keys and everything else are changed in Marinara's editor. ──

ENGINE.push("openConnectionDetail");

const PLUG = ["M9 3v5", "M15 3v5", "M7 8h10v3a5 5 0 0 1-10 0z", "M12 16v5"];

const PROVIDERS = {
  openai: "OpenAI",
  openai_chatgpt: "ChatGPT",
  anthropic: "Anthropic",
  claude_subscription: "Claude 구독",
  grok_subscription: "Grok 구독",
  google: "Google Gemini",
  google_vertex: "Vertex AI",
  mistral: "Mistral",
  cohere: "Cohere",
  openrouter: "OpenRouter",
  nanogpt: "NanoGPT",
  xai: "xAI",
  arli: "Arli AI",
  zai: "Z.AI",
  custom: "직접 연결",
  image_generation: "그림 만들기",
  video_generation: "영상 만들기",
  audio: "소리",
  decision: "자동 고르기",
};
const CONN_KINDS = [
  ["all", "전체", () => true],
  ["chat", "대화", (conn) => connKind(conn) === "chat"],
  ["media", "그림 · 영상 · 소리", (conn) => connKind(conn) === "media"],
];
const connKind = (conn) => (["image_generation", "video_generation", "audio"].includes(conn.provider) ? "media" : "chat");
const providerName = (conn) => PROVIDERS[conn.provider] || conn.provider || "알 수 없음";
/** Two letters for the card tile, drawn in the theme's colors. */
function monogram(conn) {
  const name = providerName(conn);
  const caps = name.match(/[A-Z]/g) ?? [];
  if (caps.length >= 2) return caps.slice(0, 2).join("");
  return name.replace(/[^A-Za-z가-힣]/g, "").slice(0, 2) || "AI";
}
const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
};
const flag = (value) => value === true || value === "true";

function connRoles(conn) {
  return [flag(conn.isDefault) && "기본 대화", flag(conn.fallbackForMain) && "대신 쓰기", flag(conn.useForRandom) && "랜덤에 씀", flag(conn.defaultForAgents) && "에이전트 기본", flag(conn.fallbackForAgents) && "에이전트 대신"].filter(Boolean);
}

const cnState = { filter: "all", pick: null, find: "", sort: "name", tests: new Map() };
const cnCount = h("span", { class: "mf-cl__count" });
const cnFilters = h("div", { class: "mf-cl__modes", role: "tablist", "aria-label": "연결 종류" });
const cnList = h("div", { class: "mf-bk__list" });
const cnDetail = h("section", { class: "mf-bk__detail", "aria-label": "연결 내용" });
const cnInner = h(
  "div",
  { class: "mf-home__inner mf-cl mf-bk mf-cn", "data-mf-name": "connections", "data-mf-mode": "list", hidden: true },
  h(
    "div",
    { class: "mf-p-head mf-cl__head" },
    h("div", { class: "mf-cl__title" }, h("h1", { class: "mf-p-head__title", text: "CONNECTIONS" }), cnCount),
    h("span", { class: "mf-un__spacer" }),
    h("button", { type: "button", class: "mf-btn mf-p-new", text: "+ 새 연결", onClick: () => void newConnection() }),
  ),
  h("p", { class: "mf-bk__lead" }, leadIcon(PLUG), "연결은 AI와 이어 주는 ", h("b", { text: "전화선" }), "이에요. 어떤 모델과 이야기할지, 어디로 보낼지 정해요."),
  h("div", { class: "mf-cl__bar mf-bk__bar" }, cnFilters),
  listTools("연결 이름, 모델 찾기", [["name", "이름순"], ["recent", "최근 고친 순"], ["used", "많이 쓰는 순"]], cnState, () => renderConnections()),
  h("div", { class: "mf-bk__body" }, cnList, cnDetail),
);
home.append(cnInner);
views.connections = cnInner;

let connections = [];
async function loadConnections() {
  try {
    const rows = await api("/api/connections");
    connections = Array.isArray(rows) ? rows : [];
  } catch (error) {
    marinara.log.warn("MARINARA FRAME: could not read connections", error);
  }
}

function openConnections() {
  showView("connections");
  cnState.pick = null;
  renderConnections();
  void Promise.all([loadConnections(), loadChats()]).then(renderConnections);
}

function showConnection(id) {
  cnState.pick = id;
  renderConnections();
  toTop();
}

async function newConnection() {
  const openModal = await engineSoon("openModal");
  if (openModal) openModal("create-connection");
  else {
    hideView();
    openStock("connections");
  }
}

function editConnection(id) {
  const open = engine("openConnectionDetail");
  hideView();
  if (open) {
    engine("closeRightPanel")?.();
    open(id);
    marinara.setTimeout(refresh, 150);
  } else openStock("connections");
}

async function testConnection(conn) {
  cnState.tests.set(conn.id, { busy: true });
  renderConnections();
  try {
    const result = await api(`/api/connections/${encodeURIComponent(conn.id)}/test`, "POST", {});
    cnState.tests.set(conn.id, { ok: !!result?.success, ms: result?.latencyMs, message: result?.message });
  } catch (error) {
    cnState.tests.set(conn.id, { ok: false, message: error?.message });
  }
  renderConnections();
}

const usedBy = (conn) => chatsUsing((chat) => chat.connectionId === conn.id);
const contextLabel = (n) => (Number(n) >= 1000 ? `${Math.round(Number(n) / 1000).toLocaleString("ko-KR")}k 토큰` : "");

function renderConnections() {
  if (viewOpen !== "connections") return;
  cnCount.textContent = `연결 ${connections.length}`;
  cnFilters.replaceChildren(
    ...CONN_KINDS.map(([id, label, test]) =>
      h("button", { type: "button", role: "tab", class: "mf-cl__mode", "aria-selected": String(cnState.filter === id), onClick: () => { cnState.filter = id; renderConnections(); } }, label, h("em", { text: String(connections.filter(test).length) })),
    ),
  );
  const sorter = cnState.sort === "recent" ? byRecent : cnState.sort === "used" ? (x, y) => usedBy(y) - usedBy(x) || byName(x, y) : byName;
  const shown = connections
    .filter(CONN_KINDS.find(([id]) => id === cnState.filter)[2])
    .filter((conn) => !cnState.find || [conn.name, conn.model, providerName(conn)].some((text) => String(text ?? "").toLowerCase().includes(cnState.find)))
    .sort(sorter);
  const conn = connections.find((item) => item.id === cnState.pick) ?? null;
  if (cnState.pick && !conn && connections.length) cnState.pick = null;
  setSub(cnInner, cnState.pick);
  cnList.replaceChildren(
    ...(shown.length
      ? shown.map((item) => {
          const roles = connRoles(item);
          const used = usedBy(item);
          return h(
            "button",
            { type: "button", class: `mf-bk-item mf-bk-item--card mf-cn-card${roles.length || used ? " mf-bk-item--all" : ""}`, onClick: () => showConnection(item.id) },
            h("span", { class: "mf-bk-item__icon mf-cn-tile", "aria-hidden": "true", text: monogram(item) }),
            h(
              "span",
              { class: "mf-bk-item__text" },
              h("b", { text: item.name || "이름 없는 연결" }),
              h("small", { class: "mf-bk-item__scope", text: roles[0] ?? (used ? `대화 ${used}곳에서 쓰는 중` : providerName(item)) }),
              h("small", { text: [roles.length ? providerName(item) : "", item.model].filter(Boolean).join(" · ") || "모델을 아직 안 골랐어요" }),
            ),
          );
        })
      : [h("p", { class: "mf-cl__empty", text: connections.length ? "찾은 연결이 없어요." : "아직 연결이 없어요. + 새 연결로 AI를 이어 보세요." })]),
  );
  renderConnectionDetail(conn);
}

function renderConnectionDetail(conn) {
  if (!conn) {
    cnDetail.replaceChildren();
    return;
  }
  const roles = connRoles(conn);
  const used = usedBy(conn);
  const test = cnState.tests.get(conn.id);
  const fact = (label, value) => (value ? h("div", { class: "mf-cn-fact" }, h("dt", { text: label }), h("dd", { text: value })) : null);
  cnDetail.replaceChildren(
    ...[
      backLink("연결 목록", () => showConnection(null)),
      h(
        "header",
        { class: "mf-bk-head" },
        h("span", { class: "mf-bk-head__icon mf-cn-tile", "aria-hidden": "true", text: monogram(conn) }),
        h("span", { class: "mf-bk-head__text" }, h("h2", { text: conn.name || "이름 없는 연결" }), h("small", { text: [providerName(conn), conn.model].filter(Boolean).join(" · ") })),
        h("button", { type: "button", class: "mf-btn", text: "Marinara에서 고치기", onClick: () => editConnection(conn.id) }),
      ),
      roles.length ? h("div", { class: "mf-cn-roles" }, roles.map((role) => h("span", { class: "mf-bk-key mf-bk-key--always", text: role }))) : null,
      h(
        "dl",
        { class: "mf-cn-facts" },
        fact("모델", conn.model || "아직 안 골랐어요"),
        fact("보내는 곳", hostOf(conn.baseUrl)),
        fact("기억하는 양", contextLabel(conn.maxContext)),
        fact("쓰는 대화", used ? `${used}곳` : "아직 없어요"),
        fact("고친 날", conn.updatedAt ? new Date(conn.updatedAt).toLocaleDateString("ko-KR") : ""),
      ),
      h(
        "div",
        { class: "mf-cn-test" },
        h("button", { type: "button", class: "mf-btn mf-btn--primary", disabled: !!test?.busy, text: test?.busy ? "확인하는 중…" : "연결 확인", onClick: () => void testConnection(conn) }),
        test && !test.busy
          ? h("span", {
              class: `mf-cn-test__result${test.ok ? " mf-cn-test__result--ok" : ""}`,
              text: test.ok ? `✓ 잘 이어져요${test.ms ? ` (${(test.ms / 1000).toFixed(1)}초)` : ""}` : `✕ 이어지지 않아요${test.message ? `: ${clip(test.message, 120)}` : ""}`,
            })
          : h("span", { class: "mf-cn-test__hint", text: "AI에게 짧게 말을 걸어 답이 오는지 봐요." }),
      ),
      h("p", { class: "mf-bk-foot" }, "API 키, 모델 바꾸기, 세부 값은 ", h("button", { type: "button", class: "mf-bk-link", text: "Marinara 편집기", onClick: () => editConnection(conn.id) }), "에서 고쳐요. 키는 이 테마가 읽지 않아요."),
    ].filter(Boolean),
  );
}

// ── Character library page (inside the home): tag chips, sort, the characters
// you meet most this week, ones you have not started yet, and every character
// as a book cover. A cover opens the character window. ──

const lyState = { tag: "", sort: "recent", query: "" };
const lyCount = h("span", { class: "mf-cl__count" });
const lyTags = h("div", { class: "mf-ly__tags", role: "tablist", "aria-label": "태그" });
const lySort = h("select", { class: "mf-ly__sort", "aria-label": "정렬" });
for (const [value, label] of [["recent", "최근 대화순"], ["most", "대화 많은순"], ["name", "이름순"], ["new", "새로 만든순"]]) lySort.append(h("option", { value, text: label }));
lySort.addEventListener("change", () => {
  lyState.sort = lySort.value;
  renderLibrary();
});
const lySearch = h("input", { type: "search", class: "mf-cl__search-input", placeholder: "이름, 태그 찾기", "aria-label": "캐릭터 찾기" });
lySearch.addEventListener("input", () => {
  lyState.query = lySearch.value.trim().toLowerCase();
  renderLibrary();
});
const lyBody = h("div", { class: "mf-ly__body" });
const lyInner = h(
  "div",
  { class: "mf-home__inner mf-cl mf-ly", hidden: true },
  h(
    "div",
    { class: "mf-p-head mf-cl__head" },
    h("div", { class: "mf-cl__title" }, h("h1", { class: "mf-p-head__title", text: "CHARACTERS" }), lyCount),
    h("label", { class: "mf-p-search" }, svg(SEARCH, 15), lySearch),
    h("button", { type: "button", class: "mf-btn mf-btn--primary mf-p-new", text: "+ 새 캐릭터", onClick: () => void newCharacter() }),
  ),
  h("div", { class: "mf-ly__bar" }, lyTags, lySort),
  lyBody,
);
home.append(lyInner);
views.library = lyInner;

function openLibrary() {
  showView("library");
  renderLibrary();
  void Promise.all([loadCharacters(true), loadChats()]).then(renderLibrary);
}

const tagsOf = (char) => (Array.isArray(char.card?.tags) ? char.card.tags.filter(Boolean).map(String) : []);
const lastChatAt = (char) => chatsWith(char.id).reduce((latest, chat) => Math.max(latest, chatTime(chat)), 0);

function bookCover(char, extra) {
  const name = char.card?.name || "이름 없음";
  const own = chatsWith(char.id).length;
  const tokens = Math.round([char.card?.description, char.card?.personality, char.card?.scenario, char.card?.first_mes].join("").length / 2.2);
  return h(
    "button",
    { type: "button", class: "mf-ly-cover", onClick: () => void openViewer(char.id), title: name },
    h(
      "span",
      { class: "mf-ly-cover__art" },
      pictureTile(name, char.avatarPath, "mf-ly-cover__tile"),
      char.card?.extensions?.fav ? h("span", { class: "mf-ly-cover__fav", "aria-label": "즐겨찾기", text: "★" }) : null,
      h("span", { class: "mf-ly-cover__stats" }, tokens ? h("span", { text: tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(tokens) }) : null, own ? h("span", { text: `💬 ${extra ?? own}` }) : null),
    ),
    h("b", { class: "mf-ly-cover__name", text: name }),
    h("small", { class: "mf-ly-cover__lede", text: clip(char.card?.creator_notes || char.card?.description, 40) || " " }),
  );
}

function renderLibrary() {
  if (viewOpen !== "library") return;
  lyCount.textContent = `${characters.length}명`;
  const counts = new Map();
  for (const char of characters) for (const tag of tagsOf(char)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  const topTags = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10);
  lyTags.replaceChildren(
    h("button", { type: "button", role: "tab", class: "mf-ly__tag", "aria-selected": String(!lyState.tag), onClick: () => { lyState.tag = ""; renderLibrary(); } }, "전체"),
    ...topTags.map(([tag, count]) =>
      h("button", { type: "button", role: "tab", class: "mf-ly__tag", "aria-selected": String(lyState.tag === tag), onClick: () => { lyState.tag = lyState.tag === tag ? "" : tag; renderLibrary(); } }, tag, h("em", { text: String(count) })),
    ),
  );
  let list = characters.filter((char) => {
    if (lyState.tag && !tagsOf(char).includes(lyState.tag)) return false;
    if (!lyState.query) return true;
    return [char.card?.name, ...tagsOf(char)].some((text) => String(text ?? "").toLowerCase().includes(lyState.query));
  });
  const name = (char) => char.card?.name || "";
  const sorts = {
    recent: (a, b) => lastChatAt(b) - lastChatAt(a) || name(a).localeCompare(name(b), "ko"),
    most: (a, b) => chatsWith(b.id).length - chatsWith(a.id).length || name(a).localeCompare(name(b), "ko"),
    name: (a, b) => name(a).localeCompare(name(b), "ko"),
    new: (a, b) => (Date.parse(b.createdAt ?? "") || 0) - (Date.parse(a.createdAt ?? "") || 0),
  };
  list = [...list].sort(sorts[lyState.sort]);

  const week = Date.now() - 7 * 864e5;
  const weekly = characters
    .map((char) => ({ char, count: chatsWith(char.id).filter((chat) => chatTime(chat) >= week).length }))
    .filter((item) => item.count)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
  const fresh = characters.filter((char) => !chatsWith(char.id).length);
  const filtering = lyState.tag || lyState.query;

  lyBody.replaceChildren(
    ...[
      !filtering && weekly.length ? sectionHead("요즘 자주 만나는", null) : null,
      !filtering && weekly.length ? h("div", { class: "mf-ly-row" }, weekly.map((item) => bookCover(item.char, item.count))) : null,
      !filtering && fresh.length ? sectionHead(h("span", null, "아직 첫 장을 안 넘긴 ", h("small", { class: "mf-ly__hint", text: `대화 0 · ${fresh.length}명` })), null) : null,
      !filtering && fresh.length ? h("div", { class: "mf-ly-row" }, fresh.slice(0, 12).map((char) => bookCover(char))) : null,
      sectionHead(filtering ? `찾은 캐릭터 ${list.length}` : "모든 캐릭터", null),
      list.length
        ? h(
            "div",
            { class: "mf-ly-grid" },
            list.map((char) => bookCover(char)),
            filtering
              ? null
              : h("button", { type: "button", class: "mf-ly-cover mf-ly-cover--new", onClick: () => void newCharacter() }, h("span", { class: "mf-ly-cover__art" }, h("span", { class: "mf-ly-cover__plus", text: "+" })), h("b", { class: "mf-ly-cover__name", text: "새로 쓰기" }), h("small", { class: "mf-ly-cover__lede", text: "빈 책" })),
          )
        : h("p", { class: "mf-cl__empty", text: characters.length ? "찾은 캐릭터가 없어요." : "아직 캐릭터가 없어요. + 새 캐릭터로 첫 책을 만들어 보세요." }),
    ].filter(Boolean),
  );
}

/** Opens Marinara's own "new character" window. */
async function newCharacter() {
  const openModal = await engineSoon("openModal");
  if (openModal) openModal("create-character");
  else {
    hideView();
    openStock("characters");
  }
}

// ── 그림 프리셋: NovelAI 베이스 프롬프트·네거티브를 이름 붙여 저장하고 대화마다 골라 쓴다.
// 저장은 마리나라의 「이미지 스타일 프로필」(설정 › 이미지와 비디오)에 하고, 고르면 그 대화의 imageStyleProfileId만 바꾼다.
// 그래서 그림을 그리는 서버가 대화별 프리셋을 직접 읽고, 연결은 하나만 있으면 된다. ──

const ART_PREFIX = "mf-art-";
const ART_ICON = ["M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2s-.7-1.5-.7-2.5.9-1.5 2-1.5H18a3 3 0 0 0 3-3c0-5-4-9-9-9z", "M7.5 11.5h.01", "M10.5 7.5h.01", "M15 7.5h.01"];

ENGINE.push("setSidebarWidth");

/** 마리나라 화면 상태 저장소의 subscribe. 그 저장소의 action을 읽는 화면에서 바로 다음 훅에 들어 있다. */
let uiSubscribe = null;
function findUISubscribe(action) {
  const host = doc.getElementById("root");
  const key = host ? Object.keys(host).find((name) => name.startsWith("__reactContainer$")) : "";
  const first = key ? host[key] : null;
  const stack = first ? [first.stateNode?.current || first] : [];
  let budget = 0;
  while (stack.length && budget++ < 60000) {
    const node = stack.pop();
    for (let hook = node.memoizedState, index = 0; hook && typeof hook === "object" && index < 200; hook = hook.next, index += 1) {
      const subscribe = hook.queue?.value === action && typeof hook.queue.getSnapshot === "function" ? hook.next?.memoizedState?.deps?.[0] : null;
      if (typeof subscribe === "function") return subscribe;
    }
    if (node.sibling) stack.push(node.sibling);
    if (node.child) stack.push(node.child);
  }
  return null;
}

/** 지금 화면 상태 전체. 목록 너비를 지금 값 그대로 다시 넣으면 화면은 그대로이고, 구독자가 상태를 받는다. */
function grabUIState() {
  const setWidth = engine("setSidebarWidth");
  const width = Number(readUI().sidebarWidth);
  if (!setWidth || !(width > 0)) return null;
  uiSubscribe ??= findUISubscribe(setWidth);
  if (!uiSubscribe) return null;
  let state = null;
  const off = uiSubscribe((next) => (state = next));
  try {
    setWidth(width);
  } finally {
    off?.();
  }
  return state;
}

const artProfiles = () => (Array.isArray(readUI().imageStyleProfiles?.profiles) ? readUI().imageStyleProfiles.profiles : []);
const artPresets = () => artProfiles().filter((item) => String(item.id).startsWith(ART_PREFIX));
const artDefault = () => artPresets().find((item) => item.id === readUI().imageStyleProfiles?.defaultProfileId) ?? null;

/** change(지금 설정) → 새 설정. 마리나라의 저장 함수로 바꿔야 서버와 다른 기기까지 함께 바뀐다. */
function saveArt(change) {
  const state = grabUIState();
  if (typeof state?.setImageStyleProfiles !== "function" || !Array.isArray(state.imageStyleProfiles?.profiles)) throw new Error("image style settings not reachable");
  const next = change(state.imageStyleProfiles);
  state.setImageStyleProfiles(next);
  justSet.imageStyleProfiles = { value: next, until: Date.now() + 4000 };
  rerenderArt();
}

function putArtPreset(preset, draft) {
  const id = preset?.id ?? `${ART_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const base = {
    baseStyle: "custom",
    promptMode: "off", // 적은 그대로 보낸다 (태그 정리·중복 제거 없음)
    styleText: "",
    subjectTags: {},
    rules: { dedupeStrength: "normal", preferTagsOverNarrative: false, preserveUserPhrases: true },
    builtIn: false,
  };
  saveArt((now) => {
    const old = now.profiles.find((item) => item.id === id);
    const item = { ...base, ...old, id, name: draft.name, positiveTags: draft.positive, negativeTags: draft.negative };
    return { ...now, profiles: old ? now.profiles.map((entry) => (entry.id === id ? item : entry)) : [...now.profiles, item] };
  });
  return id;
}

function deleteArtPreset(id) {
  saveArt((now) => ({ defaultProfileId: now.defaultProfileId === id ? "auto" : now.defaultProfileId, profiles: now.profiles.filter((item) => item.id !== id) }));
}

const artIdOf = (chat) => String(chat?.metadata?.gameSetupConfig?.imageStyleProfileId || chat?.metadata?.imageStyleProfileId || "");
const artUsed = (id) => chatsUsing((chat) => artIdOf(chat) === id);

/** 이 대화에 보이는 이름: 고른 프리셋, 마리나라 스타일, 또는 기본. */
function artNameOf(chat) {
  const picked = artProfiles().find((item) => item.id === artIdOf(chat));
  return picked?.name || (artDefault() ? `기본 · ${artDefault().name}` : "기본");
}

async function pickArt(chatId, id) {
  const chat = chats.find((item) => item.id === chatId);
  const setup = chat?.metadata?.gameSetupConfig;
  // 게임은 시작할 때 고른 스타일이 먼저라서 그 값이 있으면 그것도 함께 바꾼다.
  const patch = { imageStyleProfileId: id || null, ...(setup?.imageStyleProfileId ? { gameSetupConfig: { ...setup, imageStyleProfileId: id || null } } : {}) };
  try {
    await api(`/api/chats/${encodeURIComponent(chatId)}/metadata`, "PATCH", patch);
    if (chat) chat.metadata = { ...chat.metadata, ...patch };
    rerenderArt();
    notice(id ? `이 대화의 그림 프리셋: ${artPresets().find((item) => item.id === id)?.name ?? ""}` : "이 대화는 기본 그림 설정을 써요.");
  } catch (error) {
    marinara.log.warn("MARINARA FRAME: could not change the picture preset", error);
    notice("그림 프리셋을 바꾸지 못했어요.");
  }
}

// 대화 머리띠의 「그림」 버튼
const artChipName = h("b");
const artChip = h("button", { type: "button", class: "mf-art-chip", title: "이 대화의 그림 프리셋 바꾸기", "aria-expanded": "false" }, svg(ART_ICON, 14), artChipName);
chatHead.append(artChip);
artChip.addEventListener("click", () => {
  const chatId = readOpenChatId();
  if (!chatId) return;
  const now = artIdOf(chats.find((chat) => chat.id === chatId));
  openSlip(
    artChip,
    "ART · 그림 프리셋",
    [
      { label: "기본", hint: now ? artDefault()?.name ?? "" : "사용 중", run: () => void pickArt(chatId, "") },
      ...artPresets().map((item) => ({ label: item.name, hint: item.id === now ? "사용 중" : "", run: () => void pickArt(chatId, item.id) })),
      "-",
      { label: "+ 새 프리셋", run: () => openArtEditor(null, { chatId }) },
      { label: "프리셋 관리", run: () => openArt() },
    ],
    "down",
  );
});
function syncArtChip() {
  const name = artNameOf(chats.find((chat) => chat.id === readOpenChatId()));
  if (artChipName.textContent !== name) artChipName.textContent = name;
}
artReady = true;
syncArtChip();

// 채팅 설정 › 그림 프리셋 (휴대폰에서는 머리띠가 없어서 여기서 고른다)
function chatArtBlock(chatId) {
  const now = artIdOf(chats.find((chat) => chat.id === chatId));
  const row = (id, name, text, preset) =>
    h(
      "div",
      { class: `mf-cs-note mf-art-row${now === id ? " mf-cs-note--on" : ""}` },
      h(
        "button",
        { type: "button", class: "mf-art-row__pick", "aria-pressed": String(now === id), onClick: () => void pickArt(chatId, id) },
        h("i", { class: "mf-art-row__dot", "aria-hidden": "true" }),
        h("span", { class: "mf-cs-note__body" }, h("b", { text: name }), h("small", { text })),
      ),
      preset ? h("button", { type: "button", class: "mf-note-ed__icon", title: "고치기", "aria-label": `${name} 고치기`, onClick: () => openArtEditor(preset) }, svg(PEN, 15)) : null,
    );
  return h(
    "div",
    { class: "mf-cs-notes" },
    h("div", { class: "mf-cs-notes__head" }, h("b", { text: "이 대화의 그림 프리셋" }), h("span", { class: "mf-note-ed__gap" }), h("button", { type: "button", class: "mf-cs-notes__new", text: "+ 새 프리셋", onClick: () => openArtEditor(null, { chatId }) })),
    row("", "기본", artDefault() ? `${artDefault().name} 프리셋을 써요` : "프리셋 없이 연결에 적힌 대로 그려요"),
    artPresets().map((item) => row(item.id, item.name, lineOf(item.positiveTags, "베이스 프롬프트가 비어 있어요."), item)),
    h("button", { type: "button", class: "mf-cs-notes__all", text: "그림 프리셋 전체 관리 ›", onClick: () => openArt() }),
  );
}

// 「그림 프리셋」 쪽
const arCount = h("span", { class: "mf-cl__count" });
const arList = h("div", { class: "mf-un__list" });
const arMove = h("div", { class: "mf-art-move" });
const arInner = h(
  "div",
  { class: "mf-home__inner mf-cl mf-un", hidden: true },
  h(
    "div",
    { class: "mf-p-head mf-cl__head" },
    h("div", { class: "mf-cl__title" }, h("h1", { class: "mf-p-head__title", text: "ART PRESETS" }), arCount),
    h("span", { class: "mf-un__spacer" }),
    h("button", { type: "button", class: "mf-btn mf-btn--primary mf-p-new", text: "+ 새 프리셋", onClick: () => openArtEditor(null) }),
  ),
  h("p", { class: "mf-un__lead", text: "그림에 붙는 베이스 프롬프트와 네거티브를 저장해 두고, 대화 화면 위의 「그림」 버튼이나 채팅 설정 › 그림 프리셋에서 바꿔 끼워요. 연결은 하나만 있으면 돼요. ★은 프리셋을 고르지 않은 대화에 쓰는 기본이에요." }),
  arList,
  arMove,
);
home.append(arInner);
views.art = arInner;

function openArt() {
  showView("art");
  renderArtPage();
  void Promise.all([loadConnections(), loadChats()]).then(renderArtPage);
}

function rerenderArt() {
  renderArtPage();
  renderNotesSection();
  syncArtChip();
}

function artParams(conn) {
  try {
    const params = typeof conn?.defaultParameters === "string" ? JSON.parse(conn.defaultParameters) : conn?.defaultParameters;
    return params && typeof params === "object" ? params : {};
  } catch {
    return {};
  }
}
/** 베이스 프롬프트가 적혀 있는 NovelAI 연결들. */
const artConnections = () =>
  connections
    .map((conn) => {
      const nai = conn.provider === "image_generation" ? artParams(conn).imageGeneration?.novelai : null;
      return { conn, positive: String(nai?.promptPrefix ?? "").trim(), negative: String(nai?.negativePromptPrefix ?? "").trim() };
    })
    .filter((item) => item.positive || item.negative);

function setArtDefault(preset) {
  const on = artDefault()?.id === preset.id;
  try {
    saveArt((now) => ({ ...now, defaultProfileId: on ? "auto" : preset.id }));
    notice(on ? "기본 프리셋을 해제했어요." : `${preset.name} 프리셋을 기본으로 써요.`);
  } catch (error) {
    artFailed(error);
  }
}

function artFailed(error) {
  marinara.log.warn("MARINARA FRAME: could not save a picture preset", error);
  notice("저장하지 못했어요. 마리나라를 새로고침한 뒤 다시 해 보세요.");
}

async function clearArtBase(item) {
  if (!confirm(`'${item.conn.name}' 연결에 적힌 베이스 프롬프트와 네거티브를 비울까요?\n같은 내용이 프리셋에 저장되어 있어요. 이 연결을 쓰는 대화는 프리셋을 골라야 그 그림체로 그려져요.`)) return;
  try {
    const path = `/api/connections/${encodeURIComponent(item.conn.id)}`;
    const params = artParams(await api(path)); // 그 사이 바뀐 값을 덮지 않게 새로 읽는다
    const image = params.imageGeneration;
    if (!image?.novelai) throw new Error("no NovelAI defaults");
    await api(`${path}/default-parameters`, "PUT", { ...params, imageGeneration: { ...image, novelai: { ...image.novelai, promptPrefix: "", negativePromptPrefix: "" } } });
    await loadConnections();
    renderArtPage();
    notice("연결의 베이스 프롬프트를 비웠어요.");
  } catch (error) {
    marinara.log.warn("MARINARA FRAME: could not clear a base prompt", error);
    notice("연결을 바꾸지 못했어요.");
  }
}

function renderArtPage() {
  if (viewOpen !== "art") return;
  const all = artPresets();
  arCount.textContent = `프리셋 ${all.length}개`;
  arList.replaceChildren(
    ...(all.length
      ? all.map((item) => {
          const main = artDefault()?.id === item.id;
          const used = artUsed(item.id);
          return h(
            "article",
            { class: `mf-un-card${main ? " mf-un-card--on" : ""}` },
            h(
              "button",
              { type: "button", class: "mf-un-card__main", onClick: () => openArtEditor(item) },
              h("span", { class: "mf-un-card__scope", text: [main ? "기본" : "", used ? `대화 ${used}곳에서 쓰는 중` : main ? "" : "아직 쓰는 대화 없음"].filter(Boolean).join(" · ") }),
              h("span", { class: "mf-un-card__head" }, h("b", { text: item.name })),
              h("span", { class: "mf-un-card__text", text: lineOf(item.positiveTags, "베이스 프롬프트가 비어 있어요.") }),
              h("small", { class: "mf-un-card__meta mf-art-neg", text: `네거티브: ${lineOf(item.negativeTags, "없음")}` }),
            ),
            h(
              "span",
              { class: "mf-un-card__tools" },
              h("button", { type: "button", class: "mf-note-ed__icon", title: main ? "기본에서 빼기" : "기본으로 쓰기", "aria-pressed": String(main), "aria-label": `${item.name} 기본으로 쓰기`, onClick: () => setArtDefault(item) }, main ? "★" : "☆"),
              h("button", { type: "button", class: "mf-note-ed__icon", title: "고치기", "aria-label": `${item.name} 고치기`, onClick: () => openArtEditor(item) }, svg(PEN, 15)),
            ),
          );
        })
      : [h("p", { class: "mf-cl__empty", text: "아직 프리셋이 없어요. + 새 프리셋으로 만들거나, 아래에서 연결에 적어 둔 프롬프트를 옮겨 오세요." })]),
  );
  const from = artConnections();
  arMove.hidden = !from.length;
  arMove.replaceChildren(
    h("h2", { text: "연결에서 옮겨 오기" }),
    h("p", { text: "연결에 적힌 베이스 프롬프트는 프리셋과 함께 붙어요. 프리셋으로 저장한 뒤, 계속 쓸 연결 하나는 비워 주세요." }),
    ...from.map((item) => {
      const saved = all.some((preset) => preset.positiveTags.trim() === item.positive && preset.negativeTags.trim() === item.negative);
      return h(
        "div",
        { class: "mf-art-move__row" },
        h("span", null, h("b", { text: item.conn.name || "이름 없는 연결" }), h("small", { text: lineOf(item.positive, `네거티브: ${item.negative}`) })),
        saved
          ? h("button", { type: "button", class: "mf-btn", text: "연결에서 지우기", onClick: () => void clearArtBase(item) })
          : h("button", { type: "button", class: "mf-btn mf-btn--primary", text: "프리셋으로 저장", onClick: () => {
              try {
                putArtPreset(null, { name: String(item.conn.name || "이름 없는 프리셋").slice(0, 80), positive: item.positive, negative: item.negative });
                notice("프리셋으로 저장했어요.");
              } catch (error) {
                artFailed(error);
              }
            } }),
      );
    }),
  );
}

function openArtEditor(preset, options = {}) {
  editorOpen?.close();
  const name = h("input", { type: "text", class: "mf-note-ed__title", maxlength: "80", placeholder: "예: 수채화풍", "aria-label": "프리셋 이름" });
  const positive = h("textarea", { class: "mf-note-ed__area mf-art-ed__area", rows: "6", placeholder: "예: artist:…, year 2024, very aesthetic", "aria-label": "베이스 프롬프트" });
  const negative = h("textarea", { class: "mf-note-ed__area mf-art-ed__area", rows: "4", placeholder: "예: lowres, bad hands, text", "aria-label": "네거티브 프롬프트" });
  name.value = preset?.name ?? "";
  positive.value = preset?.positiveTags ?? "";
  negative.value = preset?.negativeTags ?? "";
  const close = () => {
    backdrop.remove();
    doc.removeEventListener("keydown", onKey, true);
    editorOpen = null;
  };
  const onKey = (event) => {
    if (event.key !== "Escape") return;
    event.stopImmediatePropagation();
    close();
  };
  const save = () => {
    try {
      const id = putArtPreset(preset, { name: name.value.trim() || "이름 없는 프리셋", positive: positive.value.trim(), negative: negative.value.trim() });
      close();
      if (!preset && options.chatId) void pickArt(options.chatId, id);
      else notice("그림 프리셋을 저장했어요.");
    } catch (error) {
      artFailed(error);
    }
  };
  const remove = () => {
    const used = artUsed(preset.id);
    if (!confirm(`'${preset.name}' 프리셋을 지울까요? 지우면 되돌릴 수 없어요.${used ? `\n쓰고 있던 대화 ${used}곳은 기본으로 돌아가요.` : ""}`)) return;
    try {
      deleteArtPreset(preset.id);
      close();
      notice("프리셋을 지웠어요.");
    } catch (error) {
      artFailed(error);
    }
  };
  const title = preset ? "그림 프리셋 고치기" : "새 그림 프리셋";
  const box = h(
    "div",
    { class: "mf-note-ed", role: "dialog", "aria-modal": "true", "aria-label": title },
    h("header", { class: "mf-note-ed__head" }, h("b", { text: title }), h("button", { type: "button", class: "mf-note-ed__x", "aria-label": "닫기", text: "✕", onClick: close })),
    h("label", { class: "mf-note-ed__field" }, h("span", { text: "이름" }), name),
    h("label", { class: "mf-note-ed__field" }, h("span", null, "베이스 프롬프트 ", h("em", { text: "장면 프롬프트 앞에 적은 그대로 붙어요" })), positive),
    h("label", { class: "mf-note-ed__field" }, h("span", { text: "네거티브 프롬프트" }), negative),
    h(
      "footer",
      { class: "mf-note-ed__foot" },
      preset ? h("button", { type: "button", class: "mf-note-ed__delete", text: "지우기", onClick: remove }) : null,
      h("span", { class: "mf-note-ed__gap" }),
      h("button", { type: "button", class: "mf-btn", text: "취소", onClick: close }),
      h("button", { type: "button", class: "mf-btn mf-btn--primary", text: "저장", onClick: save }),
    ),
  );
  const backdrop = h("div", { class: "mf-note-ed__backdrop", onMousedown: (event) => event.target === backdrop && close() }, box);
  ui.append(backdrop);
  doc.addEventListener("keydown", onKey, true);
  editorOpen = { close };
  name.focus();
}

// ── Chat settings window: first a grouped list of sections (like a settings
// page), then one section at a time with a way back. Marinara's own sections
// are opened and closed with their own toggles; nothing inside them changes.
// A 유저 노트 page lists the shared notes to switch on for this chat. ──

const CS_GROUPS = [
  ["기본", ["__profile", "chat-name", "connection", "prompt-preset", "prompt", "persona", "characters"]],
  ["세계와 연출", ["lorebooks", "__notes", "author-notes", "notes", "chat-variables", "background", "gallery", "card-theming"]],
  ["기억", ["chat-summary", "automatic-summarization", "memory-recall", "active-context"]],
  ["도우미", ["agents", "__art", "agent-activity", "autonomous-messaging", "function-calling", "translation", "impersonate"]],
  ["이야기 관리", ["message-search", "chat-branches", "connected-chats", "group-chat", "party", "widgets", "scoped-regex", "multiplayer"]],
  ["고급", ["advanced-parameters"]],
];
const CS_INFO = {
  __profile: ["설정 프로필", "자주 쓰는 설정 묶음 저장·불러오기", "▤"],
  "chat-name": ["채팅 이름", "목록에 보이는 이 이야기의 이름", "✎"],
  connection: ["연결", "이 이야기에 쓰는 AI 모델", "⌁"],
  "prompt-preset": ["프롬프트 프리셋", "말투와 지시를 묶은 프리셋", "☰"],
  prompt: ["프롬프트 프리셋", "말투와 지시를 묶은 프리셋", "☰"],
  persona: ["페르소나", "이 이야기에서의 나", "◐"],
  characters: ["캐릭터", "함께하는 캐릭터와 순서", "◑"],
  lorebooks: ["로어북", "이 이야기에 켜는 세계 설정", "❏"],
  __notes: ["유저 노트", "AI에게 늘 붙는 메모, 이야기마다 켜고 끄기", "✎"],
  __art: ["그림 프리셋", "삽화에 붙는 베이스 프롬프트·네거티브", "✿"],
  "author-notes": ["이 이야기만의 노트", "이 채팅에만 쓰는 작가 노트", "✐"],
  notes: ["메모", "이 대화에 남겨 두는 메모", "✐"],
  "chat-variables": ["채팅 변수", "매크로에 쓰는 이 이야기의 값", "#"],
  background: ["배경", "채팅 배경 그림", "▣"],
  gallery: ["갤러리", "이 이야기의 그림 모음", "▦"],
  "card-theming": ["카드 꾸미기", "캐릭터 카드 색과 모양", "◇"],
  "chat-summary": ["채팅 요약", "지난 이야기를 줄여 AI에게 전달", "◷"],
  "automatic-summarization": ["자동 요약", "대화가 길어지면 알아서 요약", "◷"],
  "memory-recall": ["기억 회상", "관련된 지난 대화를 찾아 넣기", "◶"],
  "active-context": ["활성 문맥", "지금 AI에게 가는 내용 보기", "◎"],
  agents: ["에이전트", "이 이야기에서 쓰는 도우미", "✦"],
  "agent-activity": ["에이전트 활동", "도우미가 한 일 기록", "∿"],
  "autonomous-messaging": ["먼저 말 걸기", "캐릭터가 먼저 메시지를 보내요", "✉"],
  "function-calling": ["도구 호출", "AI가 쓸 수 있는 도구", "⚒"],
  translation: ["번역", "메시지 번역 설정", "あ"],
  impersonate: ["대신 쓰기", "내 차례 글을 AI가 대신 써요", NIB],
  "message-search": ["메시지 찾기", "이 이야기 안에서 낱말 찾기", "⌕"],
  "chat-branches": ["분기", "갈래로 나눈 이야기 보기·옮기기", "⑂"],
  "connected-chats": ["연결된 채팅", "이 이야기와 이어진 다른 채팅", "⇄"],
  "group-chat": ["그룹 채팅", "여러 캐릭터가 말하는 순서", "◔"],
  party: ["파티", "게임에 함께하는 캐릭터", "♟"],
  widgets: ["위젯", "게임 화면 위젯", "▧"],
  "scoped-regex": ["이 채팅 정규식", "이 이야기에만 쓰는 정규식", ".*"],
  multiplayer: ["함께 하기", "다른 사람과 같은 방에서", "⚇"],
  "advanced-parameters": ["고급 매개변수", "창의성·답 길이 같은 값", "⚙"],
};

const csBase = (id) => String(id || "").replace(/^(roleplay|conversation|game|visual_novel)-/, "");
const csToggle = (section) => section.querySelector(".mari-drawer__header button[aria-expanded]") || section.querySelector("button[aria-expanded]");
const csOpenState = (section) => csToggle(section)?.getAttribute("aria-expanded") === "true";

function csWindow() {
  const win = doc.querySelector('[data-window="chat-settings"]');
  if (!(win instanceof HTMLElement) || win.hidden || !win.getClientRects().length) return null;
  const style = getComputedStyle(win);
  if (style.display === "none" || style.visibility === "hidden") return null;
  if (Number(style.opacity) < 0.05 && !win.getAnimations?.().some((animation) => animation.playState === "running")) return null;
  if (doc.querySelector("[data-chat-settings-button]")?.getAttribute("data-open") === "false") return null;
  return win;
}

/** The scrolling list Marinara puts its sections in. */
const csList = (win) => {
  const body = win.querySelector(".mari-window__body");
  return body?.querySelector(":scope > .marinara-chat-popover__scroll") ?? body?.lastElementChild ?? null;
};

/** Marinara's settings-profile block: the first child of the list that is not a section. */
const csProfile = (list) =>
  [...(list?.children ?? [])].find((child) => !child.matches("[data-chat-settings-section], .mf-cs") && !child.querySelector("[data-chat-settings-section]") && child.childElementCount > 0) ?? null;

const cs = { win: null, page: "", query: "" };
const csSearch = h("input", { type: "search", class: "mf-cs__search", placeholder: "설정 찾기", "aria-label": "설정 찾기" });
const csIndex = h("nav", { class: "mf-cs__index", "aria-label": "채팅 설정 목록" });
const csBackLabel = h("span");
const csBack = h("button", { type: "button", class: "mf-cs__back", onClick: () => closeCsPage() }, h("span", { "aria-hidden": "true", text: "‹" }), csBackLabel);
const csNotes = h("div", { class: "mf-cs__notes" });
const csTitle = h("p", { class: "mf-cs__chat" });
const csNav = h("div", { class: "mf-ui mf-cs" }, csTitle, h("label", { class: "mf-cs__find" }, svg(SEARCH, 14), csSearch), csIndex, csBack, csNotes);
cleanups.push(() => releaseCs());

csSearch.addEventListener("input", () => {
  cs.query = csSearch.value.trim().toLowerCase();
  renderCsIndex(cs.win);
});

function csSections(win) {
  return [...win.querySelectorAll("[data-chat-settings-section]")].filter((section) => !section.closest(".mf-cs"));
}

function csInfo(id, fallback) {
  return CS_INFO[csBase(id)] ?? [fallback || csBase(id), "", "•"];
}

let csSignature = "";
function renderCsIndex(win, force) {
  if (!win) return;
  const sections = csSections(win).map((section) => ({ id: section.getAttribute("data-chat-settings-section"), title: section.querySelector(".mari-drawer__title")?.textContent.trim() ?? "" }));
  const hasProfile = !!csProfile(csList(win));
  const signature = `${hasProfile}|${sections.map((item) => item.id).join(",")}|${cs.query}`;
  if (!force && signature === csSignature) return;
  csSignature = signature;
  const byBase = new Map(sections.map((item) => [csBase(item.id), item]));
  const used = new Set();
  const row = (id, title) => {
    const [label, hint, mark] = csInfo(id, title);
    if (cs.query && ![label, hint, title].some((text) => String(text).toLowerCase().includes(cs.query))) return null;
    return h(
      "button",
      { type: "button", class: "mf-cs__row", onClick: () => openCsPage(id) },
      Array.isArray(mark) ? h("span", { class: "mf-cs__mark", "aria-hidden": "true" }, svg(mark, 15)) : h("span", { class: "mf-cs__mark", "aria-hidden": "true", text: mark }),
      h("span", { class: "mf-cs__copy" }, h("b", { text: label }), hint ? h("small", { text: hint }) : null),
      h("span", { class: "mf-cs__chev", "aria-hidden": "true", text: "›" }),
    );
  };
  const groups = CS_GROUPS.map(([label, bases]) => {
    const rows = bases
      .map((base) => {
        if (base === "__profile") return hasProfile ? row("__profile") : null;
        if (base === "__notes") return row("__notes");
        if (base === "__art") return row("__art");
        const item = byBase.get(base);
        if (!item || used.has(item.id)) return null;
        used.add(item.id);
        return row(item.id, item.title);
      })
      .filter(Boolean);
    return rows.length ? h("section", { class: "mf-cs__group" }, h("h3", { text: label }), h("div", { class: "mf-cs__list" }, rows)) : null;
  });
  const rest = sections.filter((item) => !used.has(item.id)).map((item) => row(item.id, item.title)).filter(Boolean);
  if (rest.length) groups.push(h("section", { class: "mf-cs__group" }, h("h3", { text: "기타" }), h("div", { class: "mf-cs__list" }, rest)));
  csIndex.replaceChildren(...groups.filter(Boolean));
  if (!csIndex.childElementCount) csIndex.append(h("p", { class: "mf-cs__empty", text: "찾은 설정이 없어요." }));
}

function setCsPage(win, page) {
  cs.page = page;
  if (page) win.dataset.mfCsPage = page;
  else delete win.dataset.mfCsPage;
  const list = csList(win);
  for (const section of csSections(win)) section.toggleAttribute("data-mf-cs-on", section.getAttribute("data-chat-settings-section") === page);
  const profile = csProfile(list);
  if (profile) profile.toggleAttribute("data-mf-cs-on", page === "__profile");
  csBackLabel.textContent = page ? `채팅 설정 · ${csInfo(page, win.querySelector(`[data-chat-settings-section="${CSS.escape(page)}"] .mari-drawer__title`)?.textContent.trim())[0]}` : "";
  renderNotesSection();
  list?.scrollTo?.({ top: 0 });
}

function openCsPage(id) {
  const win = csWindow();
  if (!win) return;
  for (const section of csSections(win)) {
    const own = section.getAttribute("data-chat-settings-section") === id;
    if (own !== csOpenState(section)) csToggle(section)?.click();
  }
  setCsPage(win, id);
  if (id === "__notes") void loadNotes().then(renderNotesSection);
  if (id === "__art") void loadChats().then(renderNotesSection);
}

function closeCsPage() {
  const win = csWindow();
  if (!win) return;
  for (const section of csSections(win)) if (csOpenState(section)) csToggle(section)?.click();
  setCsPage(win, "");
}

function renderNotesSection() {
  if (cs.page === "__art" && cs.win) {
    const chatId = readOpenChatId();
    csNotes.replaceChildren(
      h("p", { class: "mf-cs-notes__lead", text: "고른 프리셋의 베이스 프롬프트와 네거티브가 이 대화의 삽화에 붙어요." }),
      chatId ? chatArtBlock(chatId) : h("p", { class: "mf-cs-notes__empty", text: "채팅을 연 뒤에 고를 수 있어요." }),
    );
    return;
  }
  if (cs.page !== "__notes" || !cs.win) {
    csNotes.replaceChildren();
    return;
  }
  const chatId = readOpenChatId();
  const author = csSections(cs.win).find((section) => csBase(section.getAttribute("data-chat-settings-section")) === "author-notes");
  csNotes.replaceChildren(...[
    h("p", { class: "mf-cs-notes__lead", text: "켜 둔 노트는 이 이야기에서 AI에게 매번 함께 전달돼요. 지침이나 기억해 둘 설정을 적어 두세요." }),
    author ? h("button", { type: "button", class: "mf-cs__row mf-cs__row--soft", onClick: () => openCsPage(author.getAttribute("data-chat-settings-section")) }, h("span", { class: "mf-cs__mark", text: "✐" }), h("span", { class: "mf-cs__copy" }, h("b", { text: "이 이야기만의 노트" }), h("small", { text: "이 채팅에만 쓰는 작가 노트" })), h("span", { class: "mf-cs__chev", text: "›" })) : null,
    chatId ? chatNotesBlock(chatId) : h("p", { class: "mf-cs-notes__empty", text: "채팅을 연 뒤에 켜고 끌 수 있어요." }),
  ].filter(Boolean));
}

function releaseCs() {
  const win = cs.win;
  csNav.remove();
  if (!win) return;
  delete win.dataset.mfCs;
  delete win.dataset.mfCsPage;
  win.querySelectorAll("[data-mf-cs-on]").forEach((node) => node.removeAttribute("data-mf-cs-on"));
  cs.win = null;
}

let csRetry = 0;
function enhanceChatSettings() {
  const present = doc.querySelector('[data-window="chat-settings"]');
  watchCsWindow(present instanceof HTMLElement ? present : null);
  const win = present ? csWindow() : null;
  if (!win) {
    // 창은 있는데 아직 보이지 않는(막 나타나는 중인) 경우: 창 감시자가 못 잡는 변화일 수도 있으니 잠깐 뒤에 몇 번만 다시 본다.
    if (present instanceof HTMLElement && !present.hidden && csRetry < 6) {
      csRetry += 1;
      marinara.setTimeout(enhanceChatSettings, 80);
    }
    if (cs.win && !cs.win.isConnected) releaseCs();
    else if (cs.win) {
      // Closed: start from the list next time it opens.
      cs.page = "";
      delete cs.win.dataset.mfCsPage;
      cs.win.dataset.mfCsFresh = "";
    }
    return;
  }
  csRetry = 0;
  const body = win.querySelector(".mari-window__body");
  const list = csList(win);
  if (!body || !list) return;
  const fresh = cs.win !== win || win.hasAttribute("data-mf-cs-fresh");
  if (fresh) {
    win.removeAttribute("data-mf-cs-fresh");
    cs.win = win;
    cs.query = "";
    csSearch.value = "";
    win.dataset.mfCs = "";
    for (const section of csSections(win)) if (csOpenState(section)) csToggle(section)?.click();
    setCsPage(win, "");
  }
  if (csNav.parentElement !== body) body.prepend(csNav);
  const chat = chats.find((item) => item.id === readOpenChatId());
  const title = chat ? [charLabel(chat), chatName(chat)].filter(Boolean).join(" · ") : "";
  if (csTitle.textContent !== title) csTitle.textContent = title; // 같은 글자를 다시 넣어도 DOM 변화로 잡혀 다른 감시자들이 깨어난다
  // A section Marinara opened by itself (a link inside the app) becomes the page.
  if (!fresh) {
    const opened = csSections(win).filter(csOpenState);
    const current = cs.page && !cs.page.startsWith("__") ? win.querySelector(`[data-chat-settings-section="${CSS.escape(cs.page)}"]`) : null;
    // Its header was clicked shut: back to the list.
    if (current && !csOpenState(current) && !opened.length) setCsPage(win, "");
    if (opened.length && !opened.some((section) => section.getAttribute("data-chat-settings-section") === cs.page)) {
      const next = opened[opened.length - 1].getAttribute("data-chat-settings-section");
      for (const section of opened) if (section.getAttribute("data-chat-settings-section") !== next) csToggle(section)?.click();
      setCsPage(win, next);
    }
  }
  renderCsIndex(win);
}

// 감시는 둘로 나눈다. (예전에는 body 전체의 style 변화까지 따로 감시해서, 창과 상관없는 애니메이션·답장 글자마다 깨어났다.)
//  1) 공용 감시자(bodyHub)의 childList: 채팅 설정창이 새로 생기거나 사라질 때만 본다. 창이 막 생긴 순간에는 기다리지 않고
//     바로(그림이 그려지기 전에) 목록 화면으로 바꿔서, 마리나라 원래 목록이 잠깐 보였다가 바뀌는 깜빡임과 지연을 없앤다.
//  2) 창 하나에만 붙는 감시자: 창 안의 섹션 열림/닫힘(aria-expanded)과 창 자체의 숨김·모양 변화만 본다.
let csQueued = false;
// 섹션 열림/닫힘·창 자체 변화는 바로(16ms), 창 안 내용이 바뀌는 것(입력·목록 갱신)은 조금 모아서(120ms) 본다.
function queueCs(delay) {
  if (csQueued) return;
  csQueued = true;
  marinara.setTimeout(() => {
    csQueued = false;
    enhanceChatSettings();
  }, delay);
}
let csWatchWin = null;
let csWatcher = null;
function watchCsWindow(win) {
  if (csWatchWin === win) return;
  csWatcher?.disconnect();
  csWatcher = null;
  csWatchWin = win;
  csRetry = 0;
  if (!win) return;
  csWatcher = new MutationObserver((records) => {
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (target?.closest(".mf-cs")) continue;
      // 창을 끌어 옮길 때처럼 창 안쪽 요소의 style/class만 바뀌는 건 상관없다. 창 자체의 변화(열림·숨김 애니메이션)만 본다.
      if (record.type === "attributes" && record.attributeName !== "aria-expanded" && target !== win) continue;
      queueCs(record.type === "attributes" ? 16 : 120);
      return;
    }
  });
  csWatcher.observe(win, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "hidden", "style", "class"] });
}
cleanups.push(() => watchCsWindow(null));
const CS_WIN = '[data-window="chat-settings"]';
cleanups.push(
  bodyHub.subscribe(
    (records) => {
      const known = csWatchWin;
      if (known && !known.isConnected) {
        enhanceChatSettings();
        return;
      }
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element) || node.closest(".mf-cs, .mf-home, #mf-root")) continue;
          if (node.matches(CS_WIN) || node.querySelector(CS_WIN)) {
            enhanceChatSettings();
            return;
          }
        }
      }
    },
    { childList: true, ignoreMessages: true },
  ),
);
enhanceChatSettings();

// ── Phones: a bottom tab bar (홈 · 채팅 · 알림 · MY) on the home screen, with a
// MY page (persona, status, one line, favorites, quick settings) and an alerts
// page. Marinara's own screens open through its own panel actions. ──

const isPhone = () => innerWidth < 1024;

/** Opens one of Marinara's panels; phones have no top-bar button for most of them. */
function openStockPanel(key) {
  closePhonePage();
  const open = engine("openRightPanel");
  if (open) {
    open(key);
    marinara.setTimeout(refresh, 150);
  } else openStock(key);
}

// ── Tab bar ──

const HOME_ICON = ["M4 11l8-7 8 7", "M6 10v10h12V10"];
const CHAT_ICON = ["M5 5h14v10H9l-4 4z"];
const ME_ICON = ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4 21c0-4 3.6-7 8-7s8 3 8 7"];
const mtabCount = h("span", { class: "mf-mtabs__count" });
const mtab = (id, label, icon, run, extra) =>
  h("button", { type: "button", class: "mf-mtab", "data-tab": id, onClick: run }, h("span", { class: "mf-mtab__icon" }, svg(icon, 21), extra), h("span", { class: "mf-mtab__label", text: label }));
const mtabs = h(
  "nav",
  { class: "mf-ui mf-mtabs", "aria-label": "기본 메뉴" },
  mtab("home", "홈", HOME_ICON, () => {
    closePhonePage();
    goHome();
  }),
  mtab("chat", "채팅", CHAT_ICON, () => openChats()),
  mtab("noti", "알림", BELL, () => openPhonePage("noti"), mtabCount),
  mtab("my", "MY", ME_ICON, () => openPhonePage("my")),
);
doc.body.append(mtabs);
cleanups.push(() => mtabs.remove());

// ── Pages ──

let phonePage = null;
const page = h("section", { class: "mf-ui mf-mpage", role: "region" });
doc.body.append(page);
cleanups.push(() => {
  page.remove();
  delete root.dataset.mfPhone;
});

function closePhonePage() {
  phonePage = null;
  page.hidden = true;
  page.replaceChildren();
  refreshPhone();
  trackScreen();
}

function openPhonePage(id) {
  phonePage = id;
  page.hidden = false;
  page.setAttribute("aria-label", id === "my" ? "MY" : "알림");
  renderPhonePage();
  page.scrollTop = 0;
  refreshPhone();
  trackScreen();
}
page.hidden = true;

const row = (label, value, run) =>
  h("button", { type: "button", class: "mf-my__row", onClick: run }, h("span", { class: "mf-my__row-label", text: label }), value ? h("span", { class: "mf-my__row-value", text: value }) : null, h("span", { class: "mf-my__chev", "aria-hidden": "true", text: "›" }));

function renderMy() {
  const state = readUI();
  const now = statusOf(state.userStatusManual);
  const name = mePersona?.name || "";
  const banner = h("div", { class: "mf-paint mf-my__banner" }, h("i"), h("i"), h("i"), h("i"));
  paintArt(banner, readArt());
  const face = h("span", { class: "mf-my__face" }, mePersona?.avatarPath ? h("img", { src: mePersona.avatarPath, alt: "" }) : glyph(26), h("span", { class: "mf-my__dot", style: `background:${now.color}` }));
  const say = h("input", { type: "text", class: "mf-my__input", maxlength: "120", placeholder: "지금 무엇을 하고 있나요?", "aria-label": "한마디" });
  say.value = state.userActivity ?? "";
  say.addEventListener("change", () => void setActivity(say.value));
  say.addEventListener("keydown", (event) => {
    if (event.key === "Enter") say.blur();
  });

  const latest = recentChats()[0];
  const latestChar = latest && characters.find((item) => latest.characterIds?.[0] === item.id);
  const favs = characters.filter((char) => char.card?.extensions?.fav).slice(0, 9);

  return [
    h("header", { class: "mf-mpage__head" }, h("h1", { text: "MY" })),
    h(
      "div",
      { class: "mf-my__card mf-my__profile" },
      h("div", { class: "mf-my__bannerbox" }, banner, h("button", { type: "button", class: "mf-my__banner-btn", text: "배경 바꾸기", onClick: () => openCoverEditor() })),
      h(
        "div",
        { class: "mf-my__who" },
        face,
        h("span", { class: "mf-my__id" }, h("b", { text: name || "페르소나를 골라 주세요" }), h("small", { text: `지금의 나 · 페르소나 ${personas.length}개 중` })),
        h("button", { type: "button", class: "mf-my__link", text: "바꾸기 ›", onClick: () => openStockPanel("personas") }),
      ),
      h("label", { class: "mf-my__say" }, h("span", { "aria-hidden": "true", text: "💬" }), say),
      h(
        "div",
        { class: "mf-my__statuses", role: "radiogroup", "aria-label": "내 상태" },
        STATUS.map((item) =>
          h(
            "button",
            {
              type: "button",
              role: "radio",
              class: "mf-my__st",
              "aria-checked": item.value === now.value ? "true" : "false",
              onClick: async () => {
                await setStatus(item.value);
                renderPhonePage();
              },
            },
            h("i", { style: `background:${item.color}` }),
            item.label,
          ),
        ),
      ),
      h("p", { class: "mf-my__note", text: "상태와 한마디는 대화 상대 캐릭터에게도 전해져요." }),
    ),
    latest
      ? h(
          "button",
          { type: "button", class: "mf-my__card mf-my__continue", onClick: () => { closePhonePage(); void openChatById(latest.id); } },
          pictureTile(latestChar?.card?.name || chatName(latest), latestChar?.avatarPath, "mf-my__continue-tile"),
          h("span", { class: "mf-my__continue-body" }, h("small", { text: "이어서 하기" }), h("b", { text: chatName(latest) }), h("span", { text: `${modeLabel(latest.mode)} · ${relativeTime(chatTime(latest))}` })),
          h("span", { class: "mf-my__chev", "aria-hidden": "true", text: "›" }),
        )
      : null,
    h("div", { class: "mf-my__sec", text: "즐겨찾기 ★" }),
    h(
      "div",
      { class: "mf-my__card mf-my__favs" },
      favs.map((char) => {
        const label = char.card?.name || "이름 없음";
        return h(
          "button",
          { type: "button", class: "mf-my__fav", onClick: () => { closePhonePage(); void openViewer(char.id); } },
          pictureTile(label, char.avatarPath, "mf-my__fav-face"),
          h("span", { text: label }),
        );
      }),
      h("button", { type: "button", class: "mf-my__fav mf-my__fav--add", onClick: () => openStockPanel("characters") }, h("span", { class: "mf-my__fav-face mf-my__fav-face--add", text: "+" }), h("span", { text: "추가" })),
    ),
    h("div", { class: "mf-my__sec", text: "빠른 설정" }),
    h(
      "div",
      { class: "mf-my__card mf-my__rows" },
      row("연결", "AI 모델", () => { closePhonePage(); openConnections(); }),
      row("프리셋", "말투 지침서", () => openStockPanel("presets")),
      row("로어북", "설정집", () => openStockPanel("lorebooks")),
      row("유저 노트", "AI에게 늘 붙는 메모", () => { closePhonePage(); openNotes(); }),
      row("그림 프리셋", "베이스 프롬프트 · 네거티브", () => { closePhonePage(); openArt(); }),
      row("API 영수증", "사용액 · 크레딧", () => { closePhonePage(); openReceipt(); }),
      row("에이전트", "도우미", () => openStockPanel("agents")),
      row("테마 꾸미기", settings.palette === "theme" ? "내 테마 색" : "코랄", (event) => openThemeSlip(event.currentTarget)),
    ),
    h("div", { class: "mf-my__sec", text: "그 밖에" }),
    h("div", { class: "mf-my__card mf-my__rows" }, row("설정", "전체 설정 열기", () => openStockPanel("settings"))),
  ];
}

function renderNoti() {
  const fresh = unread();
  const freshIds = new Set(fresh.map((chat) => chat.id));
  const earlier = recentChats().filter((chat) => !freshIds.has(chat.id)).slice(0, 8);
  const item = (chat, isNew) => {
    const char = characters.find((entry) => chat.characterIds?.[0] === entry.id);
    return h(
      "button",
      { type: "button", class: `mf-noti${isNew ? " mf-noti--new" : ""}`, onClick: () => { closePhonePage(); void openChatById(chat.id); } },
      pictureTile(char?.card?.name || chatName(chat), char?.avatarPath, "mf-noti__tile"),
      h("span", { class: "mf-noti__body" }, h("b", { text: chatName(chat) }), h("small", { text: isNew ? `${modeLabel(chat.mode)} · 새 이야기가 있어요` : modeLabel(chat.mode) })),
      h("span", { class: "mf-noti__time", text: relativeTime(chatTime(chat)) }),
      isNew ? h("span", { class: "mf-noti__dot", "aria-hidden": "true" }) : null,
    );
  };
  return [
    h(
      "header",
      { class: "mf-mpage__head" },
      h("h1", { text: "알림" }),
      fresh.length
        ? h("button", {
            type: "button",
            class: "mf-mpage__action",
            text: "모두 읽음",
            onClick: () => {
              const seen = { ...(seenMap() ?? {}) };
              for (const chat of fresh) seen[chat.id] = Date.now();
              keepSeen(seen);
              renderPhonePage();
              refreshPhone();
            },
          })
        : null,
    ),
    h("div", { class: "mf-my__sec", text: fresh.length ? `새 소식 ${fresh.length}` : "새 소식" }),
    fresh.length ? h("div", { class: "mf-my__card mf-noti__list" }, fresh.map((chat) => item(chat, true))) : h("p", { class: "mf-noti__empty", text: "새 소식이 없어요. 캐릭터가 먼저 말을 걸거나 답이 오면 여기에 떠요." }),
    earlier.length ? h("div", { class: "mf-my__sec", text: "지난 대화" }) : null,
    earlier.length ? h("div", { class: "mf-my__card mf-noti__list" }, earlier.map((chat) => item(chat, false))) : null,
  ];
}

function renderPhonePage() {
  if (!phonePage) return;
  page.replaceChildren(...(phonePage === "my" ? renderMy() : renderNoti()).filter(Boolean));
}

// ── When to show the bar ──

function stockOverlayOpen() {
  if (shown(doc.querySelector('[data-component="RightPanelMobile"]'))) return true;
  const list = doc.querySelector('[data-component="ChatSidebar"]');
  return !!list && shown(list) && list.getBoundingClientRect().width > innerWidth * 0.6;
}

let phoneQueued = false;
function refreshPhone() {
  phoneQueued = false;
  const overlay = stockOverlayOpen();
  if (overlay && phonePage) {
    phonePage = null;
    page.hidden = true;
  }
  const show = isPhone() && (phonePage || (root.dataset.mfScreen === "home" && !overlay));
  if (show) root.dataset.mfPhone = "tabs";
  else delete root.dataset.mfPhone;
  const count = unread().length;
  mtabCount.textContent = count > 9 ? "9+" : String(count);
  mtabCount.hidden = count === 0;
  for (const button of mtabs.querySelectorAll(".mf-mtab")) {
    const active = phonePage ? button.dataset.tab === phonePage : root.dataset.mfScreen === "home" && button.dataset.tab === (root.dataset.mfView === "chats" ? "chat" : "home");
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}
cleanups.push(
  bodyHub.subscribe(
    (records) => {
      for (const record of records) {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        if (target?.closest(".mf-mtabs, .mf-mpage")) continue;
        if (phoneQueued) return;
        phoneQueued = true;
        marinara.setTimeout(refreshPhone, 150);
        return;
      }
    },
    { childList: true, attrs: ["aria-hidden", "data-active"], ignoreMessages: true },
  ),
);
listen(window, "resize", () => refreshPhone());
listen(doc, "keydown", (event) => {
  if (event.key === "Escape" && phonePage && !doc.querySelector(".mf-crop")) closePhonePage();
});

refreshPhone();
marinara.setInterval(() => {
  refreshPhone();
  if (phonePage === "noti") renderPhonePage();
}, 30000);

// ── Back: the browser, phone or mouse back button returns to the screen you were on
// before (a chat, a page of the theme, a panel, a character window).
// Marinara keeps one history entry while its own windows are open and closes the top
// one on back. The theme keeps one more entry while it has screens to go back to,
// and steps back through a short trail of them. ──

const BACK = { trail: [], cur: null, pending: null, sampling: false, armed: false, ownPops: 0, otherPops: 0, restoring: false };
const BACK_VIEWS = { chats: () => openChats(), notes: () => openNotes(), lorebooks: () => openLorebooks(), presets: () => openPresets(), library: () => openLibrary(), connections: () => openConnections() };
/** Pages inside a view (one lorebook, one preset, one connection), shown by id. */
const BACK_SUBS = { lorebooks: (id) => showLorebook(id), presets: (id) => void showPreset(id), connections: (id) => showConnection(id) };

function screenNow() {
  const chat = readOpenChatId();
  const view = !chat && root.dataset.mfScreen === "home" ? root.dataset.mfView || null : null;
  return {
    chat,
    view,
    sub: view ? root.dataset.mfSub || null : null,
    panel: openPanel(),
    viewer: closeViewer.charId || null,
    phone: phonePage || null,
  };
}
const screenKey = (s) => (s ? [s.chat, s.view, s.sub, s.panel, s.viewer, s.phone].map((v) => v || "").join("|") : "");

/** Called whenever the screen may have changed. Marinara's page changes all the time,
 *  so the screen is sampled: it counts once two looks a moment apart agree. */
function trackScreen() {
  if (!trackScreen.ready || BACK.sampling) return;
  BACK.sampling = true;
  marinara.setTimeout(sampleScreen, 250);
}

function sampleScreen() {
  BACK.sampling = false;
  if (trackScreen.hold || root.dataset.mfScreen === "other") return;
  const now = screenNow();
  const key = screenKey(now);
  if (key === screenKey(BACK.cur)) {
    BACK.pending = null;
    return;
  }
  if (BACK.pending !== key) {
    BACK.pending = key;
    return trackScreen();
  }
  BACK.pending = null;
  if (!BACK.restoring && BACK.cur) {
    // Going straight back to the screen before counts as a step back.
    if (screenKey(BACK.trail.at(-1)) === key) BACK.trail.pop();
    else {
      BACK.trail.push(BACK.cur);
      if (BACK.trail.length > 40) BACK.trail.shift();
    }
  }
  BACK.cur = now;
  syncBack();
}

function syncBack() {
  const want = BACK.trail.length > 0;
  if (want && !BACK.armed) {
    BACK.armed = true;
    history.pushState({ mfBack: true }, "");
  } else if (!want && BACK.armed && history.state?.mfBack) {
    BACK.armed = false;
    BACK.ownPops += 1;
    nativeBack.call(history);
  }
}

// Marinara steps back on its own when its last window closes; those steps are noted
// so they are not taken for a press of the back button.
const nativeBack = history.back;
history.back = function back() {
  BACK.otherPops += 1;
  return nativeBack.call(history);
};
cleanups.push(() => {
  delete history.back;
  if (BACK.armed && history.state?.mfBack) history.replaceState(null, "");
});

function onBackPop(event) {
  const landedOnOurs = !!history.state?.mfBack;
  if (BACK.ownPops > 0) {
    BACK.ownPops -= 1;
    event.stopImmediatePropagation();
    return;
  }
  if (BACK.otherPops > 0) {
    BACK.otherPops -= 1;
    if (BACK.armed && !landedOnOurs) {
      BACK.armed = false;
      marinara.setTimeout(syncBack, 0);
    }
    return;
  }
  if (!BACK.armed || landedOnOurs) return;
  BACK.armed = false;
  if (!BACK.trail.length) return;
  // Ours: Marinara must not also close one of its windows for this press.
  event.stopImmediatePropagation();
  void goBack();
}
// Capture runs before Marinara's own listener on the window.
listen(window, "popstate", onBackPop, true);

async function goBack() {
  // Small windows of the theme close first.
  const editorClose = doc.querySelector(".mf-note-ed__x");
  if (slips.length || editorClose) {
    closeSlips();
    editorClose?.click();
    syncBack();
    return;
  }
  const target = BACK.trail.pop();
  BACK.restoring = true;
  try {
    await showScreen(target);
  } catch (error) {
    marinara.log.warn("MARINARA FRAME: could not go back", error);
  }
  marinara.setTimeout(() => {
    BACK.cur = screenNow();
    BACK.restoring = false;
    syncBack();
  }, 450);
}

async function showScreen(s) {
  closeSlips();
  if (closeViewer.charId && closeViewer.charId !== s.viewer) closeViewer();
  if (phonePage && phonePage !== s.phone) closePhonePage();
  if (s.chat) {
    if (readOpenChatId() !== s.chat) {
      hideView();
      await openChatById(s.chat);
    }
  } else if (s.view) {
    if (root.dataset.mfView !== s.view || readOpenChatId()) BACK_VIEWS[s.view]?.();
    if ((root.dataset.mfSub || null) !== s.sub) BACK_SUBS[s.view]?.(s.sub);
  } else if (readOpenChatId() || root.dataset.mfView || root.dataset.mfScreen !== "home") goHome();
  const panel = openPanel();
  if (panel !== s.panel) {
    lastPanel = s.panel;
    if (s.panel) {
      const open = engine("openRightPanel");
      if (open) open(s.panel);
      else stockButton(s.panel)?.click();
    } else {
      const close = engine("closeRightPanel");
      if (close) close();
      else stockButton(panel)?.click();
    }
  }
  if (s.viewer && closeViewer.charId !== s.viewer) await openViewer(s.viewer);
  if (s.phone && phonePage !== s.phone) openPhonePage(s.phone);
  marinara.setTimeout(refresh, 120);
}

// A reload keeps the old entry on top; it counts as ours until the trail is empty.
if (history.state?.mfBack) BACK.armed = true;
trackScreen.ready = true;
trackScreen();

// 메뉴 패널(RightPanelDesktop)에서 항목을 눌러 편집 창이 열릴 때 패널을 자동으로 닫음 (캐릭터·페르소나·로어북·프리셋·연결·에이전트 공통)
listen(doc, "click", (event) => {
  const target = event.target instanceof Element ? event.target : null;
  const desktopPanel = target?.closest('[data-component="RightPanelDesktop"]');
  if (!desktopPanel) return;
  // Layer 1용 클릭 시각 기록 (헤더 닫기/검색/탭/스위치/폴더 조작 제외)
  if (!target.closest('.mari-right-panel-header, [role="tablist"], [role="switch"], [role="checkbox"], [data-settings-switch-track], input, select, textarea, [data-folder-drag-handle]')) {
    lastPanelClick = { at: Date.now(), screen: currentScreen() };
  }
  const item = target.closest(
    '[data-character-id], [data-persona-id], [data-lorebook-id], [data-preset-id], [data-connection-id], [data-agent-id], [data-touch-drag-card], [data-drag-id]'
  );
  if (!item) return;
  if (item.matches('[data-folder-id], [data-drag-kind="folder"], [data-touch-drag-card="folder"]')) return;
  if (target.closest('[data-folder-drag-handle], input, select, textarea, [role="switch"], [role="checkbox"], [data-settings-switch-track]')) return;
  if (item.querySelector('button.border-2')) return;
  const btn = target.closest("button");
  if (btn && btn !== item) {
    const isEditBtn =
      btn.matches('[title*="편집"], [title*="수정"], [title*="Edit"], [title*="열기"], [title*="Open"], [aria-label*="편집"], [aria-label*="수정"], [aria-label*="Edit"], [aria-label*="열기"], [aria-label*="Open"]') ||
      !!btn.querySelector('svg.lucide-pencil, svg.lucide-square-pen, svg.lucide-edit, svg.lucide-edit-2, svg.lucide-edit-3, svg.lucide-pen-line');
    if (!isEditBtn) return;
  }
  marinara.setTimeout(() => engine("closeRightPanel")?.(), 100);
});

// ──────────────────────────────────────────────
// 확장 서랍 (MARINARA FRAME 통합 모듈)
// ──────────────────────────────────────────────
(() => {
  "use strict";

  const STORAGE_KEY = "exd-state-v1";
  const SCAN_MS = 1200;      // 활동 중 스캔 간격
  const SCAN_MAX_MS = 6000;  // 조용할 때 최대 간격
  const QUIET_STEPS = 3;     // 이만큼 연속으로 변화가 없으면 간격을 한 단계(2배) 늘린다
  const ALARM_MS = 3000;     // 알람 배지 세기 최소 간격(서랍이 열려 있으면 매번)
  const OWNER_MS = 10000;    // 직접 담은 아이콘의 소유 확장 스타일시트 재확인 간격
  const PENDING_MS = 1500;
  const PANEL_ID = "exd-panel-root";
  const ICON_CACHE_MAX = 8000;

  // 앱 자체 팝업/포털 등 절대 수집하면 안 되는 것들
  const SKIP_SELECTOR = [
    "#root", "#mf-root", ".mf-ui", ".mf-home", "script", "style", "link", "template",
    "[data-radix-popper-content-wrapper]", "[data-radix-portal]",
    "[role='dialog']", "[role='alertdialog']", "[role='tooltip']",
    "[role='menu']", "[role='listbox']", "[role='status']", "[role='alert']",
    "[aria-hidden='true']",
  ].join(",");

  const SVG_DRAWER = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8.5 12 3 3 8.5"/><path d="M3 8.5h18v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-11Z"/><path d="M3 13.5h6.5a2.5 2.5 0 0 0 5 0H21"/></svg>`;
  const SVG_GEAR = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1.02-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.56 1.02H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.56 1.03Z"/></svg>`;
  const SVG_BACK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>`;
  const SVG_PLUS = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>`;
  const SVG_UP = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>`;
  const SVG_DOWN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`;
  const SVG_MINUS = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg>`;

  const state = {
    mode: "topbar", // "topbar" | "floating"
    autoCollect: true,
    floatPos: { x: 0.985, y: 0.62 },
    rules: [],       // 직접 담은 아이콘: [{ selector, label, icon }]
    exclusions: [],  // 자동 수집 제외: [{ sig, label }]
    order: [],       // 표시 순서: ["auto:<sig>" | "rule:<selector>", ...]
  };

  /** @type {Map<Element, object>} 자동 수집(제자리 숨김) 항목 */
  const entries = new Map();
  /** @type {Map<string, object>} 직접 담은 항목: selector 기준, 항상 서랍에 표시 */
  const proxies = new Map();
  const pendingSince = new Map();
  const cleanupFns = [];
  let panelOpen = false;
  let settingsView = false;
  let pickMode = false;
  let bodyObserver = null, bodyAttrObserver = null, bodyUnsub = null;
  let hideStyleTag = null;
  let fab = null, topbarBtn = null, panel = null, itemsBox = null, settingsBox = null, emptyMsg = null;
  let pickHint = null, pickHighlight = null;
  let dragMoved = false;

  // ---------- 저장/복원 ----------
  function parseRecord(raw) {
    if (!raw) return null;
    try { const v = typeof raw === "string" ? JSON.parse(raw) : raw; return v && typeof v === "object" ? v : null; }
    catch { return null; }
  }

  async function loadState() {
    let saved = null;
    try { saved = parseRecord(localStorage.getItem(STORAGE_KEY)); } catch {}
    try {
      if (typeof marinara !== "undefined" && marinara?.storage?.get) {
        const ext = parseRecord(await marinara.storage.get());
        const inner = ext && parseRecord(ext[STORAGE_KEY]);
        if (inner) saved = inner;
      }
    } catch {}
    if (!saved) return;
    if (saved.mode === "topbar" || saved.mode === "floating") state.mode = saved.mode;
    if (typeof saved.autoCollect === "boolean") state.autoCollect = saved.autoCollect;
    if (saved.floatPos && Number.isFinite(saved.floatPos.x) && Number.isFinite(saved.floatPos.y)) {
      state.floatPos = { x: Math.min(1, Math.max(0, saved.floatPos.x)), y: Math.min(1, Math.max(0, saved.floatPos.y)) };
    }
    if (Array.isArray(saved.rules)) {
      state.rules = saved.rules
        .filter((r) => r && typeof r.selector === "string")
        .map((r) => ({
          selector: r.selector,
          label: String(r.label || ""),
          icon: typeof r.icon === "string" ? r.icon.slice(0, ICON_CACHE_MAX) : "",
          ownerId: typeof r.ownerId === "string" ? r.ownerId : "",
          ownerName: typeof r.ownerName === "string" ? r.ownerName : "",
        }))
        .slice(0, 100);
    }
    if (Array.isArray(saved.exclusions)) {
      // 예전 버전은 시그니처 문자열만 저장했으므로 {sig, label} 형태로 이행
      state.exclusions = saved.exclusions
        .map((x) => (typeof x === "string" ? { sig: x, label: "" } : x))
        .filter((x) => x && typeof x.sig === "string")
        .map((x) => ({ sig: x.sig, label: String(x.label || "") }))
        .slice(0, 200);
    }
    if (Array.isArray(saved.order)) state.order = saved.order.filter((s) => typeof s === "string").slice(0, 300);
  }

  async function saveState() {
    const snapshot = {
      mode: state.mode, autoCollect: state.autoCollect, floatPos: state.floatPos,
      rules: state.rules, exclusions: state.exclusions, order: state.order,
    };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot)); } catch {}
    try {
      if (typeof marinara !== "undefined" && marinara?.storage?.patch) {
        await marinara.storage.patch({ [STORAGE_KEY]: snapshot });
      }
    } catch {}
  }

  // ---------- 유틸 ----------
  function toast(message, isError = false) {
    let el = document.querySelector(".exd-toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "exd-toast";
      el.dataset.exd = "";
      document.body.append(el);
    }
    el.textContent = message;
    el.classList.toggle("is-error", !!isError);
    el.classList.add("is-show");
    clearTimeout(el._exdTimer);
    el._exdTimer = setTimeout(() => el.classList.remove("is-show"), 2600);
  }

  function signatureOf(el) {
    if (el.id) return "#" + el.id;
    const btn = el.matches("button,a,[role='button']") ? el : el.querySelector("button,a,[role='button']");
    const cls = Array.from(el.classList).slice(0, 2).join(".");
    const label = (el.getAttribute("aria-label") || el.title || btn?.getAttribute("aria-label") || btn?.title || "").trim();
    return el.tagName.toLowerCase() + (cls ? "." + cls : "") + (label ? "@" + label : "");
  }

  // Shadow DOM(격리 공간) 안에 버튼을 두는 확장(예: 익명 커뮤니티)도 다루기 위한 헬퍼들
  function shadowQuery(el, selector) {
    if (!el.shadowRoot) return null;
    try { return el.shadowRoot.querySelector(selector); } catch { return null; }
  }

  const launcherSized = (r) => r.width >= 14 && r.height >= 14 && r.width <= 170 && r.height <= 170;

  // 보이는 상태의 섀도 호스트 안에서 떠 있는 작은 런처 버튼을 찾는다
  function shadowLauncherOf(el) {
    if (!el.shadowRoot) return null;
    try {
      const buttons = el.shadowRoot.querySelectorAll("button, a, [role='button']");
      for (const child of buttons) {
        if (child.dataset.exdHidden !== undefined) return child; // 우리가 숨겨 둔 런처는 그대로 런처로 본다
      }
      // 버튼이 아니라 호스트 쪽이 떠 있는 확장도 있다(이면 SIDE B의 #side-b-launcher-root: 호스트가 fixed,
      // 안쪽 버튼은 흐름 안). 호스트가 런처 크기로 떠 있으면 안쪽 버튼은 떠 있지 않아도 런처로 본다.
      // 크기 제한이 있어서, 화면을 덮는 실행 화면 호스트(버튼이 잔뜩 든 패널)는 여기에 걸리지 않는다.
      let hostFloats = false;
      const hostStyle = getComputedStyle(el);
      if ((hostStyle.position === "fixed" || hostStyle.position === "absolute")
        && hostStyle.display !== "none" && hostStyle.visibility !== "hidden") {
        hostFloats = launcherSized(el.getBoundingClientRect());
      }
      for (const child of buttons) {
        // MARINARA FRAME: 상자가 없는(숨은 패널 안) 버튼은 런처일 수 없다. 스타일 계산 전에 거른다(숨은 요소의 스타일 계산은 비싸다).
        if (!child.getClientRects().length) continue;
        const cs = getComputedStyle(child);
        if (!hostFloats && cs.position !== "fixed" && cs.position !== "absolute") continue;
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        if (launcherSized(child.getBoundingClientRect())) return child;
      }
    } catch {}
    return null;
  }

  function innerButtonOf(el) {
    if (el.matches("button,a,[role='button']")) return el;
    return el.querySelector("button,a,[role='button']") || shadowLauncherOf(el) || shadowQuery(el, "button, a, [role='button']");
  }

  // 숨길 대상: 섀도 호스트는 실행 화면(패널)도 같은 호스트 안에 있으므로
  // 호스트 전체가 아니라 안쪽 런처 버튼만 숨긴다
  function hideTargetOf(el) {
    if (!el.shadowRoot) return el;
    return shadowLauncherOf(el) || shadowQuery(el, "button, a, [role='button']") || el;
  }

  // 원본 런처는 display:none이 아니라 visibility로 숨긴다.
  // display:none이면 요소의 크기·위치가 0이 되어, 런처 위치를 기준으로 패널을 띄우는 확장
  // (예: API 잔액 위젯)이 화면 구석에 열리거나 동작이 어긋난다. visibility:hidden은 자리와 크기를
  // 그대로 두면서 클릭·포커스·접근성 트리에서만 빠지므로 원본 확장 입장에선 "보이는" 버튼과 같다.
  // 흐름 안(in-flow)에 있는 버튼(툴바 안 아이콘 등)은 빈칸이 남지 않도록 absolute로 띄워 둔다.
  const HIDE_PROPS = ["visibility", "pointer-events", "position"];
  function setHidden(el, hidden) {
    if (!el) return;
    if (hidden) {
      if (el.dataset.exdHidden !== undefined) return;
      let pos = "";
      try { pos = getComputedStyle(el).position; } catch {}
      markDirty();
      el.dataset.exdHidden = "";
      el.style.setProperty("visibility", "hidden", "important");
      el.style.setProperty("pointer-events", "none", "important");
      if (pos !== "fixed" && pos !== "absolute") el.style.setProperty("position", "absolute", "important");
    } else {
      unanchor(el); // 클릭 중 옮겨 둔 상태라면 먼저 원위치(아래에서 지우는 속성을 나중에 다시 덮지 않도록)
      if (el.dataset.exdHidden !== undefined) {
        delete el.dataset.exdHidden;
        for (const p of HIDE_PROPS) el.style.removeProperty(p);
      }
      el.style.removeProperty("display"); // 예전 판(display:none 방식)의 잔여 정리
    }
  }

  // 섀도 호스트가 런처를 새로 그리면 다음 주기 스캔(최대 1.2초)까지 원본이 잠깐 보인다.
  // 숨긴 런처가 든 섀도 트리의 자식 변화를 감시해 바로 다시 숨긴다. (body 감시자는 섀도 안을 못 본다)
  const shadowObservers = new Map(); // host -> MutationObserver
  function watchShadow(host) {
    if (!host?.shadowRoot || shadowObservers.has(host)) return;
    const mo = new MutationObserver(() => wake(300));
    try {
      mo.observe(host.shadowRoot, { childList: true, subtree: true });
      shadowObservers.set(host, mo);
    } catch {}
  }
  function unwatchShadow(host) {
    const mo = host && shadowObservers.get(host);
    if (!mo) return;
    mo.disconnect();
    shadowObservers.delete(host);
  }

  function labelOf(el) {
    const btn = innerButtonOf(el);
    const t = (el.getAttribute("aria-label") || el.title || btn?.getAttribute("aria-label") || btn?.title || "").trim();
    if (t) return t.replace(/\s*(열기|열림|닫기|토글)$/g, "").slice(0, 20) || t.slice(0, 20);
    const text = ((el.textContent || "") + " " + (btn && btn.getRootNode() !== document ? btn.textContent || "" : ""))
      .replace(/\d+/g, "").replace(/\s+/g, " ").trim();
    if (text) return text.slice(0, 12);
    return signatureOf(el).replace(/^#/, "").slice(0, 20);
  }

  function isOurs(el) {
    return !!(el.dataset && el.dataset.exd !== undefined) || !!el.closest?.("[data-exd]");
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  // ---------- 아이콘 추출 (요소가 보이는 동안 호출해야 색상이 정확) ----------
  function sanitizeNode(node) {
    node.removeAttribute?.("id");
    for (const child of node.querySelectorAll?.("[id]") || []) child.removeAttribute("id");
    for (const n of [node, ...(node.querySelectorAll?.("*") || [])]) {
      for (const attr of Array.from(n.attributes || [])) {
        if (/^on/i.test(attr.name)) n.removeAttribute(attr.name);
      }
      if (n.tagName === "A") n.removeAttribute("href");
    }
    return node;
  }

  function extractIconHtml(el) {
    const src = el.matches("svg,img")
      ? el
      : el.querySelector("svg, img") || shadowLauncherOf(el)?.querySelector("svg, img") || shadowQuery(el, "svg, img");
    if (!src) return "";
    const clone = sanitizeNode(src.cloneNode(true));
    clone.removeAttribute("style");
    if (clone.tagName?.toLowerCase() === "svg") {
      try {
        const cs = getComputedStyle(src);
        if (cs.fill && cs.fill !== "rgb(0, 0, 0)") clone.style.fill = cs.fill;
        else clone.style.fill = "none";
        if (cs.stroke && cs.stroke !== "none") {
          clone.style.stroke = "currentColor";
          clone.style.strokeWidth = cs.strokeWidth || "1.8";
          clone.style.strokeLinecap = "round";
          clone.style.strokeLinejoin = "round";
        }
      } catch {}
      clone.removeAttribute("class");
      for (const child of clone.querySelectorAll("*")) child.removeAttribute("class");
    }
    const html = clone.outerHTML || "";
    return html.length > ICON_CACHE_MAX ? "" : html;
  }

  function iconMarkup(iconHtml, label) {
    if (iconHtml) return iconHtml;
    const ch = (label || "?").trim().charAt(0).toUpperCase() || "?";
    return `<span class="exd-tile-letter">${esc(ch)}</span>`;
  }

  // ---------- 소유 확장 판별 (애드온 삭제 감지용) ----------
  // 활성화된 클라이언트 확장 목록: Map<id, name>
  let enabledExts = null;
  let extsFetchedAt = 0;
  const bootAt = Date.now(); // 부팅 직후 스타일시트 로딩 전 오판 방지용

  async function refreshEnabledExts(force) {
    const now = Date.now();
    if (!force && now - extsFetchedAt < 60_000) return;
    extsFetchedAt = now;
    try {
      const res = await fetch("/api/personal-extensions/runtime/client", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) return;
      const list = await res.json();
      if (Array.isArray(list)) {
        enabledExts = new Map(list.map((x) => [String(x.id), String(x.name || "")]));
      }
    } catch {}
  }

  // 확장이 주입한 스타일시트(/api/personal-extensions/{id}/page-style.css)에서
  // 주어진 id/클래스 토큰을 꾸미는 규칙을 찾아 소유 확장 id를 알아낸다.
  // 확장이 삭제/비활성화되면 그 스타일시트 링크가 페이지에서 제거되므로,
  // 어떤 시트에서도 흔적이 없으면 소유 확장이 사라졌다고 판단할 수 있다.
  // MARINARA FRAME: 시트마다 규칙의 셀렉터를 한 줄씩 이은 글자를 기억해 둔다. 예전에는 부를 때마다 모든 확장 시트의
  // 규칙 수천 개(FRAME 시트만 1300개+)를 하나씩 꺼내(selectorText) 토큰 40개와 비교해서, 스캔 한 번이 0.4초까지 걸렸다.
  // 이은 글자 안에서 찾는 것은 규칙 하나하나에서 찾는 것과 결과가 같다(토큰에 줄바꿈이 없으므로).
  const sheetSelCache = new WeakMap(); // CSSStyleSheet -> { count, text }
  function sheetSelectors(sheet) {
    let rules;
    try { rules = sheet.cssRules; } catch { return ""; }
    const cached = sheetSelCache.get(sheet);
    if (cached && cached.count === rules.length) return cached.text;
    const parts = [];
    for (const rule of rules) if (rule.selectorText) parts.push(rule.selectorText);
    const text = parts.join("\n");
    sheetSelCache.set(sheet, { count: rules.length, text });
    return text;
  }
  function ownerExtIdForTokens(tokens) {
    if (!tokens || !tokens.length) return "";
    for (const sheet of document.styleSheets) {
      const m = (sheet.href || "").match(/\/api\/personal-extensions\/([^/]+)\/page-style\.css/);
      if (!m) continue;
      const sel = sheetSelectors(sheet);
      if (!sel) continue;
      for (const t of tokens) {
        if (sel.includes(t)) return decodeURIComponent(m[1]);
      }
    }
    return "";
  }

  function ownerExtIdFor(el) {
    const tokens = new Set();
    if (el.id) tokens.add("#" + el.id);
    for (const c of el.classList) tokens.add("." + c);
    for (const child of el.querySelectorAll("*")) {
      if (child.id) tokens.add("#" + child.id);
      for (const c of child.classList) tokens.add("." + c);
      if (tokens.size > 40) break;
    }
    return ownerExtIdForTokens([...tokens]);
  }

  // 셀렉터 문자열에서 id/클래스 토큰 추출 (예: "#ooc-root", ".tb-launcher")
  function selectorTokens(selector) {
    return selector.match(/[#.][A-Za-z0-9_-]+/g) || [];
  }

  // ---------- 알람 배지 감지 ----------
  function alarmCountOf(rootEl) {
    if (!rootEl || !rootEl.isConnected) return 0;
    let total = 0;
    const candidates = [...rootEl.querySelectorAll("*")];
    if (rootEl.shadowRoot) {
      try { candidates.push(...rootEl.shadowRoot.querySelectorAll("*")); } catch {}
    }
    for (const el of candidates) {
      if (el.children.length) continue;
      const text = (el.textContent || "").trim();
      if (!/^\d{1,3}$/.test(text)) continue;
      if (el.hidden) continue;
      // MARINARA FRAME: 닫혀 있는 패널(display:none) 안의 숫자는 배지가 아니다. 그런 요소의 스타일 계산은 매번 새로 해야 해서
      // 숫자가 많은 확장 화면(익명 커뮤니티 등)을 품은 아이콘이면 스캔 한 번이 수백 ms가 됐다. 상자가 없으면 바로 건너뛴다.
      if (!el.getClientRects().length) continue;
      let cs;
      try { cs = getComputedStyle(el); } catch { continue; }
      if (cs.display === "none") continue;
      // 우리가 visibility로 숨긴 런처 안의 배지는 소유 확장 기준으론 보이는 상태다
      if (cs.visibility === "hidden" && !el.closest("[data-exd-hidden]")) continue;
      const hint = /badge|count|alert|alarm|noti|dot|bubble/i.test(el.className || "");
      const round = parseFloat(cs.borderRadius) >= 7;
      if (!hint && !round) continue;
      const n = Number(text);
      if (n > 0) total += n;
    }
    return Math.min(total, 999);
  }

  // ---------- 표시 순서 ----------
  function ensureOrderKey(key) {
    if (!state.order.includes(key)) {
      state.order.push(key);
      if (state.order.length > 300) state.order = state.order.slice(-300);
      void saveState();
    }
  }

  function displayItems() {
    const all = [];
    for (const entry of entries.values()) all.push(entry);
    for (const proxy of proxies.values()) all.push(proxy);
    all.sort((a, b) => {
      const ia = state.order.indexOf(a.key), ib = state.order.indexOf(b.key);
      return (ia === -1 ? 1e9 : ia) - (ib === -1 ? 1e9 : ib);
    });
    return all;
  }

  function layoutItems() {
    const items = displayItems();
    items.forEach((item, i) => {
      item.cell.style.setProperty("--i", String(i));
      itemsBox.append(item.cell);
    });
  }

  function moveItem(key, dir) {
    const keys = displayItems().map((it) => it.key);
    const i = keys.indexOf(key);
    const j = i + dir;
    if (i === -1 || j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    const rest = state.order.filter((k) => !keys.includes(k));
    state.order = [...keys, ...rest];
    void saveState();
    layoutItems();
  }

  // ---------- 타일 (통일된 아이콘 카드) ----------
  function makeCell(key, label, iconHtml, onActivate, getTarget) {
    const cell = document.createElement("div");
    cell.className = "exd-cell";
    cell.dataset.exd = "";
    cell.dataset.key = key;
    cell.innerHTML = `
      <button type="button" class="exd-tile" title="${esc(label)}">
        <span class="exd-tile-icon">${iconMarkup(iconHtml, label)}</span>
        <span class="exd-tile-alarm" hidden>0</span>
      </button>
      <span class="exd-cell-label">${esc(label)}</span>
    `;
    const tile = cell.querySelector(".exd-tile");
    tile.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const target = getTarget?.();
      // 누르는 동안 원본을 타일 자리에 겹쳐 둔다(패널을 런처 위치 기준으로 띄우는 확장 대응)
      const inner = target ? innerButtonOf(target) || target : null;
      if (inner) anchorTo(inner, tile.getBoundingClientRect());
      const forwarded = target ? forwardPointerDown(target, e) : null;
      const onCancel = () => { document.removeEventListener("pointerup", onUp, true); if (inner) unanchor(inner, ANCHOR_HOLD_MS); };
      const onUp = (ev) => {
        document.removeEventListener("pointercancel", onCancel, true);
        if (inner) unanchor(inner, ANCHOR_HOLD_MS);
        // 원본이 포인터를 캡처해 갔으면 실제 pointerup이 원본을 거쳐 간다. 캡처가 안 된 환경(브라우저·터치에 따라 다름)에선
        // 원본이 pointerup을 못 받아 pointerup으로 여는 확장이 반응하지 않으므로, 그때만 pointerup을 복제해 보낸다.
        if (forwarded && ev.pointerId === e.pointerId && !ev.composedPath().includes(forwarded)) forwardPointerUp(forwarded, ev);
        // 원본이 포인터를 캡처해 가면 click이 타일로 오지 않으므로, 서랍 닫기는 pointerup 기준
        setTimeout(() => { if (panelOpen && !settingsView) closePanel(); }, 150);
      };
      document.addEventListener("pointerup", onUp, { once: true, capture: true });
      document.addEventListener("pointercancel", onCancel, { once: true, capture: true });
    });
    tile.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      onActivate();
    });
    return cell;
  }

  function setCellAlarm(item, count) {
    if (item.lastAlarm === count) return;
    item.lastAlarm = count;
    markDirty();
    const badge = item.cell.querySelector(".exd-tile-alarm");
    badge.textContent = String(count);
    badge.hidden = count <= 0;
  }

  // 타일을 실제로 누르는 순간, 그 포인터 이벤트를 복제해 원본 런처로 전달한다.
  // 진짜 pointerId를 쓰므로 원본 확장이 setPointerCapture를 호출하면 성공하고,
  // 이후의 실제 pointerup·click까지 자연스럽게 원본 런처로 이어진다.
  // (폴더 관리기처럼 click을 막고 pointerdown/up으로만 여는 확장 대응)
  // ---------- 클릭 중 원본을 타일 자리로 잠깐 옮기기 ----------
  // 숨긴 원본은 visibility로만 가려져 있어 크기·위치가 살아 있다. 런처 위치를 기준으로 패널을 띄우는 확장
  // (API 잔액 위젯 등)이 서랍 타일 옆에서 열리도록, 타일을 누르는 동안만 원본을 타일 자리에 겹쳐 두고
  // 클릭이 끝나면 원래 인라인 스타일로 되돌린다. 보이지 않는 요소라 화면엔 변화가 없고, 드래그형 런처들은
  // 실제로 움직였을 때만 위치를 저장하므로(폴더 관리기·다마고찌·턴 북마크·OOC·커뮤니티·잔액 위젯 확인) 저장되지 않는다.
  const ANCHOR_PROPS = ["position", "left", "top", "right", "bottom", "width", "height", "margin", "transform", "transition"];
  const ANCHOR_HOLD_MS = 600;  // pointerup 뒤 click·애니메이션 배치까지 기다리는 시간
  const ANCHOR_MAX_MS = 3000;  // pointerup이 끝내 안 오는 경우의 안전장치
  const anchored = new Map();  // el -> { saved: [[prop, value, priority]...], timer }

  function anchorTo(el, rect) {
    if (!(el instanceof HTMLElement) || !el.isConnected) return;
    let rec = anchored.get(el);
    if (!rec) {
      rec = { saved: ANCHOR_PROPS.map((p) => [p, el.style.getPropertyValue(p), el.style.getPropertyPriority(p)]), timer: null };
      anchored.set(el, rec);
    }
    clearTimeout(rec.timer);
    const set = (p, v) => el.style.setProperty(p, v, "important");
    set("position", "fixed"); set("left", `${rect.left}px`); set("top", `${rect.top}px`);
    set("right", "auto"); set("bottom", "auto");
    set("width", `${rect.width}px`); set("height", `${rect.height}px`);
    set("margin", "0"); set("transform", "none"); set("transition", "none");
    // 조상에 transform 등이 있으면 fixed의 기준점이 뷰포트가 아니다. 실제로 놓인 자리를 재어 한 번 보정한다.
    try {
      const r = el.getBoundingClientRect();
      const dx = rect.left - r.left, dy = rect.top - r.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) { set("left", `${rect.left + dx}px`); set("top", `${rect.top + dy}px`); }
    } catch {}
    rec.timer = setTimeout(() => unanchor(el), ANCHOR_MAX_MS);
  }

  function unanchor(el, delay = 0) {
    const rec = anchored.get(el);
    if (!rec) return;
    clearTimeout(rec.timer);
    if (delay > 0) { rec.timer = setTimeout(() => unanchor(el), delay); return; }
    anchored.delete(el);
    for (const [p, v, pr] of rec.saved) {
      if (v) el.style.setProperty(p, v, pr);
      else el.style.removeProperty(p);
    }
  }

  function unanchorAll() {
    for (const el of Array.from(anchored.keys())) unanchor(el);
  }

  function pointerOpts(e, buttons) {
    return {
      bubbles: true, cancelable: true, composed: true, view: window,
      button: 0, buttons, clientX: e.clientX, clientY: e.clientY,
      screenX: e.screenX, screenY: e.screenY,
    };
  }

  function forwardPointerDown(el, e) {
    if (!el) return null;
    const target = innerButtonOf(el) || el;
    try {
      const opts = pointerOpts(e, 1);
      target.dispatchEvent(new PointerEvent("pointerdown", {
        ...opts, pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary,
      }));
      target.dispatchEvent(new MouseEvent("mousedown", opts));
      return target;
    } catch { return null; }
  }

  // 원본이 실제 pointerup을 못 받았을 때만 호출된다(캡처 실패 보완). mouseup·click은 타일 click 쪽(forwardClick)이 보낸다.
  function forwardPointerUp(target, e) {
    try {
      target.dispatchEvent(new PointerEvent("pointerup", {
        ...pointerOpts(e, 0), pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary,
      }));
    } catch {}
  }

  // 분리된(detached) 요소여도 클릭 리스너는 살아 있으므로 신호를 보낼 수 있다
  function forwardClick(el) {
    if (!el) return false;
    const target = innerButtonOf(el) || el;
    try {
      target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, composed: true, view: window, button: 0 }));
      target.click();
      return true;
    } catch { return false; }
  }

  // ---------- 자동 수집 (원본은 제자리에서 숨김) ----------
  function isAutoCandidate(el) {
    if (!(el instanceof HTMLElement)) return false;
    if (isOurs(el) || el.hidden) return false;
    if (el.matches(SKIP_SELECTOR)) return false;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    // Shadow DOM 호스트: 호스트 자체는 크기가 없어도 안쪽에 떠 있는 런처가 있으면 후보
    if (el.shadowRoot) return !!shadowLauncherOf(el);
    if (cs.position !== "fixed" && cs.position !== "absolute") return false;
    if (cs.pointerEvents === "none") return false;
    const r = el.getBoundingClientRect();
    if (r.width < 14 || r.height < 14 || r.width > 170 || r.height > 170) return false;
    const clickable =
      el.matches("button,a,[role='button']") ||
      el.querySelector(":scope button, :scope a, :scope [role='button']") ||
      cs.cursor === "pointer";
    return !!clickable;
  }

  function collectAuto(el) {
    if (entries.has(el) || isOurs(el)) return;
    const sig = signatureOf(el);
    if (state.exclusions.some((x) => x.sig === sig)) return;
    markDirty();
    const label = labelOf(el);
    const iconHtml = extractIconHtml(el); // 숨기기 전에 추출
    const key = "auto:" + sig;
    const entry = { kind: "auto", key, el, sig, label, lastAlarm: -1 };
    entry.cell = makeCell(key, label, iconHtml, () => {
      setTimeout(() => closePanel(), 80);
      forwardClick(entry.el);
    }, () => entry.el);
    entry.hideEl = hideTargetOf(el);
    setHidden(entry.hideEl, true);
    itemsBox.append(entry.cell);
    entries.set(el, entry);
    pendingSince.delete(el);
    ensureOrderKey(key);
    layoutItems();
    updateBadges();
    if (settingsView) renderSettings();
  }

  function releaseAuto(entry, exclude) {
    markDirty();
    setHidden(entry.el, false);
    setHidden(entry.hideEl, false);
    unwatchShadow(entry.el);
    entry.cell.remove();
    entries.delete(entry.el);
    if (exclude) {
      if (!state.exclusions.some((x) => x.sig === entry.sig)) {
        state.exclusions.push({ sig: entry.sig, label: entry.label });
      }
      void saveState();
    }
    updateBadges();
  }

  // 직접 담은 아이콘(규칙)이 이미 맡고 있는 요소인지. 규칙이 요소 자신을 가리키거나 그 안쪽을 가리키면 참.
  // 섀도 호스트는 규칙이 안쪽 런처에 "숨김" 표식을 붙이는 순간 자동 후보 조건도 채우게 되므로,
  // 이 확인이 없으면 같은 아이콘이 직접 담은 것과 자동으로 담긴 것 두 개가 된다.
  function coveredByRule(el) {
    for (const proxy of proxies.values()) {
      const live = proxy.live;
      if (live && (live === el || el.contains(live))) return true;
    }
    return false;
  }

  // 규칙과 겹친 자동 항목을 내려놓는다. 숨김은 규칙 쪽이 계속 맡으므로 원본을 다시 보이게 하지 않는다.
  function dropAutoDuplicate(entry) {
    markDirty();
    entry.cell.remove();
    entries.delete(entry.el);
    pendingSince.delete(entry.el);
  }

  // ---------- 직접 담은 아이콘 (항상 서랍에 표시, 원본은 CSS+인라인으로 숨김) ----------
  function findLiveRuleEl(selector) {
    let found = null;
    try { found = document.querySelector(selector); } catch {}
    if (!found || isOurs(found)) return null;
    return found;
  }

  // 소유 확장이 아이콘을 새로 만들어도 즉시 숨겨지도록 CSS로도 가린다
  function updateHideStyles() {
    if (!hideStyleTag || !hideStyleTag.isConnected) {
      hideStyleTag = document.createElement("style");
      hideStyleTag.dataset.exd = "";
      document.head.append(hideStyleTag);
    }
    const css = state.rules
      // 섀도 호스트 규칙은 CSS로 호스트를 가리면 실행 화면까지 숨겨지므로 제외(인라인으로 런처만 숨김)
      .filter((r) => !findLiveRuleEl(r.selector)?.shadowRoot)
      // 인라인 숨김(setHidden)과 같은 이유로 display:none 대신 visibility를 쓴다(크기·위치 유지)
      .map((r) => `${r.selector}:not([data-exd]):not([data-exd] *){visibility:hidden !important;pointer-events:none !important;}`)
      .join("\n");
    if (hideStyleTag.textContent !== css) hideStyleTag.textContent = css; // 바뀔 때만 써서 불필요한 스타일 재계산을 피한다
  }

  function ensureProxy(rule) {
    let proxy = proxies.get(rule.selector);
    if (proxy) return proxy;
    const key = "rule:" + rule.selector;
    proxy = { kind: "rule", key, rule, lastAlarm: -1, live: null, lastLiveEl: null };
    proxy.cell = makeCell(key, rule.label || "아이콘", rule.icon || "", () => {
      // 화면에서 사라진 버튼이어도 마지막으로 봤던 요소로 클릭 신호를 보낸다
      const target = findLiveRuleEl(rule.selector) || proxy.lastLiveEl;
      if (!target) { toast("이 아이콘을 아직 한 번도 본 적이 없어요. 원래 화면에 한 번 들어갔다 와주세요.", true); return; }
      setTimeout(() => closePanel(), 80);
      if (!forwardClick(target)) toast("아이콘 실행에 실패했어요.", true);
    }, () => findLiveRuleEl(rule.selector) || proxy.lastLiveEl);
    itemsBox.append(proxy.cell);
    proxies.set(rule.selector, proxy);
    ensureOrderKey(key);
    return proxy;
  }

  function syncProxies() {
    updateHideStyles();
    let layoutDirty = false;
    for (const rule of state.rules) {
      const had = proxies.has(rule.selector);
      const proxy = ensureProxy(rule);
      if (!had) layoutDirty = true;
      const live = timed("찾기 " + rule.selector.slice(0, 40), document.body, () => findLiveRuleEl(rule.selector));
      if (proxy.live !== live) markDirty();
      proxy.live = live;
      if (live) proxy.lastLiveEl = live;
      // 소유 확장 파악: 요소가 있으면 요소 기준, 없으면 셀렉터 토큰으로 스타일시트 탐색
      // (스타일시트 훑기는 요소가 바뀌었거나 일정 시간이 지났을 때만)
      const tokens = selectorTokens(rule.selector);
      const now = Date.now();
      let sheetOwner = proxy.sheetOwner || "";
      if (live !== proxy.ownerCheckedEl || now - (proxy.ownerCheckedAt || 0) >= OWNER_MS) {
        sheetOwner = live ? timed("주인 확장 찾기", live, () => ownerExtIdFor(live)) : ownerExtIdForTokens(tokens);
        proxy.sheetOwner = sheetOwner;
        proxy.ownerCheckedEl = live;
        proxy.ownerCheckedAt = now;
      }
      if (sheetOwner && rule.ownerId !== sheetOwner) {
        rule.ownerId = sheetOwner;
        rule.ownerName = enabledExts?.get(sheetOwner) || rule.ownerName || "";
        void saveState();
      }
      if (rule.ownerId && !rule.ownerName && enabledExts?.has(rule.ownerId)) {
        rule.ownerName = enabledExts.get(rule.ownerId);
        void saveState();
      }
      // 요소도 없고 어떤 활성 확장의 스타일시트에도 흔적이 없으면
      // 소유 확장이 애드온에서 삭제/비활성화된 것으로 판단해 그리드에서 숨긴다
      const removedFromAddons = !live && tokens.length > 0 && !sheetOwner && now - bootAt > 8000;
      if (proxy.removedFromAddons !== removedFromAddons) markDirty();
      proxy.removedFromAddons = removedFromAddons;
      proxy.cell.classList.toggle("is-away", removedFromAddons);
      if (live) {
        if (!proxy.hideEl || !proxy.hideEl.isConnected) proxy.hideEl = hideTargetOf(live);
        setHidden(proxy.hideEl, true);
        watchShadow(live);
        if (!rule.icon) {
          const iconHtml = extractIconHtml(live);
          if (iconHtml) {
            rule.icon = iconHtml;
            proxy.cell.querySelector(".exd-tile-icon").innerHTML = iconMarkup(iconHtml, rule.label);
            void saveState();
          }
        }
        if (alarmPass) setCellAlarm(proxy, timed("알람 세기", live, () => alarmCountOf(live)));
      } else {
        setCellAlarm(proxy, 0);
      }
    }
    // 규칙이 삭제된 프록시 정리
    for (const [selector, proxy] of Array.from(proxies.entries())) {
      if (!state.rules.some((r) => r.selector === selector)) {
        markDirty();
        const live = findLiveRuleEl(selector);
        if (live) setHidden(live, false);
        setHidden(proxy.hideEl, false);
        unwatchShadow(live);
        unwatchShadow(proxy.lastLiveEl);
        proxy.cell.remove();
        proxies.delete(selector);
        layoutDirty = true;
      }
    }
    if (layoutDirty) layoutItems();
  }

  function removeProxy(selector, deleteRule) {
    markDirty();
    const proxy = proxies.get(selector);
    const live = findLiveRuleEl(selector);
    if (live) setHidden(live, false);
    setHidden(proxy?.hideEl, false);
    unwatchShadow(live);
    unwatchShadow(proxy?.lastLiveEl);
    proxy?.cell.remove();
    proxies.delete(selector);
    if (deleteRule) {
      state.rules = state.rules.filter((r) => r.selector !== selector);
      void saveState();
    }
    updateHideStyles();
    updateBadges();
  }

  function releaseAll() {
    for (const entry of Array.from(entries.values())) releaseAuto(entry, false);
    for (const selector of Array.from(proxies.keys())) removeProxy(selector, false);
  }

  // ---------- 스캔 주기 조절 ----------
  // 채팅 앱 특성상 새로 담길 런처는 확장 설치·화면 이동 때나 생긴다. 변화가 없는 스캔이 이어지면 간격을
  // 1.2초 → 2.4 → 4.8 → 6초로 늘려 쉬고, 화면이 바뀌는 신호(DOM 감시자·탭 복귀·창 크기 변화·서랍 열기)가
  // 오면 즉시 활동 간격으로 돌아온다. 탭이 보이지 않는 동안은 아예 쉰다.
  let scanTimer = null, scanDelay = SCAN_MS, quietScans = 0, scanDirty = false;
  let lastScanAt = 0, scanDueAt = 0, lastAlarmAt = 0, alarmPass = true;
  const debugStats = (() => { try { return localStorage.getItem("exd-debug") === "1"; } catch { return false; } })();
  function markDirty() { scanDirty = true; }
  // 인앱 브라우저처럼 document.hidden이 항상 true인 환경에서 테스트할 때는 localStorage exd-always-scan=1
  function alwaysScan() { try { return localStorage.getItem("exd-always-scan") === "1"; } catch { return false; } }
  let scanSeq = 0; // 예약을 새로 하거나 정리하면 늘어나서, 그림 그리기를 기다리던 지난 예약은 돌지 않는다
  function scheduleScan(delay) {
    clearTimeout(scanTimer);
    scanTimer = null;
    scanSeq++;
    if (document.hidden && !alwaysScan()) return; // visibilitychange에서 다시 깨운다
    scanDueAt = Date.now() + delay;
    const seq = scanSeq;
    scanTimer = setTimeout(() => scanAfterPaint(seq), delay);
  }
  // MARINARA FRAME: 스캔은 요소의 위치·크기·스타일을 많이 읽는다(offsetParent, getBoundingClientRect, getComputedStyle).
  // 화면이 바뀌어 배치 계산이 밀려 있을 때 읽으면, 그 자리에서 문서 전체 배치를 다시 계산하느라 한 번에 0.5초씩 걸렸다
  // (진단: 「앵커」 단계 약 500ms). 화면을 한 번 그린 직후에 돌리면 배치가 이미 끝나 있어서 읽기가 거의 공짜다.
  function scanAfterPaint(seq) {
    if (typeof requestAnimationFrame !== "function") { scan(); return; }
    requestAnimationFrame(() => {
      if (seq !== scanSeq) return;
      scanTimer = setTimeout(() => { if (seq === scanSeq) scan(); }, 0);
    });
  }
  // 화면 변화 신호용. 스트리밍처럼 변화가 쉴 새 없이 올 때도 스캔은 SCAN_MS(1.2초)에 한 번을 넘지 않는다.
  function wake(delay = 300, minGap = SCAN_MS) {
    quietScans = 0;
    scanDelay = SCAN_MS;
    const now = Date.now();
    const due = Math.max(now + delay, lastScanAt + minGap);
    if (scanTimer && scanDueAt <= due) return; // 이미 그보다 빨리 돌 예정
    scheduleScan(Math.max(0, due - now));
  }
  // 사용자 동작용(서랍 열기·설정 변경·탭 복귀): 간격 제한 없이 바로
  function wakeNow() { wake(0, 0); }

  // ---------- 주기 스캔 ----------
  // MARINARA FRAME: 느려짐 진단(localStorage mf-perf=1)이 켜져 있으면 스캔의 단계별 시간과, 오래 걸린 요소를 콘솔에 남긴다.
  const perfOn = (() => { try { return localStorage.getItem("mf-perf") === "1"; } catch { return false; } })();
  let lapAt = 0, laps = null;
  function lap(name) {
    if (!laps) return;
    const t = performance.now();
    const ms = Math.round(t - lapAt);
    if (ms >= 5) laps.push(`${name} ${ms}ms`);
    lapAt = t;
  }
  function timed(name, el, fn) {
    if (!laps) return fn();
    const t = performance.now();
    const out = fn();
    const ms = Math.round(performance.now() - t);
    if (ms >= 10) laps.push(`  └ ${name} ${ms}ms ← ${signatureOf(el).slice(0, 60)}`);
    return out;
  }
  function scan() {
    const t0 = debugStats || perfOn ? performance.now() : 0;
    if (perfOn) { laps = []; lapAt = t0; }
    try {
      const now = Date.now();
      lastScanAt = now;
      alarmPass = panelOpen || now - lastAlarmAt >= ALARM_MS;
      if (alarmPass) lastAlarmAt = now;

      ensureAnchors();
      void refreshEnabledExts(false);
      lap("앵커");

      // 소유 확장이 비활성화되어 사라진 자동 항목 정리
      for (const [el, entry] of Array.from(entries.entries())) {
        if (!el.isConnected) {
          markDirty();
          entry.cell.remove();
          entries.delete(el);
          unwatchShadow(el);
        }
      }

      syncProxies();
      lap("직접 담은 아이콘");

      // 직접 담은 아이콘과 같은 요소가 자동으로도 담겨 있으면 자동 쪽을 내려놓는다(예전 판에서 생긴 중복 정리 포함)
      let droppedDuplicate = false;
      for (const [el, entry] of Array.from(entries.entries())) {
        if (coveredByRule(el)) { dropAutoDuplicate(entry); droppedDuplicate = true; }
      }
      if (droppedDuplicate) layoutItems();

      if (state.autoCollect) {
        for (const el of Array.from(document.body.children)) {
          if (entries.has(el)) continue;
          if (coveredByRule(el)) { pendingSince.delete(el); continue; } // 직접 담은 아이콘이 이미 맡고 있다
          if (!timed("후보 검사", el, () => isAutoCandidate(el))) { pendingSince.delete(el); continue; }
          const first = pendingSince.get(el);
          if (!first) { pendingSince.set(el, now); markDirty(); continue; } // 후보가 생겼으니 활동 간격 유지
          if (now - first >= PENDING_MS) collectAuto(el);
        }
        for (const el of Array.from(pendingSince.keys())) {
          if (!el.isConnected) pendingSince.delete(el);
        }
      }
      lap("자동 수집");

      for (const entry of entries.values()) {
        if (entry.el.isConnected) {
          // 소유 확장이 런처를 새로 그렸으면 숨길 대상을 다시 찾아 숨긴다
          if (!entry.hideEl || !entry.hideEl.isConnected) entry.hideEl = hideTargetOf(entry.el);
          setHidden(entry.hideEl, true);
          watchShadow(entry.el);
        }
        if (alarmPass) setCellAlarm(entry, timed("알람 세기", entry.el, () => alarmCountOf(entry.el)));
      }
      lap("담긴 아이콘·알람");
      updateBadges();
    } catch (err) {
      console.warn("[확장 서랍] scan error:", err);
    } finally {
      if (scanDirty) { quietScans = 0; scanDelay = SCAN_MS; }
      else if (++quietScans >= QUIET_STEPS) { quietScans = 0; scanDelay = Math.min(SCAN_MAX_MS, scanDelay * 2); }
      scanDirty = false;
      if (laps) {
        const total = Math.round(performance.now() - t0);
        if (total >= 50) {
          window.__exdScanPhases = { at: new Date().toLocaleTimeString("ko-KR"), total, laps };
          console.warn(`[MF perf] 확장 서랍 스캔 ${total}ms\n` + laps.join("\n"));
        }
        laps = null;
      }
      if (debugStats) {
        const s = (window.__exdScanStats ||= { count: 0, totalMs: 0, maxMs: 0 });
        const dt = performance.now() - t0;
        s.count++; s.totalMs += dt; s.maxMs = Math.max(s.maxMs, dt); s.lastMs = dt; s.lastDelay = scanDelay; s.alarmPass = alarmPass;
      }
      scheduleScan(scanDelay);
    }
  }

  // ---------- 앵커 (상단 바 버튼 / 플로팅 버튼) ----------
  // 채팅방 툴바의 ⋯(더 보기) 버튼: 모바일 확장이 채팅방에서 상단 바를 숨길 때의 대체 자리
  // MARINARA FRAME: 「offsetParent !== null」과 같은 뜻을 배치 계산 없이 판단한다.
  // offsetParent는 읽을 때마다 문서 전체 배치를 끝내야 해서 이 화면에서 한 번에 0.2~0.5초가 걸렸다(진단 「앵커」 단계, 거의 전부 강제 계산).
  // checkVisibility는 스타일만 보면 되고, offsetParent는 position: fixed 요소에서 늘 null이므로 그것도 똑같이 따른다.
  function laidOut(el) {
    if (!el || !el.isConnected) return false;
    if (typeof el.checkVisibility !== "function") return el.offsetParent !== null;
    if (!el.checkVisibility()) return false;
    try { return getComputedStyle(el).position !== "fixed"; } catch { return el.offsetParent !== null; }
  }

  function findChatMoreButton() {
    let candidates = [];
    try { candidates = Array.from(document.querySelectorAll('button[aria-haspopup="menu"]')); } catch { return null; }
    for (const btn of candidates) {
      if (isOurs(btn) || !laidOut(btn)) continue;
      if (btn.querySelector("svg.lucide-ellipsis, svg.lucide-more-horizontal") || btn.getAttribute("aria-label") === "More options") return btn;
    }
    return null;
  }

  // ⋯ 버튼의 클래스 중 "열림/활성" 상태 표시용만 빼고 기본 모양 클래스를 가져온다
  function nativeToolbarClasses(model) {
    return String(model?.className || "")
      .split(/\s+/)
      .filter((c) => c && !/--open|--active|-active\)\]/.test(c) && !(/-hover\)\]$/.test(c) && !c.startsWith("hover:")))
      .join(" ");
  }

  function ensureAnchors() {
    if (state.mode === "topbar") {
      if (fab) fab.style.display = "none";
      if (!topbarBtn) {
        topbarBtn = document.createElement("button");
        topbarBtn.type = "button";
        topbarBtn.className = "exd-topbar-btn";
        topbarBtn.dataset.exd = "";
        topbarBtn.title = "확장 서랍";
        topbarBtn.setAttribute("aria-label", "확장 서랍 열기");
        topbarBtn.innerHTML = `${SVG_DRAWER}<i class="exd-badge" hidden>0</i>`;
        topbarBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePanel(); });
      }
      // PC 환경(MARINARA FRAME 하단 작업표시줄 표시 중)에서는 알림 종(.mf-bell) 바로 옆에 배치한다
      const mfTaskbar = document.querySelector(".mf-taskbar");
      const mfTaskbarVisible = !!(mfTaskbar?.isConnected && laidOut(mfTaskbar));
      if (mfTaskbarVisible) {
        const nextClass = "exd-topbar-btn is-mf-taskbar";
        if (topbarBtn.className !== nextClass) { topbarBtn.className = nextClass; markDirty(); }
        const mfBell = mfTaskbar.querySelector(".mf-bell");
        if (mfBell) {
          if (topbarBtn.previousElementSibling !== mfBell) { mfBell.after(topbarBtn); markDirty(); }
        } else if (topbarBtn.parentElement !== mfTaskbar) {
          mfTaskbar.append(topbarBtn); markDirty();
        }
      } else {
        // 모바일 확장의 ∨(상단 도구 펼치기)가 있으면 그 바로 뒤에 둔다: [∨][서랍]
        const mobileChevron = document.getElementById("marinara-mobile-actions-button");
        // 기본: 메인 컨트롤(채팅·홈 버튼 그룹) 끝에 넣는다; 없으면 오른쪽 패널 메뉴로 폴백
        const nav = document.querySelector(".mari-topbar-left-controls") || document.querySelector('nav[data-tour="panel-buttons"]');
        const mobileDock = !!(mobileChevron?.isConnected && laidOut(mobileChevron));
        // 상단 바 자체가 숨겨진 경우(모바일 확장의 채팅방 전체화면): 채팅 툴바의 ⋯ 왼쪽에 둔다
        const header = document.querySelector('header[data-component="TopBar"]');
        const topbarVisible = !!header && laidOut(header);
        const chatMore = topbarVisible ? null : findChatMoreButton();
        // 버튼 클래스는 한 곳에서 조립한다. ⋯ 옆에 설 때는 ⋯의 네이티브 클래스(배경·테두리·크기)를
        // 그대로 빌려 어떤 테마에서도 같은 모양이 되게 하고, 그 외엔 서랍 기본 스타일만 쓴다.
        const nextClass = [
          "exd-topbar-btn",
          chatMore ? "is-chat-dock" : "",
          !chatMore && mobileDock ? "is-mobile-dock" : "", // 모바일 확장 옆에 설 때만 버튼을 조금 키운다
          chatMore ? nativeToolbarClasses(chatMore) : "",
        ].filter(Boolean).join(" ");
        if (topbarBtn.className !== nextClass) { topbarBtn.className = nextClass; markDirty(); }
        if (chatMore) {
          // 익명 커뮤니티 등 다른 확장도 "⋯ 바로 왼쪽"을 고집하므로, 서랍은 바로 옆자리를 고집하지 않고
          // "같은 줄에서 ⋯보다 앞"이기만 하면 그대로 둔다(자리 싸움·깜빡임 방지)
          const wrapper = chatMore.parentElement || chatMore;
          const parent = wrapper.parentElement;
          const placedBefore = !!parent && topbarBtn.parentElement === parent &&
            !!(topbarBtn.compareDocumentPosition(wrapper) & Node.DOCUMENT_POSITION_FOLLOWING);
          if (!placedBefore) { wrapper.before(topbarBtn); markDirty(); }
        } else if (mobileDock) {
          if (topbarBtn.previousElementSibling !== mobileChevron) { mobileChevron.after(topbarBtn); markDirty(); }
        } else if (topbarVisible && nav) {
          if (!topbarBtn.isConnected || nav.lastElementChild !== topbarBtn) { nav.append(topbarBtn); markDirty(); }
        } else if (fab) {
          fab.style.display = "";
          positionFab();
        }
      }
    } else {
      if (topbarBtn?.isConnected) topbarBtn.remove();
      if (fab) { fab.style.display = ""; positionFab(); }
    }
  }

  function dockSide() {
    const EDGE = 36;
    const px = state.floatPos.x * window.innerWidth;
    const py = state.floatPos.y * window.innerHeight;
    const d = { left: px, right: window.innerWidth - px, top: py, bottom: window.innerHeight - py };
    const min = Math.min(d.left, d.right, d.top, d.bottom);
    if (min > EDGE) return null;
    if (min === d.left) return "left";
    if (min === d.right) return "right";
    if (min === d.top) return "top";
    return "bottom";
  }

  // MARINARA FRAME: 스캔마다 불리므로, 위치·화면 크기·붙은 쪽이 그대로면 크기를 다시 재지(offsetWidth = 강제 배치 계산) 않는다.
  let fabPlacedKey = "";
  function positionFab() {
    if (!fab) return;
    const dock = dockSide();
    const placeKey = [state.floatPos.x, state.floatPos.y, window.innerWidth, window.innerHeight, dock, fab.style.display].join("|");
    if (placeKey === fabPlacedKey && fab.style.left) return;
    for (const side of ["left", "right", "top", "bottom"]) {
      fab.classList.toggle("exd-dock-" + side, dock === side);
    }
    const w = fab.offsetWidth || 46;
    const h = fab.offsetHeight || 46;
    fabPlacedKey = w && h ? placeKey : "";
    const px = state.floatPos.x * window.innerWidth;
    const py = state.floatPos.y * window.innerHeight;
    let left, top;
    if (dock === "left") { left = 0; top = py - h / 2; }
    else if (dock === "right") { left = window.innerWidth - w; top = py - h / 2; }
    else if (dock === "top") { top = 0; left = px - w / 2; }
    else if (dock === "bottom") { top = window.innerHeight - h; left = px - w / 2; }
    else { left = px - w / 2; top = py - h / 2; }
    left = Math.min(window.innerWidth - w, Math.max(0, left));
    top = Math.min(window.innerHeight - h, Math.max(0, top));
    fab.style.left = `${Math.round(left)}px`;
    fab.style.top = `${Math.round(top)}px`;
  }

  function installFab() {
    fab = document.createElement("button");
    fab.type = "button";
    fab.className = "exd-fab";
    fab.dataset.exd = "";
    fab.title = "확장 서랍 (드래그로 이동)";
    fab.setAttribute("aria-label", "확장 서랍 열기");
    fab.innerHTML = `<span class="exd-fab-icon">${SVG_DRAWER}</span><i class="exd-badge" hidden>0</i>`;
    fab.style.display = "none";
    document.body.append(fab);
    positionFab();

    let startX = 0, startY = 0, startPos = null;
    fab.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      dragMoved = false;
      startX = e.clientX; startY = e.clientY;
      startPos = { ...state.floatPos };
      fab.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        if (!dragMoved && Math.hypot(dx, dy) < 5) return;
        dragMoved = true;
        state.floatPos = {
          x: Math.min(1, Math.max(0, startPos.x + dx / window.innerWidth)),
          y: Math.min(1, Math.max(0, startPos.y + dy / window.innerHeight)),
        };
        positionFab();
        if (panelOpen) positionPanel();
      };
      const up = () => {
        fab.removeEventListener("pointermove", move);
        fab.removeEventListener("pointerup", up);
        fab.removeEventListener("pointercancel", up);
        if (dragMoved) void saveState();
      };
      fab.addEventListener("pointermove", move);
      fab.addEventListener("pointerup", up);
      fab.addEventListener("pointercancel", up);
    });
    fab.addEventListener("click", (e) => {
      e.stopPropagation();
      if (dragMoved) { dragMoved = false; return; }
      togglePanel();
    });
    window.addEventListener("resize", positionFab);
    cleanupFns.push(() => window.removeEventListener("resize", positionFab));
  }

  // ---------- 배지: 담긴 확장들의 알람 합계 ----------
  function updateBadges() {
    let alarms = 0;
    for (const entry of entries.values()) alarms += Math.max(0, entry.lastAlarm || 0);
    for (const proxy of proxies.values()) alarms += Math.max(0, proxy.lastAlarm || 0);
    alarms = Math.min(alarms, 999);
    for (const btn of [fab, topbarBtn]) {
      const badge = btn?.querySelector(".exd-badge");
      if (!badge) continue;
      // 같은 글자라도 다시 쓰면 글자 노드가 새로 끼워져 화면 전체 스타일 재계산을 부를 수 있다 → 바뀔 때만 쓴다
      const text = String(alarms);
      if (badge.textContent !== text) badge.textContent = text;
      const hide = alarms === 0;
      if (badge.hidden !== hide) badge.hidden = hide;
    }
    if (emptyMsg) {
      const hideEmpty = settingsView || entries.size + proxies.size !== 0;
      if (emptyMsg.hidden !== hideEmpty) emptyMsg.hidden = hideEmpty;
    }
  }

  // ---------- 패널 ----------
  function installPanel() {
    panel = document.createElement("div");
    panel.id = PANEL_ID;
    panel.dataset.exd = "";
    panel.hidden = true;
    panel.innerHTML = `
      <header class="exd-head">
        <button type="button" class="exd-icon-btn exd-head-back" title="아이콘 목록으로" hidden>${SVG_BACK}</button>
        <strong class="exd-head-title">확장 서랍</strong>
        <span class="exd-head-spacer"></span>
        <button type="button" class="exd-icon-btn exd-head-pick" title="직접 담기">${SVG_PLUS}</button>
        <button type="button" class="exd-icon-btn exd-head-gear" title="설정">${SVG_GEAR}</button>
      </header>
      <div class="exd-items"></div>
      <p class="exd-empty">아직 담긴 아이콘이 없어요.<br>화면 고정 아이콘은 자동으로 담기고,<br>+ 버튼으로 직접 담을 수도 있어요.</p>
      <div class="exd-settings" hidden></div>
    `;
    document.body.append(panel);
    itemsBox = panel.querySelector(".exd-items");
    settingsBox = panel.querySelector(".exd-settings");
    emptyMsg = panel.querySelector(".exd-empty");

    panel.querySelector(".exd-head-gear").addEventListener("click", () => setSettingsView(!settingsView));
    panel.querySelector(".exd-head-back").addEventListener("click", () => setSettingsView(false));
    panel.querySelector(".exd-head-pick").addEventListener("click", () => startPickMode());

    document.addEventListener("pointerdown", onOutsidePointer, true);
    cleanupFns.push(() => document.removeEventListener("pointerdown", onOutsidePointer, true));
    document.addEventListener("keydown", onKeydown);
    cleanupFns.push(() => document.removeEventListener("keydown", onKeydown));
    const onGoHome = () => { if (pickMode) stopPickMode(); if (panelOpen) closePanel(); };
    document.addEventListener("mf:go-home", onGoHome);
    cleanupFns.push(() => document.removeEventListener("mf:go-home", onGoHome));
  }

  function onOutsidePointer(e) {
    if (!e.isTrusted) return; // 우리가 복제해 보낸 포인터 신호를 바깥 클릭으로 오인하지 않기
    if (pickMode || !panelOpen) return;
    const t = e.target;
    if (panel.contains(t)) return;
    if (fab?.contains(t) || topbarBtn?.contains(t)) return;
    closePanel();
  }

  function onKeydown(e) {
    if (e.key !== "Escape") return;
    if (pickMode) { stopPickMode(); return; }
    if (panelOpen) closePanel();
  }

  function setSettingsView(on) {
    settingsView = !!on;
    itemsBox.hidden = settingsView;
    emptyMsg.hidden = settingsView || entries.size + proxies.size !== 0;
    settingsBox.hidden = !settingsView;
    panel.querySelector(".exd-head-back").hidden = !settingsView;
    panel.querySelector(".exd-head-title").textContent = settingsView ? "서랍 설정" : "확장 서랍";
    if (settingsView) renderSettings();
    if (panelOpen) requestAnimationFrame(positionPanel);
  }

  function positionPanel() {
    const margin = 10;
    const pw = Math.min(300, window.innerWidth - 16);
    panel.style.width = `${pw}px`;
    let anchor = state.mode === "topbar" && topbarBtn?.isConnected ? topbarBtn : fab;
    if (!anchor || !anchor.isConnected) anchor = topbarBtn?.isConnected ? topbarBtn : fab;
    const r = anchor.getBoundingClientRect();
    const ph = panel.offsetHeight || 220;
    let top = r.bottom + margin;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - margin - ph);
    let left = r.right - pw;
    if (left < 8) left = Math.min(window.innerWidth - pw - 8, Math.max(8, r.left));
    panel.style.top = `${Math.round(top)}px`;
    panel.style.left = `${Math.round(left)}px`;
  }

  function togglePanel() { panelOpen ? closePanel() : openPanel(); }

  function openPanel() {
    panelOpen = true;
    panel.hidden = false;
    wakeNow(); // 열 때는 배지·상태를 바로 갱신
    setSettingsView(false);
    layoutItems();
    panel.classList.remove("is-anim");
    void panel.offsetWidth;
    panel.classList.add("is-anim");
    positionPanel();
    requestAnimationFrame(positionPanel);
  }

  function closePanel() {
    panelOpen = false;
    panel.hidden = true;
  }

  // ---------- 설정 화면 ----------
  function renderSettings() {
    const items = displayItems();
    const itemRows = items.map((item, i) => {
      const label = item.kind === "auto" ? item.label : (item.rule.label || item.rule.selector);
      const tag = item.kind === "auto" ? "자동" : "직접";
      const removed = item.kind === "rule" && item.removedFromAddons;
      return `<div class="exd-row">
        <span class="exd-row-tag is-${item.kind}">${tag}</span>
        <span class="exd-row-name">${esc(label)}${removed ? ` <em class="exd-row-away">애드온에 없음</em>` : ""}</span>
        <span class="exd-row-actions">
          <button type="button" class="exd-mini" data-exd-up="${i}" title="위로" ${i === 0 ? "disabled" : ""}>${SVG_UP}</button>
          <button type="button" class="exd-mini" data-exd-down="${i}" title="아래로" ${i === items.length - 1 ? "disabled" : ""}>${SVG_DOWN}</button>
          <button type="button" class="exd-mini" data-exd-remove="${i}" title="서랍에서 빼기">${SVG_MINUS}</button>
        </span>
      </div>`;
    }).join("");
    // 예전 데이터에 이름이 없으면 시그니처에서 사람이 읽을 만한 부분을 추출
    const prettySig = (sig) => {
      const at = sig.indexOf("@");
      if (at !== -1 && at < sig.length - 1) return sig.slice(at + 1);
      return sig.replace(/^#/, "").replace(/^[a-z]+\./, "");
    };
    const exclusionRows = state.exclusions.map((x, i) =>
      `<div class="exd-row"><span class="exd-row-name">${esc(x.label || prettySig(x.sig))}</span><button type="button" class="exd-mini exd-mini-text" data-exd-restore="${i}">다시 담기</button></div>`).join("");
    settingsBox.innerHTML = `
      <section>
        <h4>서랍 위치</h4>
        <div class="exd-choice-row">
          <label class="exd-choice"><input type="radio" name="exd-mode" value="topbar" ${state.mode === "topbar" ? "checked" : ""}> 상단 메뉴</label>
          <label class="exd-choice"><input type="radio" name="exd-mode" value="floating" ${state.mode === "floating" ? "checked" : ""}> 아이콘 띄우기 <span class="exd-note-inline">이동 가능</span></label>
        </div>
      </section>
      <section>
        <h4>수집</h4>
        <label class="exd-choice"><input type="checkbox" data-exd-auto ${state.autoCollect ? "checked" : ""}> 화면 고정 아이콘 자동으로 담기</label>
        <p class="exd-note-sub">홈 화면 아이콘 등 나머지는 직접 담기로 추가가능</p>
        <button type="button" class="exd-btn" data-exd-pick>직접 담기</button>
      </section>
      <section>
        <h4>담긴 아이콘 <span class="exd-count">${items.length}</span></h4>
        ${itemRows || `<p class="exd-note">비어 있어요.</p>`}
      </section>
      ${state.exclusions.length ? `<section><h4>제외한 아이콘</h4>${exclusionRows}</section>` : ""}
    `;
    settingsBox.querySelectorAll("input[name='exd-mode']").forEach((input) => {
      input.addEventListener("change", () => {
        state.mode = input.value === "floating" ? "floating" : "topbar";
        void saveState();
        ensureAnchors();
        if (panelOpen) positionPanel();
      });
    });
    settingsBox.querySelector("[data-exd-auto]").addEventListener("change", (e) => {
      state.autoCollect = !!e.target.checked;
      void saveState();
      wakeNow();
    });
    settingsBox.querySelector("[data-exd-pick]").addEventListener("click", () => startPickMode());
    settingsBox.querySelectorAll("[data-exd-up]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = displayItems()[Number(btn.dataset.exdUp)];
        if (item) { moveItem(item.key, -1); renderSettings(); }
      });
    });
    settingsBox.querySelectorAll("[data-exd-down]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = displayItems()[Number(btn.dataset.exdDown)];
        if (item) { moveItem(item.key, 1); renderSettings(); }
      });
    });
    settingsBox.querySelectorAll("[data-exd-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = displayItems()[Number(btn.dataset.exdRemove)];
        if (!item) return;
        if (item.kind === "auto") { releaseAuto(item, true); toast(`"${item.label}"을(를) 원래 자리로 되돌렸어요.`); }
        else { removeProxy(item.rule.selector, true); toast(`"${item.rule.label || "아이콘"}"을(를) 원래 자리로 되돌렸어요.`); }
        renderSettings();
      });
    });
    settingsBox.querySelectorAll("[data-exd-restore]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.exclusions.splice(Number(btn.dataset.exdRestore), 1);
        void saveState();
        wakeNow();
        renderSettings();
        toast("다음 스캔부터 다시 자동으로 담아요.");
      });
    });
  }

  // ---------- 직접 담기 (픽 모드) ----------
  function pickRootFrom(target) {
    let el = target instanceof Element ? target : null;
    if (!el || isOurs(el)) return null;
    let cur = el.closest("button,a,[role='button']") || el;
    if (isOurs(cur)) return null;
    while (cur.parentElement && cur.parentElement !== document.body) {
      const p = cur.parentElement;
      if (p.id === "root" || p === document.documentElement) break;
      const r = p.getBoundingClientRect();
      if (r.width > 200 || r.height > 200) break;
      // 버튼이 여럿 들어 있는 상자(툴바 등)까지 올라가면 그 상자 전체를 숨기게 되므로 여기서 멈춘다
      if (p.querySelectorAll("button, a, [role='button']").length > 1) break;
      cur = p;
    }
    const r = cur.getBoundingClientRect();
    if (r.width > 220 || r.height > 220) return null;
    return cur;
  }

  function selectorFor(el) {
    if (el.id) return "#" + CSS.escape(el.id);
    const parts = [el.tagName.toLowerCase()];
    const cls = Array.from(el.classList).slice(0, 2);
    for (const c of cls) parts.push("." + CSS.escape(c));
    const label = el.getAttribute("aria-label");
    if (label) return `${parts.join("")}[aria-label="${CSS.escape(label)}"]`;
    return parts.join("");
  }

  function startPickMode() {
    if (pickMode) return;
    pickMode = true;
    closePanel();
    pickHint = document.createElement("div");
    pickHint.className = "exd-pick-hint";
    pickHint.dataset.exd = "";
    pickHint.textContent = "담고 싶은 아이콘을 클릭하세요 · Esc 취소";
    document.body.append(pickHint);
    pickHighlight = document.createElement("div");
    pickHighlight.className = "exd-pick-highlight";
    pickHighlight.dataset.exd = "";
    document.body.append(pickHighlight);
    document.addEventListener("mousemove", onPickMove, true);
    document.addEventListener("click", onPickClick, true);
  }

  function stopPickMode() {
    pickMode = false;
    pickHint?.remove(); pickHint = null;
    pickHighlight?.remove(); pickHighlight = null;
    document.removeEventListener("mousemove", onPickMove, true);
    document.removeEventListener("click", onPickClick, true);
  }

  function onPickMove(e) {
    const root = pickRootFrom(e.target);
    if (!root) { pickHighlight.style.display = "none"; return; }
    const r = root.getBoundingClientRect();
    pickHighlight.style.display = "";
    pickHighlight.style.top = `${r.top - 3}px`;
    pickHighlight.style.left = `${r.left - 3}px`;
    pickHighlight.style.width = `${r.width + 6}px`;
    pickHighlight.style.height = `${r.height + 6}px`;
  }

  function onPickClick(e) {
    e.preventDefault();
    e.stopPropagation();
    const root = pickRootFrom(e.target);
    stopPickMode();
    if (!root) { toast("담을 수 있는 아이콘이 아니에요.", true); return; }
    if (entries.has(root) || root.closest("[data-exd]")) { toast("이미 서랍에 담겨 있는 아이콘이에요.", true); return; }
    const selector = selectorFor(root);
    let resolved = null;
    try { resolved = document.querySelector(selector); } catch {}
    if (resolved !== root) { toast("이 아이콘은 고유하게 식별할 수 없어 담지 못했어요.", true); return; }
    const label = labelOf(root);
    const sig = signatureOf(root);
    state.exclusions = state.exclusions.filter((x) => x.sig !== sig);
    if (!state.rules.some((rl) => rl.selector === selector)) {
      const ownerId = ownerExtIdFor(root);
      state.rules.push({
        selector, label, icon: extractIconHtml(root),
        ownerId, ownerName: (ownerId && enabledExts?.get(ownerId)) || "",
      });
    }
    void saveState();
    syncProxies();
    updateBadges();
    toast(`"${label}"을(를) 서랍에 담았어요.`);
    openPanel();
  }

  // ---------- 시작/정리 ----------
  function start() {
    installFab();
    installPanel();
    ensureAnchors();
    // 화면 어디든 요소가 생기거나 사라지면(새 런처·화면 이동·앱 재렌더) 깨운다. 우리 자신이 만든 변화는 무시.
    const isOurRecord = (rec) => {
      if (rec.target instanceof Element && rec.target.closest("[data-exd]")) return true;
      const nodes = [...rec.addedNodes, ...rec.removedNodes];
      return nodes.length > 0 && nodes.every((n) => n instanceof Element && n.matches("[data-exd]"));
    };
    const onBodyChange = (records) => {
      if (records.every(isOurRecord)) return;
      wake(300);
    };
    // MARINARA FRAME: 공용 감시자(bodyHub)가 있으면 그걸 쓰고, 없으면 원래대로 따로 감시한다. (업스트림 재병합 시 이 부분만 확인)
    if (typeof bodyHub !== "undefined") bodyUnsub = bodyHub.subscribe(onBodyChange, { childList: true, scope: "root", ignoreMessages: true });
    else {
      bodyObserver = new MutationObserver(onBodyChange);
      bodyObserver.observe(document.documentElement, { childList: true, subtree: true });
    }
    // 모바일 확장이 채팅방 전체화면을 켜고 끌 때처럼 body 클래스만 바뀌는 경우(상단 바 숨김 → 서랍 자리 이동)
    bodyAttrObserver = new MutationObserver(() => wake(300));
    bodyAttrObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    const onVisibility = () => { if (document.hidden && !alwaysScan()) scheduleScan(0); else wakeNow(); }; // 숨김이면 scheduleScan이 타이머만 지운다
    const onResize = () => wake(300);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onVisibility);
    window.addEventListener("resize", onResize);
    cleanupFns.push(() => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onVisibility);
      window.removeEventListener("resize", onResize);
    });
    scan();
  }

  function cleanup() {
    stopPickMode();
    clearTimeout(scanTimer);
    scanTimer = null;
    scanSeq++;
    bodyObserver?.disconnect();
    bodyUnsub?.();
    bodyUnsub = null;
    bodyAttrObserver?.disconnect();
    unanchorAll();
    releaseAll();
    for (const host of Array.from(shadowObservers.keys())) unwatchShadow(host);
    for (const fn of cleanupFns.splice(0)) { try { fn(); } catch {} }
    fab?.remove(); topbarBtn?.remove(); panel?.remove();
    hideStyleTag?.remove();
    document.querySelector(".exd-toast")?.remove();
  }

  if (typeof cleanups !== "undefined" && Array.isArray(cleanups)) {
    cleanups.push(cleanup);
  } else {
    try {
      if (typeof marinara !== "undefined" && typeof marinara?.onCleanup === "function") marinara.onCleanup(cleanup);
    } catch {}
  }

  const boot = () => { void loadState().then(start); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();

// ──────────────────────────────────────────────
// 대화 발췌 (발췌 스튜디오 확장 v1.0.3 통합 모듈)
// 대화에서 글을 드래그하면 「발췌하기」 버튼이 뜨고, 누르면 꾸미기 창이 열려 PNG로 저장한다.
// FRAME에서 고친 곳: mf-ui 클래스, 버튼·창 이름, 버튼 폭(fw), 창 종이색, CJK_RE(PNG 이모지 깨짐). 색은 extension.css의 「대화 발췌」 구역.
// ──────────────────────────────────────────────
(() => {
  "use strict";

  const ROOT_ATTR = "data-bs-studio-root";
  if (document.querySelector(`[${ROOT_ATTR}]`)) {
    if (typeof marinara !== "undefined" && marinara.log) {
      marinara.log.warn("발췌 스튜디오가 이미 실행 중입니다.");
    }
    return;
  }

  // ──────────────────────────────────────────────
  // 정리(cleanup) 관리
  // ──────────────────────────────────────────────
  const cleanups = [];
  // 모달이 열려 있는 동안 등록된 정리 항목. 닫을 때 바로 실행해서 모달을 열 때마다
  // 리스너·타이머·DOM 참조가 확장 수명 내내 쌓이지 않게 한다.
  let modalCleanups = null;
  function onCleanup(fn) {
    (modalCleanups || cleanups).push(fn);
  }
  function runCleanups(list) {
    for (const fn of list.splice(0)) {
      try {
        fn();
      } catch {
        /* 무시 */
      }
    }
  }
  function listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    onCleanup(() => target.removeEventListener(type, handler, options));
  }
  if (typeof marinara !== "undefined" && marinara.onCleanup) {
    marinara.onCleanup(() => {
      if (modalCleanups) runCleanups(modalCleanups);
      modalCleanups = null;
      runCleanups(cleanups);
    });
  }

  // ──────────────────────────────────────────────
  // 상수
  // ──────────────────────────────────────────────
  const PREFS_KEY = "bs-studio-prefs-v2";
  const ACTIVE_CHAT_KEY = "marinara-active-chat-id";
  const DEFAULT_AUTHOR = "MARINARA";
  const MAX_TITLE_OVERRIDES = 100; // 방별로 기억하는 작품명 수 (넘치면 오래된 것부터 버림)
  const INK = "#2F3437";

  const HIGHLIGHTS = {
    y: { label: "노랑", color: "#FFDF7E" },
    g: { label: "초록", color: "#B9E6B0" },
    p: { label: "분홍", color: "#F9C6D9" },
    b: { label: "파랑", color: "#B4DAF7" },
    c: { label: "직접 선택", color: null }, // 색은 state.customColor
  };
  const CENSOR = "censor";
  const CUSTOM_KEY = "c";

  // 밑줄은 얇은 선이라 형광펜보다 짙은 색을 쓴다.
  const UNDERLINES = {
    uy: { color: "#E0A93E" },
    ug: { color: "#5FA85A" },
    up: { color: "#D9648F" },
    ub: { color: "#4A8FD4" },
    uc: { color: null }, // 직접 선택 색을 짙게
  };
  /** 형광펜 색. 직접 선택은 고른 색 그대로. */
  function highlightColor(type) {
    return type === CUSTOM_KEY ? state.customColor : HIGHLIGHTS[type].color;
  }
  /** 밑줄 색. 직접 선택은 얇은 선이라 기본 4색과 같은 규칙으로 짙게 만든다. */
  function underlineColor(type) {
    return type === `u${CUSTOM_KEY}` ? underlineFromHighlight(state.customColor) : UNDERLINES[type].color;
  }
  /**
   * 형광펜 색 → 밑줄 색. 기본 4색(노랑 #FFDF7E→#E0A93E 등)처럼 색상(hue)은 두고
   * 명도만 56% 이하로 내리고 채도는 45~72% 사이로 맞춘다. RGB를 일괄로 줄이면
   * 파스텔은 채도까지 빠져 회색빛이 되기 때문. 회색 계열(채도 15% 미만)은 그대로 어둡게만.
   */
  function underlineFromHighlight(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return "#4A8FD4";
    const n = parseInt(m[1], 16);
    const r = (n >> 16) / 255;
    const g = ((n >> 8) & 255) / 255;
    const b = (n & 255) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    let h = 0;
    let s = 0;
    if (d > 0) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
    }
    const l2 = Math.min(l, 0.56);
    const s2 = s < 0.15 ? s : Math.min(Math.max(s, 0.45), 0.72); // 기본 4색의 채도 범위(약 30~72%)에 맞춤
    const c = (1 - Math.abs(2 * l2 - 1)) * s2;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m0 = l2 - c / 2;
    const [r1, g1, b1] =
      h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    const ch = (v) => Math.max(0, Math.min(255, Math.round((v + m0) * 255))).toString(16).padStart(2, "0");
    return `#${ch(r1)}${ch(g1)}${ch(b1)}`;
  }

  const TEXTURES = {
    snow: { label: "화이트", base: "#FBFBFA", text: "#2F3437", grainDark: 0.02, grainLight: 0.0 },
    dark: { label: "다크", base: "#26231F", text: "#EFE8DA", grainDark: 0.0, grainLight: 0.045 },
    cream: { label: "크림", base: "#F5EEDB", text: "#31291C", grainDark: 0.045, grainLight: 0.05 },
    kraft: { label: "크라프트", base: "#D5BC92", text: "#3A2D1A", grainDark: 0.06, grainLight: 0.06 },
  };

  const FONT_FALLBACK = '"Pretendard", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
  const BUILTIN_FONTS = [
    { label: "기본 (페이지 폰트)", value: "" },
    // 마리나라 폰트 폴더에 있으면 그걸 쓰고, 없으면 웹(공식 CDN 배포본)에서 불러온다.
    { label: "리디바탕", value: '"RIDIBatang", "RIDI Batang", "리디바탕", "Noto Serif KR", Batang, serif', ridi: true },
  ];
  // 리디 공식 무료 배포본(SIL OFL)의 CDN 미러 — 페이지 CSP상 URL 로드는 막혀 있어
  // fetch로 받아 FontFace(ArrayBuffer)로 등록한다.
  const RIDI_WEBFONT_URL = "https://fastly.jsdelivr.net/gh/projectnoonnu/noonfonts_twelve@1.0/RIDIBatang.woff";

  // FRAME: 원본은 범위 글자가 바뀌어 이모지 반쪽까지 걸려서 PNG에서 이모지가 깨졌다. 코드 번호로 적는다.
  const CJK_RE =
    /[\u1100-\u11FF\u2E80-\u303F\u3040-\u30FF\u3130-\u318F\u31F0-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7FF\uF900-\uFAFF\uFF00-\uFFEF]/;

  // ──────────────────────────────────────────────
  // 상태
  // ──────────────────────────────────────────────
  const state = {
    baseText: "",
    text: "",
    marks: [], // { start, end, type }  type: 'y'|'g'|'p'|'b'|'censor'
    fontSize: 18,
    fontFamily: "",
    fontFamilyName: "",
    align: "left",
    textColor: INK,
    dialogueEnabled: false,
    dialogueColor: "#9F2F2D",
    customColor: "#CDBDF5", // 직접 선택 형광펜·밑줄 색 (브라우저에 기억)
    cornerRadius: 16,
    cardWidth: 640,
    heightMode: "auto", // 'auto' | 'fixed'
    cardHeight: 640,
    vAlign: "top", // 'top' | 'center'
    showTitle: true,
    showAuthor: true,
    titleText: "",
    authorText: DEFAULT_AUTHOR,
    titleOverrides: {}, // 채팅방 id → 고쳐 쓴 작품명 (방 이름과 다를 때만 저장)
    chatId: "", // 이번 모달의 채팅방 id
    chatName: "", // 이번 모달의 채팅방 이름 (감지 전엔 "")
    replaceRules: [], // { find, replace }
    bg: { mode: "texture", color: "#FFFFFF", texture: "cream", pattern: "grain", imageData: null, dim: 0, bright: 0 },
  };

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (typeof p.fontSize === "number") state.fontSize = Math.min(44, Math.max(12, p.fontSize));
      if (typeof p.fontFamily === "string") state.fontFamily = p.fontFamily;
      if (typeof p.fontFamilyName === "string") state.fontFamilyName = p.fontFamilyName;
      if (["left", "center", "right", "justify"].includes(p.align)) state.align = p.align;
      if (typeof p.cardWidth === "number") state.cardWidth = Math.min(1080, Math.max(420, p.cardWidth));
      if (["auto", "fixed"].includes(p.heightMode)) state.heightMode = p.heightMode;
      if (typeof p.cardHeight === "number") state.cardHeight = Math.min(1800, Math.max(360, p.cardHeight));
      if (["top", "center"].includes(p.vAlign)) state.vAlign = p.vAlign;
      if (typeof p.textColor === "string") state.textColor = p.textColor;
      if (typeof p.dialogueEnabled === "boolean") state.dialogueEnabled = p.dialogueEnabled;
      if (typeof p.dialogueColor === "string") state.dialogueColor = p.dialogueColor;
      if (typeof p.customColor === "string" && /^#[0-9a-f]{6}$/i.test(p.customColor)) state.customColor = p.customColor;
      if (typeof p.cornerRadius === "number") state.cornerRadius = Math.min(60, Math.max(0, p.cornerRadius));
      if (typeof p.showTitle === "boolean") state.showTitle = p.showTitle;
      if (typeof p.showAuthor === "boolean") state.showAuthor = p.showAuthor;
      if (typeof p.authorText === "string") state.authorText = p.authorText;
      if (p.titleOverrides && typeof p.titleOverrides === "object" && !Array.isArray(p.titleOverrides)) {
        state.titleOverrides = Object.fromEntries(
          Object.entries(p.titleOverrides)
            .filter(([k, v]) => typeof k === "string" && k && typeof v === "string")
            .slice(-MAX_TITLE_OVERRIDES),
        );
      }
      if (Array.isArray(p.replaceRules)) {
        state.replaceRules = p.replaceRules
          .filter((r) => r && typeof r.find === "string" && typeof r.replace === "string")
          .slice(0, 20)
          .map((r) => ({ find: r.find, replace: r.replace }));
      }
      if (p.bg && typeof p.bg === "object") {
        if (["solid", "texture"].includes(p.bg.mode)) state.bg.mode = p.bg.mode;
        if (typeof p.bg.color === "string") state.bg.color = p.bg.color;
        if (TEXTURES[p.bg.texture]) state.bg.texture = p.bg.texture;
        if (["grain", "grid", "lines", "none"].includes(p.bg.pattern)) state.bg.pattern = p.bg.pattern;
      }
    } catch {
      /* 무시 */
    }
  }
  /** 작품명이 채팅방 이름과 다르면 그 방의 것으로 기억하고, 같으면(또는 되돌리면) 기억을 지운다. */
  function rememberTitleOverride() {
    if (!state.chatId) return;
    const isDefault = state.chatName ? state.titleText === state.chatName : state.titleText === "";
    delete state.titleOverrides[state.chatId]; // 다시 넣어 가장 최근 것으로 올린다
    if (isDefault) return;
    state.titleOverrides[state.chatId] = state.titleText;
    const keys = Object.keys(state.titleOverrides);
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_TITLE_OVERRIDES))) delete state.titleOverrides[k];
  }
  function savePrefs() {
    rememberTitleOverride();
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          fontSize: state.fontSize,
          fontFamily: state.fontFamily,
          fontFamilyName: state.fontFamilyName,
          align: state.align,
          cardWidth: state.cardWidth,
          heightMode: state.heightMode,
          cardHeight: state.cardHeight,
          vAlign: state.vAlign,
          textColor: state.textColor,
          dialogueEnabled: state.dialogueEnabled,
          dialogueColor: state.dialogueColor,
          customColor: state.customColor,
          cornerRadius: state.cornerRadius,
          showTitle: state.showTitle,
          showAuthor: state.showAuthor,
          authorText: state.authorText,
          titleOverrides: state.titleOverrides,
          replaceRules: state.replaceRules,
          bg: {
            mode: state.bg.mode === "image" ? "texture" : state.bg.mode,
            color: state.bg.color,
            texture: state.bg.texture,
            pattern: state.bg.pattern,
          },
        }),
      );
    } catch {
      /* 무시 */
    }
  }

  // ──────────────────────────────────────────────
  // 유틸
  // ──────────────────────────────────────────────
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function hexToRgba(hex, alpha) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return `rgba(47,52,55,${alpha})`;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }
  function debounce(fn, wait) {
    let t = 0;
    const wrapped = (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), wait);
    };
    onCleanup(() => clearTimeout(t));
    return wrapped;
  }

  /** 슬라이더 + 직접 입력 숫자칸이 묶인 컨트롤 한 줄 */
  function numericControl({ label, min, max, step, value, onChange }) {
    const row = el("div", "bs-row");
    row.appendChild(el("label", "bs-label", label));
    const slider = el("input", "bs-slider");
    slider.type = "range";
    slider.min = String(min);
    slider.max = String(max);
    slider.step = String(step || 1);
    slider.value = String(value);
    const num = el("input", "bs-num");
    num.type = "number";
    num.min = String(min);
    num.max = String(max);
    num.step = "1";
    num.value = String(value);
    const commit = (raw, syncNum) => {
      let v = Number(raw);
      if (!Number.isFinite(v)) return;
      v = Math.min(max, Math.max(min, Math.round(v)));
      slider.value = String(v);
      if (syncNum) num.value = String(v);
      onChange(v);
    };
    listen(slider, "input", () => commit(slider.value, true));
    listen(num, "input", () => {
      const v = Number(num.value);
      if (Number.isFinite(v) && v >= min && v <= max) commit(v, false);
    });
    listen(num, "change", () => commit(num.value, true));
    row.appendChild(slider);
    row.appendChild(num);
    return row;
  }

  /** 큰따옴표("…", “…”)로 묶인 대사 구간을 찾는다 (따옴표 포함). */
  function buildDialogueMap(text) {
    const map = new Uint8Array(text.length);
    let straightOpen = -1;
    let curlyOpen = -1;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"') {
        if (straightOpen < 0) {
          straightOpen = i;
        } else {
          map.fill(1, straightOpen, i + 1);
          straightOpen = -1;
        }
      } else if (ch === "“") {
        curlyOpen = i;
      } else if (ch === "”" && curlyOpen >= 0) {
        map.fill(1, curlyOpen, i + 1);
        curlyOpen = -1;
      }
    }
    return map;
  }

  function roundedPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x, y, w, h, rr);
      return;
    }
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  // ──────────────────────────────────────────────
  // 마리나라 폰트 (/api/fonts)
  // ──────────────────────────────────────────────
  let marinaraFonts = null; // Map<family, faces[]>
  const loadedFamilies = new Set();

  async function fetchMarinaraFonts() {
    if (marinaraFonts) return marinaraFonts;
    const map = new Map();
    try {
      const res = await fetch("/api/fonts", { credentials: "same-origin" });
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list)) {
          for (const face of list) {
            if (!face || typeof face.family !== "string" || typeof face.url !== "string") continue;
            if (!map.has(face.family)) map.set(face.family, []);
            map.get(face.family).push(face);
          }
        }
      }
    } catch {
      /* 폰트 API 실패 시 기본 폰트만 사용 */
    }
    marinaraFonts = map;
    return map;
  }

  function pageHasFamily(family) {
    let found = false;
    try {
      document.fonts.forEach((f) => {
        if (String(f.family).replace(/^["']|["']$/g, "") === family) found = true;
      });
    } catch {
      /* 무시 */
    }
    return found;
  }

  function ensureFamilyLoaded(family) {
    if (!family || loadedFamilies.has(family)) return;
    loadedFamilies.add(family);
    if (pageHasFamily(family)) return;
    const faces = (marinaraFonts && marinaraFonts.get(family)) || [];
    for (const face of faces) {
      try {
        const desc = { weight: face.weight || "400", style: face.style || "normal" };
        if (face.unicodeRange) desc.unicodeRange = face.unicodeRange;
        const ff = new FontFace(family, `url("${face.url}")`, desc);
        document.fonts.add(ff);
      } catch {
        /* 개별 폰트 파일 실패는 무시 */
      }
    }
  }

  let ridiLoading = null;
  function ensureRidiWebfont() {
    if (pageHasFamily("RIDIBatang")) return Promise.resolve(true);
    if (!ridiLoading) {
      ridiLoading = (async () => {
        const res = await fetch(RIDI_WEBFONT_URL, { mode: "cors" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buffer = await res.arrayBuffer();
        const face = new FontFace("RIDIBatang", buffer);
        await face.loaded;
        document.fonts.add(face);
        return true;
      })().catch((err) => {
        ridiLoading = null;
        throw err;
      });
    }
    return ridiLoading;
  }

  function resolvedFontFamily() {
    if (state.fontFamily) return state.fontFamily;
    try {
      const pageFont = getComputedStyle(document.body).fontFamily;
      if (pageFont) return pageFont;
    } catch {
      /* 무시 */
    }
    return FONT_FALLBACK;
  }

  // ──────────────────────────────────────────────
  // 채팅방 이름 감지
  // ──────────────────────────────────────────────
  function activeChatId() {
    try {
      return localStorage.getItem(ACTIVE_CHAT_KEY) || "";
    } catch {
      return "";
    }
  }
  async function detectChatTitle(id) {
    try {
      if (!id) return "";
      const res = await fetch(`/api/chats/${encodeURIComponent(id)}`, { credentials: "same-origin" });
      if (!res.ok) return "";
      const chat = await res.json();
      return chat && typeof chat.name === "string" ? chat.name : "";
    } catch {
      return "";
    }
  }

  // ──────────────────────────────────────────────
  // 질감 타일 생성 (미리보기·저장 공용)
  // ──────────────────────────────────────────────
  const grainCache = {};
  function grainTile(base, dark, light) {
    const key = `${base}|${dark}|${light}`;
    if (grainCache[key]) return grainCache[key];
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2200; i++) {
      const a = Math.random() * dark;
      if (a <= 0) break;
      g.fillStyle = `rgba(40,30,10,${a.toFixed(3)})`;
      g.fillRect(Math.random() * 256, Math.random() * 256, 1.4, 1.4);
    }
    for (let i = 0; i < 1400; i++) {
      const a = Math.random() * light;
      if (a <= 0) break;
      g.fillStyle = `rgba(255,252,240,${a.toFixed(3)})`;
      g.fillRect(Math.random() * 256, Math.random() * 256, 1.4, 1.4);
    }
    grainCache[key] = c;
    return c;
  }
  function grainSpecFor() {
    const spec = state.bg.mode === "texture" ? TEXTURES[state.bg.texture] : null;
    return { dark: spec ? spec.grainDark : 0.035, light: spec ? spec.grainLight : 0.04 };
  }

  // ──────────────────────────────────────────────
  // 치환
  // ──────────────────────────────────────────────
  // 각 글자가 원문(baseText)의 어느 구간에서 왔는지 추적하면서 치환을 적용한다.
  // 치환 규칙이 바뀌어도 이 추적 덕분에 형광펜·밑줄·검열 마크가 제자리를 따라간다.
  let currentAnnotation = null; // [{ ch, bs, be }]  bs·be = 원문 기준 구간

  function annotateReplaced(base, rules) {
    // UTF-16 코드 유닛 단위로 쪼갠다. 마크 위치·토큰 index·startsWith가 모두 코드 유닛 기준이라
    // Array.from(코드 포인트 단위)을 쓰면 이모지 뒤부터 위치가 어긋난다.
    let chars = Array.from({ length: base.length }, (_, i) => ({ ch: base[i], bs: i, be: i + 1 }));
    for (const rule of rules) {
      if (!rule.find) continue;
      const find = rule.find;
      const str = chars.map((c) => c.ch).join("");
      const out = [];
      let i = 0;
      while (i < chars.length) {
        if (str.startsWith(find, i)) {
          const bs = chars[i].bs;
          const be = chars[i + find.length - 1].be;
          for (let k = 0; k < rule.replace.length; k++) out.push({ ch: rule.replace[k], bs, be });
          i += find.length;
        } else {
          out.push(chars[i]);
          i += 1;
        }
      }
      chars = out;
    }
    return chars;
  }

  function applyRulesWithAnnotation() {
    currentAnnotation = annotateReplaced(state.baseText, state.replaceRules);
    state.text = currentAnnotation.map((c) => c.ch).join("");
  }

  function remapMarks(marks, oldAnn, newAnn) {
    const result = [];
    for (const mk of marks) {
      if (mk.end <= mk.start || mk.start >= oldAnn.length) continue;
      const baseStart = oldAnn[mk.start].bs;
      const baseEnd = oldAnn[Math.min(mk.end, oldAnn.length) - 1].be;
      let s = -1;
      let e = -1;
      for (let j = 0; j < newAnn.length; j++) {
        if (s < 0 && newAnn[j].be > baseStart) s = j;
        if (newAnn[j].bs < baseEnd) e = j;
      }
      if (s < 0 || e < s) continue;
      result.push({ start: s, end: e + 1, type: mk.type });
    }
    result.sort((a, b) => a.start - b.start);
    const cleaned = [];
    for (const mk of result) {
      const last = cleaned[cleaned.length - 1];
      if (last && mk.start < last.end) {
        if (mk.type === last.type) {
          last.end = Math.max(last.end, mk.end);
          continue;
        }
        mk.start = last.end;
        if (mk.start >= mk.end) continue;
      }
      cleaned.push(mk);
    }
    return cleaned;
  }

  // ──────────────────────────────────────────────
  // 마크(형광펜/검열) 구간 연산
  // ──────────────────────────────────────────────
  function applyMark(start, end, type) {
    if (end <= start) return;
    const next = [];
    for (const m of state.marks) {
      if (m.end <= start || m.start >= end) {
        next.push(m);
        continue;
      }
      if (m.start < start) next.push({ start: m.start, end: start, type: m.type });
      if (m.end > end) next.push({ start: end, end: m.end, type: m.type });
    }
    if (type) next.push({ start, end, type });
    next.sort((a, b) => a.start - b.start);
    const merged = [];
    for (const m of next) {
      const last = merged[merged.length - 1];
      if (last && last.type === m.type && last.end === m.start) last.end = m.end;
      else merged.push({ ...m });
    }
    state.marks = merged;
  }
  function markAt(index) {
    for (const m of state.marks) {
      if (index >= m.start && index < m.end) return m.type;
    }
    return null;
  }

  // ──────────────────────────────────────────────
  // 발췌 버튼 (채팅에서 드래그하면 표시)
  // ──────────────────────────────────────────────
  const fab = document.createElement("button");
  fab.type = "button";
  fab.className = "mf-ui bs-fab"; // mf-ui: 확장 서랍이 이 버튼을 담아 가지 않게 한다
  fab.setAttribute(ROOT_ATTR, "true");
  const fabMark = el("span", "bs-fab-mark", "❝");
  fab.appendChild(fabMark);
  fab.appendChild(document.createTextNode("발췌하기"));
  fab.style.display = "none";
  document.body.appendChild(fab);
  onCleanup(() => fab.remove());

  let pendingText = "";
  let modalOpen = false;

  function chatSelectionText() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const toElement = (node) => (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement);
    const startEl = toElement(range.startContainer);
    const endEl = toElement(range.endContainer);
    if (!startEl || !endEl) return null;
    if (!startEl.closest("[data-message-id]") || !endEl.closest("[data-message-id]")) return null;
    const text = sel.toString().replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    if (!text) return null;
    return { text, range };
  }

  function positionFab(range) {
    const rects = range.getClientRects();
    if (!rects.length) return false;
    const last = rects[rects.length - 1];
    const margin = 8;
    let left = last.right + margin;
    let top = last.bottom + margin;
    const fw = 118;
    const fh = 40;
    if (left + fw > window.innerWidth - margin) left = window.innerWidth - fw - margin;
    if (top + fh > window.innerHeight - margin) top = last.top - fh - margin;
    if (top < margin) top = margin;
    if (left < margin) left = margin;
    fab.style.left = `${Math.round(left)}px`;
    fab.style.top = `${Math.round(top)}px`;
    return true;
  }

  let selTimer = 0;
  listen(document, "selectionchange", () => {
    if (modalOpen) return;
    clearTimeout(selTimer);
    selTimer = setTimeout(() => {
      const found = chatSelectionText();
      if (found && positionFab(found.range)) {
        pendingText = found.text;
        fab.style.display = "inline-flex";
      } else {
        fab.style.display = "none";
      }
    }, 120);
  });
  onCleanup(() => clearTimeout(selTimer));

  listen(fab, "mousedown", (e) => e.preventDefault());
  listen(fab, "touchstart", (e) => e.preventDefault(), { passive: false });
  listen(fab, "click", () => {
    if (!pendingText) return;
    fab.style.display = "none";
    openModal(pendingText);
  });
  listen(fab, "touchend", (e) => {
    e.preventDefault();
    if (!pendingText) return;
    fab.style.display = "none";
    openModal(pendingText);
  });
  listen(
    window,
    "scroll",
    () => {
      if (!modalOpen) fab.style.display = "none";
    },
    { capture: true, passive: true },
  );

  // ──────────────────────────────────────────────
  // 편집 팝업
  // ──────────────────────────────────────────────
  let overlay = null;
  let previewCard = null;
  let previewBodyWrap = null;
  let previewText = null;
  let previewFooter = null;
  let statusLine = null;
  let rulesBox = null;
  function openModal(text) {
    if (modalOpen) return;
    modalOpen = true;
    modalCleanups = [];
    state.baseText = text;
    state.marks = [];
    state.bg.imageData = null;
    state.bg.dim = 0;
    state.bg.bright = 0;
    loadPrefs();
    applyRulesWithAnnotation();
    state.chatId = activeChatId();
    state.chatName = "";
    // 이 방에서 고쳐 쓴 작품명이 있으면 그걸로 시작하고, 없으면 채팅방 이름이 오면 채운다
    const rememberedTitle = state.chatId ? state.titleOverrides[state.chatId] : undefined;
    state.titleText = typeof rememberedTitle === "string" ? rememberedTitle : "";
    if (state.bg.mode === "texture") state.textColor = TEXTURES[state.bg.texture].text;

    overlay = el("div", "mf-ui bs-overlay");
    overlay.setAttribute(ROOT_ATTR, "true");
    const panel = el("div", "bs-panel");
    // 스튜디오 배경에도 은은한 종이 질감을 깐다
    panel.style.backgroundImage = `url("${grainTile("#FBFAF7", 0.02, 0).toDataURL("image/png")}")`;
    overlay.appendChild(panel);

    // ── 헤더
    const header = el("div", "bs-header");
    const headerLeft = el("div", "bs-header-left");
    headerLeft.appendChild(el("div", "bs-title", "발췌하기"));
    headerLeft.appendChild(el("div", "bs-subtitle", "MARINARA EXCERPT"));
    header.appendChild(headerLeft);
    const closeBtn = el("button", "bs-icon-btn", "✕");
    closeBtn.type = "button";
    closeBtn.title = "닫기";
    listen(closeBtn, "click", closeModal);
    header.appendChild(closeBtn);
    panel.appendChild(header);

    // ── 본문
    const body = el("div", "bs-body");
    panel.appendChild(body);

    const previewWrap = el("div", "bs-preview-wrap");
    previewCard = el("div", "bs-card");
    previewBodyWrap = el("div", "bs-card-body");
    previewText = el("div", "bs-card-text");
    previewBodyWrap.appendChild(previewText);
    previewFooter = el("div", "bs-card-footer");
    previewCard.appendChild(previewBodyWrap);
    previewCard.appendChild(previewFooter);
    previewWrap.appendChild(previewCard);
    body.appendChild(previewWrap);
    const controls = el("div", "bs-controls");
    body.appendChild(controls);

    // ══ 글자 ══════════════════════════════════
    controls.appendChild(el("div", "bs-section-title", "글자"));

    controls.appendChild(
      numericControl({
        label: "크기",
        min: 12,
        max: 44,
        step: 1,
        value: state.fontSize,
        onChange: (v) => {
          state.fontSize = v;
          renderPreview();
        },
      }),
    );

    const fontRow = el("div", "bs-row");
    fontRow.appendChild(el("label", "bs-label", "폰트"));
    const fontSelect = el("select", "bs-select");
    fontRow.appendChild(fontSelect);
    controls.appendChild(fontRow);

    function rebuildFontSelect() {
      fontSelect.textContent = "";
      let ridiClaimed = null;
      for (const f of BUILTIN_FONTS) {
        const opt = el("option", null, f.label);
        opt.value = f.value;
        // 리디바탕이 마리나라 폰트로 설치돼 있으면 연결해서 로드까지 되게 한다.
        if (f.ridi) {
          const family = marinaraFonts ? [...marinaraFonts.keys()].find((k) => /ridi|리디/i.test(k)) : null;
          if (family) {
            opt.dataset.family = family;
            opt.value = `"${family}", ${f.value}`;
            ridiClaimed = family;
          } else {
            opt.dataset.webfont = "ridi";
          }
        }
        if (opt.value === state.fontFamily || f.value === state.fontFamily) opt.selected = true;
        fontSelect.appendChild(opt);
      }
      if (marinaraFonts && marinaraFonts.size > 0) {
        const group = el("optgroup");
        group.label = "마리나라 설치 폰트";
        const families = [...marinaraFonts.keys()].sort((a, b) => a.localeCompare(b, "ko"));
        for (const family of families) {
          if (family === ridiClaimed) continue;
          const opt = el("option", null, family);
          opt.value = `"${family}", ${FONT_FALLBACK}`;
          opt.dataset.family = family;
          if (family === state.fontFamilyName) opt.selected = true;
          group.appendChild(opt);
        }
        fontSelect.appendChild(group);
      }
    }
    rebuildFontSelect();
    listen(fontSelect, "change", () => {
      const opt = fontSelect.selectedOptions[0];
      state.fontFamily = fontSelect.value;
      state.fontFamilyName = opt && opt.dataset.family ? opt.dataset.family : "";
      if (state.fontFamilyName) {
        ensureFamilyLoaded(state.fontFamilyName);
        setStatus("폰트를 불러오는 중…");
        document.fonts
          .load(`${state.fontSize}px "${state.fontFamilyName}"`, state.text || "발췌")
          .then(() => {
            setStatus("");
            renderPreview();
          })
          .catch(() => setStatus(""));
      } else if (opt && opt.dataset.webfont === "ridi") {
        setStatus("리디바탕을 웹에서 불러오는 중…");
        ensureRidiWebfont()
          .then(() => {
            setStatus("");
            renderPreview();
          })
          .catch(() => setStatus("리디바탕을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요."));
      }
      renderPreview();
    });

    const colorRow = el("div", "bs-row");
    colorRow.appendChild(el("label", "bs-label", "글자색"));
    const textColorInput = el("input", "bs-color");
    textColorInput.type = "color";
    textColorInput.value = state.textColor;
    listen(textColorInput, "input", () => {
      state.textColor = textColorInput.value;
      renderPreview();
    });
    colorRow.appendChild(textColorInput);
    const dlgCheck = el("input");
    dlgCheck.type = "checkbox";
    dlgCheck.className = "bs-check bs-push";
    dlgCheck.checked = state.dialogueEnabled;
    dlgCheck.title = "대사 색상 켜기/끄기";
    const dlgLabel = el("label", "bs-label bs-label-auto", "대사 색상");
    const dlgColorInput = el("input", "bs-color");
    dlgColorInput.type = "color";
    dlgColorInput.value = state.dialogueColor;
    listen(dlgCheck, "change", () => {
      state.dialogueEnabled = dlgCheck.checked;
      renderPreview();
    });
    listen(dlgColorInput, "input", () => {
      state.dialogueColor = dlgColorInput.value;
      if (!state.dialogueEnabled) {
        state.dialogueEnabled = true;
        dlgCheck.checked = true;
      }
      renderPreview();
    });
    colorRow.appendChild(dlgCheck);
    colorRow.appendChild(dlgLabel);
    colorRow.appendChild(dlgColorInput);
    controls.appendChild(colorRow);

    const alignRow = el("div", "bs-seg");
    const aligns = [
      ["left", "왼쪽"],
      ["center", "가운데"],
      ["right", "오른쪽"],
      ["justify", "양쪽"],
    ];
    const alignBtns = {};
    for (const [value, label] of aligns) {
      const b = el("button", "bs-seg-btn", label);
      b.type = "button";
      if (state.align === value) b.classList.add("bs-active");
      listen(b, "click", () => {
        state.align = value;
        for (const key of Object.keys(alignBtns)) alignBtns[key].classList.toggle("bs-active", key === value);
        renderPreview();
      });
      alignBtns[value] = b;
      alignRow.appendChild(b);
    }
    controls.appendChild(alignRow);

    // ══ 형광펜 · 밑줄 · 검열 ═══════════════════
    controls.appendChild(el("div", "bs-section-title", "형광펜 · 밑줄 · 검열"));
    controls.appendChild(el("div", "bs-hint", "글자 드래그 후 색상 선택"));

    let markMode = "hl";
    const modeRow = el("div", "bs-seg");
    const modeBtns = {};
    const colorSwatches = [];
    function updateSwatchLook() {
      for (const { key, btn } of colorSwatches) {
        if (markMode === "hl") {
          btn.style.background = highlightColor(key);
          btn.style.borderBottom = "";
          btn.title = `형광펜 (${HIGHLIGHTS[key].label})`;
        } else {
          btn.style.background = "#ffffff";
          btn.style.borderBottom = `5px solid ${underlineColor(`u${key}`)}`;
          btn.title = `밑줄 (${HIGHLIGHTS[key].label})`;
        }
      }
    }
    for (const [value, label] of [
      ["hl", "형광펜"],
      ["ul", "밑줄"],
    ]) {
      const b = el("button", "bs-seg-btn", label);
      b.type = "button";
      if (markMode === value) b.classList.add("bs-active");
      listen(b, "mousedown", (e) => e.preventDefault());
      listen(b, "click", () => {
        markMode = value;
        for (const key of Object.keys(modeBtns)) modeBtns[key].classList.toggle("bs-active", key === value);
        updateSwatchLook();
      });
      modeBtns[value] = b;
      modeRow.appendChild(b);
    }
    controls.appendChild(modeRow);

    const markRow = el("div", "bs-mark-row");
    for (const key of Object.keys(HIGHLIGHTS)) {
      const b = el("button", "bs-swatch");
      b.type = "button";
      listen(b, "mousedown", (e) => e.preventDefault());
      listen(b, "click", () => markSelection(markMode === "hl" ? key : `u${key}`));
      colorSwatches.push({ key, btn: b });
      if (key === CUSTOM_KEY) {
        // 직접 선택 견본: 견본을 누르면 칠하고, 모서리의 C 뱃지를 누르면 색을 고른다.
        // 이미 이 견본으로 칠한 부분도 색을 바꾸면 같이 바뀐다(대사 색과 같은 동작).
        b.classList.add("bs-swatch-custom");
        const wrap = el("span", "bs-swatch-wrap");
        const badge = el("label", "bs-swatch-badge", "C");
        badge.title = "직접 선택 색 바꾸기";
        const customInput = el("input", "bs-swatch-picker");
        customInput.type = "color";
        customInput.value = state.customColor;
        listen(badge, "mousedown", (e) => e.preventDefault()); // 미리보기의 드래그 선택을 유지
        listen(customInput, "input", () => {
          state.customColor = customInput.value;
          updateSwatchLook();
          renderPreview();
        });
        badge.appendChild(customInput);
        wrap.appendChild(b);
        wrap.appendChild(badge);
        markRow.appendChild(wrap);
      } else {
        markRow.appendChild(b);
      }
    }
    updateSwatchLook();
    const censorBtn = el("button", "bs-swatch bs-swatch-censor", "가");
    censorBtn.type = "button";
    censorBtn.title = "검열 (검은 마크)";
    listen(censorBtn, "mousedown", (e) => e.preventDefault());
    listen(censorBtn, "click", () => markSelection(CENSOR));
    markRow.appendChild(censorBtn);
    const eraseBtn = el("button", "bs-swatch bs-swatch-erase", "지움");
    eraseBtn.type = "button";
    eraseBtn.title = "마크 지우기";
    listen(eraseBtn, "mousedown", (e) => e.preventDefault());
    listen(eraseBtn, "click", () => markSelection(null));
    markRow.appendChild(eraseBtn);
    controls.appendChild(markRow);

    // ══ 치환 ═══════════════════════════════════
    controls.appendChild(el("div", "bs-section-title", "치환"));
    rulesBox = el("div", "bs-rules");
    controls.appendChild(rulesBox);
    const addRuleBtn = el("button", "bs-btn bs-btn-slim", "+ 치환 규칙 추가");
    addRuleBtn.type = "button";
    listen(addRuleBtn, "click", () => {
      state.replaceRules.push({ find: "", replace: "" });
      renderRules();
    });
    controls.appendChild(addRuleBtn);

    const onRulesChanged = debounce(() => {
      const before = state.marks.length;
      const oldAnnotation = currentAnnotation;
      applyRulesWithAnnotation();
      state.marks = remapMarks(state.marks, oldAnnotation, currentAnnotation);
      renderPreview();
      if (state.marks.length < before) setStatus("치환으로 일부 마크가 사라졌습니다.");
      else setStatus("");
    }, 250);

    function renderRules() {
      rulesBox.textContent = "";
      state.replaceRules.forEach((rule, index) => {
        const row = el("div", "bs-rule-row");
        const findInput = el("input", "bs-input");
        findInput.type = "text";
        findInput.placeholder = "찾기";
        findInput.value = rule.find;
        listen(findInput, "input", () => {
          rule.find = findInput.value;
          onRulesChanged();
        });
        const arrow = el("span", "bs-rule-arrow", "→");
        const replaceInput = el("input", "bs-input");
        replaceInput.type = "text";
        replaceInput.placeholder = "바꾸기";
        replaceInput.value = rule.replace;
        listen(replaceInput, "input", () => {
          rule.replace = replaceInput.value;
          onRulesChanged();
        });
        const removeBtn = el("button", "bs-rule-remove", "✕");
        removeBtn.type = "button";
        removeBtn.title = "규칙 삭제";
        listen(removeBtn, "click", () => {
          state.replaceRules.splice(index, 1);
          renderRules();
          onRulesChanged();
        });
        row.appendChild(findInput);
        row.appendChild(arrow);
        row.appendChild(replaceInput);
        row.appendChild(removeBtn);
        rulesBox.appendChild(row);
      });
    }
    renderRules();

    // ══ 작품 정보 ══════════════════════════════
    controls.appendChild(el("div", "bs-section-title", "작품 정보"));

    const titleRow = el("div", "bs-check-row");
    const titleCheck = el("input");
    titleCheck.type = "checkbox";
    titleCheck.className = "bs-check";
    titleCheck.checked = state.showTitle;
    const titleInput = el("input", "bs-input");
    titleInput.type = "text";
    titleInput.placeholder = "작품명 (채팅방 이름)";
    titleInput.value = state.titleText;
    // 채팅방 이름과 다를 때만 보이는 되돌리기 버튼
    const titleRevert = el("button", "bs-icon-btn bs-revert", "↺");
    titleRevert.type = "button";
    titleRevert.title = "채팅방 이름으로 되돌리기";
    const syncTitleRevert = () => {
      titleRevert.classList.toggle("bs-revert--off", !state.chatName || titleInput.value === state.chatName);
    };
    syncTitleRevert();
    listen(titleCheck, "change", () => {
      state.showTitle = titleCheck.checked;
      renderPreview();
    });
    const renderTitleSoon = debounce(() => renderPreview(), 200);
    listen(titleInput, "input", () => {
      state.titleText = titleInput.value; // 상태는 즉시 반영 (닫기 직전 입력이 저장에서 빠지지 않도록)
      syncTitleRevert();
      renderTitleSoon();
    });
    listen(titleRevert, "click", () => {
      titleInput.value = state.chatName;
      state.titleText = state.chatName;
      syncTitleRevert();
      renderPreview();
    });
    titleRow.appendChild(titleCheck);
    titleRow.appendChild(titleInput);
    titleRow.appendChild(titleRevert);
    controls.appendChild(titleRow);

    const authorRow = el("div", "bs-check-row");
    const authorCheck = el("input");
    authorCheck.type = "checkbox";
    authorCheck.className = "bs-check";
    authorCheck.checked = state.showAuthor;
    const authorInput = el("input", "bs-input");
    authorInput.type = "text";
    authorInput.placeholder = "작가";
    authorInput.value = state.authorText;
    listen(authorCheck, "change", () => {
      state.showAuthor = authorCheck.checked;
      renderPreview();
    });
    const authorRevert = el("button", "bs-icon-btn bs-revert", "↺");
    authorRevert.type = "button";
    authorRevert.title = `기본값(${DEFAULT_AUTHOR})으로 되돌리기`;
    const syncAuthorRevert = () => {
      authorRevert.classList.toggle("bs-revert--off", authorInput.value === DEFAULT_AUTHOR);
    };
    syncAuthorRevert();
    const renderAuthorSoon = debounce(() => renderPreview(), 200);
    listen(authorInput, "input", () => {
      state.authorText = authorInput.value;
      syncAuthorRevert();
      renderAuthorSoon();
    });
    listen(authorRevert, "click", () => {
      authorInput.value = DEFAULT_AUTHOR;
      state.authorText = DEFAULT_AUTHOR;
      syncAuthorRevert();
      renderPreview();
    });
    authorRow.appendChild(authorCheck);
    authorRow.appendChild(authorInput);
    authorRow.appendChild(authorRevert);
    controls.appendChild(authorRow);

    // ══ 배경 ═══════════════════════════════════
    controls.appendChild(el("div", "bs-section-title", "배경"));

    // 1행: 질감 4종 / 2행: 단색 + 이미지 불러오기
    const texRow = el("div", "bs-tex-row");
    for (const [key, spec] of Object.entries(TEXTURES)) {
      const b = el("button", "bs-tex-btn", spec.label);
      b.type = "button";
      b.style.background = spec.base;
      b.style.color = spec.text;
      listen(b, "click", () => {
        state.bg.mode = "texture";
        state.bg.texture = key;
        state.textColor = spec.text;
        textColorInput.value = spec.text;
        renderPreview();
      });
      texRow.appendChild(b);
    }
    controls.appendChild(texRow);

    const bgRow = el("div", "bs-row");
    bgRow.appendChild(el("label", "bs-label", "단색"));
    const bgColorInput = el("input", "bs-color");
    bgColorInput.type = "color";
    bgColorInput.value = state.bg.color;
    listen(bgColorInput, "input", () => {
      state.bg.mode = "solid";
      state.bg.color = bgColorInput.value;
      renderPreview();
    });
    bgRow.appendChild(bgColorInput);

    const fileBtn = el("button", "bs-btn bs-btn-slim bs-push", "이미지 불러오기");
    fileBtn.type = "button";
    const fileInput = el("input");
    fileInput.type = "file";
    fileInput.accept = "image/*";
    fileInput.style.display = "none";
    listen(fileBtn, "click", () => fileInput.click());
    listen(fileInput, "change", () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          state.bg.mode = "image";
          state.bg.imageData = img;
          renderPreview();
        };
        img.onerror = () => setStatus("이미지 파일을 읽지 못했습니다.");
        img.src = String(reader.result);
      };
      reader.onerror = () => setStatus("이미지 파일을 읽지 못했습니다.");
      reader.readAsDataURL(file);
      fileInput.value = "";
    });
    bgRow.appendChild(fileBtn);
    bgRow.appendChild(fileInput);
    controls.appendChild(bgRow);

    // 무늬 선택 (단색·색지 배경에 적용)
    const patternRow = el("div", "bs-seg");
    const patterns = [
      ["grain", "종이 질감"],
      ["lines", "줄노트"],
      ["grid", "모눈"],
      ["none", "없음"],
    ];
    const patternBtns = {};
    for (const [value, label] of patterns) {
      const b = el("button", "bs-seg-btn", label);
      b.type = "button";
      if (state.bg.pattern === value) b.classList.add("bs-active");
      listen(b, "click", () => {
        state.bg.pattern = value;
        for (const key of Object.keys(patternBtns)) patternBtns[key].classList.toggle("bs-active", key === value);
        if (state.bg.mode === "image") state.bg.mode = "texture";
        renderPreview();
      });
      patternBtns[value] = b;
      patternRow.appendChild(b);
    }
    controls.appendChild(patternRow);

    controls.appendChild(
      numericControl({
        label: "어둡게",
        min: 0,
        max: 70,
        step: 1,
        value: 0,
        onChange: (v) => {
          state.bg.dim = v / 100;
          renderPreview();
        },
      }),
    );

    controls.appendChild(
      numericControl({
        label: "밝게",
        min: 0,
        max: 70,
        step: 1,
        value: 0,
        onChange: (v) => {
          state.bg.bright = v / 100;
          renderPreview();
        },
      }),
    );

    // ══ 카드 ═══════════════════════════════════
    controls.appendChild(el("div", "bs-section-title", "카드"));

    controls.appendChild(
      numericControl({
        label: "폭",
        min: 420,
        max: 1080,
        step: 20,
        value: state.cardWidth,
        onChange: (v) => {
          state.cardWidth = v;
          renderPreview();
        },
      }),
    );

    controls.appendChild(
      numericControl({
        label: "둥글기",
        min: 0,
        max: 60,
        step: 2,
        value: state.cornerRadius,
        onChange: (v) => {
          state.cornerRadius = v;
          renderPreview();
        },
      }),
    );

    const heightModeRow = el("div", "bs-seg");
    const heightModes = [
      ["auto", "높이 자동"],
      ["fixed", "높이 직접"],
    ];
    const heightModeBtns = {};
    const heightRow = numericControl({
      label: "높이",
      min: 360,
      max: 1800,
      step: 20,
      value: state.cardHeight,
      onChange: (v) => {
        state.cardHeight = v;
        renderPreview();
      },
    });
    const vAlignRow = el("div", "bs-seg");
    function syncHeightRows() {
      heightRow.style.display = state.heightMode === "fixed" ? "" : "none";
      vAlignRow.style.display = state.heightMode === "fixed" ? "" : "none";
    }
    for (const [value, label] of heightModes) {
      const b = el("button", "bs-seg-btn", label);
      b.type = "button";
      if (state.heightMode === value) b.classList.add("bs-active");
      listen(b, "click", () => {
        state.heightMode = value;
        for (const key of Object.keys(heightModeBtns)) heightModeBtns[key].classList.toggle("bs-active", key === value);
        syncHeightRows();
        renderPreview();
      });
      heightModeBtns[value] = b;
      heightModeRow.appendChild(b);
    }
    controls.appendChild(heightModeRow);

    controls.appendChild(heightRow);

    const vAligns = [
      ["top", "본문 위쪽"],
      ["center", "본문 가운데"],
    ];
    const vAlignBtns = {};
    for (const [value, label] of vAligns) {
      const b = el("button", "bs-seg-btn", label);
      b.type = "button";
      if (state.vAlign === value) b.classList.add("bs-active");
      listen(b, "click", () => {
        state.vAlign = value;
        for (const key of Object.keys(vAlignBtns)) vAlignBtns[key].classList.toggle("bs-active", key === value);
        renderPreview();
      });
      vAlignBtns[value] = b;
      vAlignRow.appendChild(b);
    }
    controls.appendChild(vAlignRow);
    syncHeightRows();

    // ── 푸터
    const footer = el("div", "bs-footer");
    statusLine = el("div", "bs-status", "");
    footer.appendChild(statusLine);
    const cancelBtn = el("button", "bs-btn", "닫기");
    cancelBtn.type = "button";
    listen(cancelBtn, "click", closeModal);
    footer.appendChild(cancelBtn);
    const saveBtn = el("button", "bs-btn bs-btn-primary", "PNG 저장");
    saveBtn.type = "button";
    listen(saveBtn, "click", () => {
      exportPng().catch(() => setStatus("이미지 저장에 실패했습니다."));
    });
    footer.appendChild(saveBtn);
    panel.appendChild(footer);

    listen(overlay, "mousedown", (e) => {
      if (e.target === overlay) closeModal();
    });
    listen(document, "keydown", escToClose, true);

    document.body.appendChild(overlay);
    onCleanup(() => {
      if (overlay) overlay.remove();
    });
    renderPreview();

    // 비동기 준비: 마리나라 폰트 목록 + 채팅방 이름
    fetchMarinaraFonts().then(() => {
      if (!modalOpen) return;
      rebuildFontSelect();
      if (state.fontFamilyName && marinaraFonts.has(state.fontFamilyName)) {
        ensureFamilyLoaded(state.fontFamilyName);
        document.fonts
          .load(`${state.fontSize}px "${state.fontFamilyName}"`, state.text || "발췌")
          .then(() => renderPreview())
          .catch(() => {});
      } else if (state.fontFamily.includes("RIDIBatang")) {
        ensureRidiWebfont()
          .then(() => renderPreview())
          .catch(() => {});
      }
    });
    detectChatTitle(state.chatId).then((name) => {
      if (!modalOpen) return;
      state.chatName = name;
      if (name && typeof rememberedTitle !== "string") {
        titleInput.value = name;
        state.titleText = name;
        renderPreview();
      }
      syncTitleRevert();
    });
  }

  function escToClose(e) {
    if (e.key === "Escape" && modalOpen) {
      e.stopPropagation();
      closeModal();
    }
  }

  function closeModal() {
    if (!modalOpen) return;
    modalOpen = false;
    savePrefs();
    document.removeEventListener("keydown", escToClose, true);
    if (overlay) overlay.remove();
    if (modalCleanups) runCleanups(modalCleanups);
    modalCleanups = null;
    overlay = previewCard = previewBodyWrap = previewText = previewFooter = statusLine = rulesBox = null;
  }

  function setStatus(message) {
    if (statusLine) statusLine.textContent = message;
  }

  // ──────────────────────────────────────────────
  // 카드 지오메트리 (미리보기·저장 공용 수치)
  // ──────────────────────────────────────────────
  function cardMetrics() {
    const fontSize = state.fontSize;
    return {
      padding: Math.round(fontSize * 2.1),
      lineHeight: Math.round(fontSize * 1.75),
      titleSize: Math.max(13, Math.round(fontSize * 0.78)),
      authorSize: Math.max(10, Math.round(fontSize * 0.56)),
      gapAboveDivider: Math.round(fontSize * 1.7),
      gapTitle: Math.round(fontSize * 1.05),
      gapAuthor: Math.round(fontSize * 0.45),
    };
  }
  function effectiveFooter() {
    const title = state.showTitle && state.titleText.trim() ? state.titleText.trim() : null;
    const author = state.showAuthor && state.authorText.trim() ? state.authorText.trim() : null;
    return title || author ? { title, author } : null;
  }

  // ──────────────────────────────────────────────
  // 미리보기 렌더링
  // ──────────────────────────────────────────────
  function renderPreview() {
    if (!previewCard || !previewText) return;
    const m = cardMetrics();
    const family = resolvedFontFamily();

    previewCard.style.width = `${state.cardWidth}px`;
    previewCard.style.padding = `${m.padding}px`;
    previewCard.style.borderRadius = `${state.cornerRadius}px`;
    previewCard.style.minHeight = state.heightMode === "fixed" ? `${state.cardHeight}px` : "";
    previewBodyWrap.style.justifyContent = state.heightMode === "fixed" && state.vAlign === "center" ? "center" : "flex-start";
    previewBodyWrap.style.flex = state.heightMode === "fixed" ? "1" : "0 0 auto";

    if (state.bg.mode === "image" && state.bg.imageData) {
      previewCard.style.backgroundColor = "#000";
      previewCard.style.backgroundImage = `linear-gradient(rgba(0,0,0,${state.bg.dim}), rgba(0,0,0,${state.bg.dim})), linear-gradient(rgba(255,255,255,${state.bg.bright}), rgba(255,255,255,${state.bg.bright})), url("${state.bg.imageData.src}")`;
      previewCard.style.backgroundSize = "cover, cover, cover";
      previewCard.style.backgroundPosition = "center, center, center";
      previewCard.style.backgroundRepeat = "no-repeat, no-repeat, no-repeat";
    } else {
      const base = state.bg.mode === "solid" ? state.bg.color : TEXTURES[state.bg.texture].base;
      const patternInk = hexToRgba(state.textColor, 0.08);
      const layers = [];
      const sizes = [];
      const positions = [];
      const repeats = [];
      if (state.bg.pattern === "grain") {
        const g = grainSpecFor();
        layers.push(`url("${grainTile(base, g.dark, g.light).toDataURL("image/png")}")`);
        sizes.push("256px 256px");
        positions.push("0 0");
        repeats.push("repeat");
      } else if (state.bg.pattern === "grid") {
        layers.push(`repeating-linear-gradient(to right, ${patternInk} 0 1px, transparent 1px 24px)`);
        sizes.push("auto");
        positions.push("0 0");
        repeats.push("repeat");
        layers.push(`repeating-linear-gradient(to bottom, ${patternInk} 0 1px, transparent 1px 24px)`);
        sizes.push("auto");
        positions.push("0 0");
        repeats.push("repeat");
      } else if (state.bg.pattern === "lines") {
        // 줄이 글씨 아래에 여유를 두고 깔리도록 위상을 맞춘다.
        const ruleOff = Math.round(m.lineHeight / 2 + state.fontSize * 0.71);
        layers.push(
          `repeating-linear-gradient(to bottom, transparent 0 ${m.lineHeight - 1}px, ${patternInk} ${m.lineHeight - 1}px ${m.lineHeight}px)`,
        );
        sizes.push("auto");
        positions.push(`0 ${m.padding + ruleOff - m.lineHeight + 1}px`);
        repeats.push("repeat");
      }
      previewCard.style.backgroundColor = base;
      previewCard.style.backgroundImage = layers.length ? layers.join(", ") : "none";
      previewCard.style.backgroundSize = sizes.join(", ");
      previewCard.style.backgroundPosition = positions.join(", ");
      previewCard.style.backgroundRepeat = repeats.join(", ");
    }

    previewText.style.fontFamily = family;
    previewText.style.fontSize = `${state.fontSize}px`;
    previewText.style.lineHeight = `${m.lineHeight}px`;
    previewText.style.textAlign = state.align;
    previewText.style.color = state.textColor;

    previewText.textContent = "";
    const dlgMap = state.dialogueEnabled ? buildDialogueMap(state.text) : null;
    const points = new Set([0, state.text.length]);
    for (const mk of state.marks) {
      points.add(mk.start);
      points.add(mk.end);
    }
    if (dlgMap) {
      for (let i = 1; i < dlgMap.length; i++) {
        if (dlgMap[i] !== dlgMap[i - 1]) points.add(i);
      }
      if (dlgMap.length > 0 && dlgMap[0]) points.add(0);
    }
    const sorted = [...points].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length - 1; i++) {
      const start = sorted[i];
      const end = sorted[i + 1];
      const chunk = state.text.slice(start, end);
      if (!chunk) continue;
      const type = markAt(start);
      const inDialogue = dlgMap ? dlgMap[start] === 1 : false;
      if (!type) {
        if (inDialogue) {
          const span = el("span");
          span.textContent = chunk;
          span.style.color = state.dialogueColor;
          previewText.appendChild(span);
        } else {
          previewText.appendChild(document.createTextNode(chunk));
        }
      } else {
        const span = el("span");
        span.textContent = chunk;
        if (type === CENSOR) {
          span.className = "bs-mark-censor";
        } else if (UNDERLINES[type]) {
          span.className = "bs-mark-ul";
          span.style.textDecorationColor = underlineColor(type);
          if (inDialogue) span.style.color = state.dialogueColor;
        } else {
          span.className = "bs-mark-hl";
          span.style.backgroundColor = highlightColor(type);
        }
        previewText.appendChild(span);
      }
    }

    // 작품 정보 푸터
    previewFooter.textContent = "";
    const footerInfo = effectiveFooter();
    if (footerInfo) {
      const footerAlign = state.align === "justify" ? "left" : state.align;
      previewFooter.style.display = "";
      previewFooter.style.marginTop = `${m.gapAboveDivider}px`;
      previewFooter.style.borderTop = `1px solid ${hexToRgba(state.textColor, 0.22)}`;
      previewFooter.style.paddingTop = `${m.gapTitle}px`;
      previewFooter.style.textAlign = footerAlign;
      previewFooter.style.fontFamily = family;
      if (footerInfo.title) {
        const t = el("div", "bs-card-title", footerInfo.title);
        t.style.fontSize = `${m.titleSize}px`;
        t.style.color = state.textColor;
        previewFooter.appendChild(t);
      }
      if (footerInfo.author) {
        const a = el("div", "bs-card-author", footerInfo.author);
        a.style.fontSize = `${m.authorSize}px`;
        a.style.color = hexToRgba(state.textColor, 0.55);
        a.style.marginTop = footerInfo.title ? `${m.gapAuthor}px` : "0";
        previewFooter.appendChild(a);
      }
    } else {
      previewFooter.style.display = "none";
    }
  }

  // ──────────────────────────────────────────────
  // 미리보기 안 선택 → 마크 적용
  // ──────────────────────────────────────────────
  function previewSelectionOffsets() {
    if (!previewText) return null;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!previewText.contains(range.startContainer) || !previewText.contains(range.endContainer)) return null;
    const pre = range.cloneRange();
    pre.selectNodeContents(previewText);
    pre.setEnd(range.startContainer, range.startOffset);
    const start = pre.toString().length;
    const length = range.toString().length;
    if (length <= 0) return null;
    return { start, end: start + length };
  }

  function markSelection(type) {
    const offsets = previewSelectionOffsets();
    if (!offsets) {
      setStatus("먼저 미리보기에서 글자를 드래그하세요.");
      return;
    }
    applyMark(offsets.start, offsets.end, type);
    const sel = window.getSelection();
    if (sel) sel.removeAllRanges();
    setStatus("");
    renderPreview();
  }

  // ──────────────────────────────────────────────
  // PNG 저장 (캔버스에 직접 그리기)
  // ──────────────────────────────────────────────
  /** k 위치의 글자 하나. 서로게이트 쌍(이모지 등)은 두 코드 유닛을 한 글자로 돌려준다. */
  function glyphAt(str, k) {
    const cp = str.codePointAt(k);
    return cp > 0xffff ? str.slice(k, k + 2) : str[k];
  }

  function tokenizeParagraph(paragraph, baseIndex) {
    const tokens = [];
    let i = 0;
    while (i < paragraph.length) {
      const ch = paragraph[i];
      if (/\s/.test(ch)) {
        // NBSP·\r 같은 공백 문자도 공백 토큰으로 본다. 아래 단어 루프가 \s에서 멈추므로
        // 여기서 받지 않으면 빈 토큰만 쌓이고 i가 전진하지 않아 무한 루프에 빠진다.
        tokens.push({ kind: "space", text: " ", index: baseIndex + i });
        i += 1;
      } else if (CJK_RE.test(ch)) {
        tokens.push({ kind: "cjk", text: ch, index: baseIndex + i });
        i += 1;
      } else {
        let j = i;
        while (j < paragraph.length && !/\s/.test(paragraph[j]) && !CJK_RE.test(paragraph[j])) j += 1;
        tokens.push({ kind: "word", text: paragraph.slice(i, j), index: baseIndex + i });
        i = j;
      }
    }
    return tokens;
  }

  function layoutLines(ctx, maxWidth) {
    const widthOf = (text) => ctx.measureText(text).width;
    const lines = [];
    let cursor = 0;
    const paragraphs = state.text.split("\n");
    for (const paragraph of paragraphs) {
      const tokens = tokenizeParagraph(paragraph, cursor);
      let line = [];
      let lineWidth = 0;
      const pushLine = (isParagraphEnd) => {
        while (line.length && line[line.length - 1].kind === "space") {
          lineWidth -= line.pop().width;
        }
        lines.push({ tokens: line, width: lineWidth, paragraphEnd: isParagraphEnd });
        line = [];
        lineWidth = 0;
      };
      for (const token of tokens) {
        const w = widthOf(token.text);
        const entry = { ...token, width: w };
        if (token.kind === "space" && line.length === 0) continue;
        if (lineWidth + w > maxWidth && line.length > 0 && token.kind !== "space") {
          pushLine(false);
        }
        // 한 단어가 카드 폭보다 길면 글자 단위로 강제 분할한다.
        if (entry.width > maxWidth && entry.kind === "word") {
          let piece = "";
          let pieceStart = entry.index;
          for (let k = 0; k < entry.text.length; ) {
            const glyph = glyphAt(entry.text, k);
            const next = piece + glyph;
            if (widthOf(next) > maxWidth && piece) {
              const pw = widthOf(piece);
              if (lineWidth + pw > maxWidth && line.length > 0) pushLine(false);
              line.push({ kind: "word", text: piece, index: pieceStart, width: pw });
              lineWidth += pw;
              pushLine(false);
              piece = glyph;
              pieceStart = entry.index + k;
            } else {
              piece = next;
            }
            k += glyph.length;
          }
          if (piece) {
            const pw = widthOf(piece);
            if (lineWidth + pw > maxWidth && line.length > 0) pushLine(false);
            line.push({ kind: "word", text: piece, index: pieceStart, width: pw });
            lineWidth += pw;
          }
          continue;
        }
        line.push(entry);
        lineWidth += entry.width;
      }
      pushLine(true);
      cursor += paragraph.length + 1; // 개행 문자
    }
    return lines;
  }

  function drawBackground(ctx, width, height) {
    if (state.bg.mode === "image" && state.bg.imageData) {
      const img = state.bg.imageData;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, width, height);
      const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
      if (state.bg.bright > 0) {
        ctx.fillStyle = `rgba(255,255,255,${state.bg.bright})`;
        ctx.fillRect(0, 0, width, height);
      }
      if (state.bg.dim > 0) {
        ctx.fillStyle = `rgba(0,0,0,${state.bg.dim})`;
        ctx.fillRect(0, 0, width, height);
      }
      return;
    }
    const m = cardMetrics();
    const base = state.bg.mode === "solid" ? state.bg.color : TEXTURES[state.bg.texture].base;
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);
    const patternInk = hexToRgba(state.textColor, 0.08);
    if (state.bg.pattern === "grain") {
      const g = grainSpecFor();
      const pattern = ctx.createPattern(grainTile(base, g.dark, g.light), "repeat");
      if (pattern) {
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, width, height);
      }
    } else if (state.bg.pattern === "grid") {
      ctx.fillStyle = patternInk;
      for (let gx = 0; gx <= width; gx += 24) ctx.fillRect(gx, 0, 1, height);
      for (let gy = 0; gy <= height; gy += 24) ctx.fillRect(0, gy, width, 1);
    } else if (state.bg.pattern === "lines") {
      ctx.fillStyle = patternInk;
      const ruleOff = Math.round(m.lineHeight / 2 + state.fontSize * 0.71);
      for (let ly = m.padding + ruleOff; ly < height - 4; ly += m.lineHeight) {
        ctx.fillRect(0, ly, width, 1);
      }
    }
  }

  async function exportPng() {
    setStatus("이미지를 만드는 중…");
    const family = resolvedFontFamily();
    const m = cardMetrics();
    try {
      const sample = `${state.text}${state.titleText}${state.authorText}발췌`;
      await document.fonts.load(`${state.fontSize}px ${family}`, sample);
      await document.fonts.load(`700 ${m.titleSize}px ${family}`, sample);
      await document.fonts.ready;
    } catch {
      /* 폰트 로드 실패 시 폴백 폰트로 진행 */
    }

    const scale = 2;
    const contentWidth = state.cardWidth - m.padding * 2;
    const measure = document.createElement("canvas").getContext("2d");
    measure.font = `${state.fontSize}px ${family}`;
    const lines = layoutLines(measure, contentWidth);
    const bodyHeight = Math.max(1, lines.length) * m.lineHeight;

    const footerInfo = effectiveFooter();
    let footerHeight = 0;
    if (footerInfo) {
      footerHeight = m.gapAboveDivider + 1 + m.gapTitle;
      if (footerInfo.title) footerHeight += Math.round(m.titleSize * 1.3);
      if (footerInfo.author) footerHeight += (footerInfo.title ? m.gapAuthor : 0) + Math.round(m.authorSize * 1.4);
    }

    const autoHeight = m.padding * 2 + bodyHeight + footerHeight;
    const cardHeight = state.heightMode === "fixed" ? Math.max(state.cardHeight, autoHeight) : autoHeight;
    const bodyAreaHeight = cardHeight - m.padding * 2 - footerHeight;
    const bodyOffset =
      state.heightMode === "fixed" && state.vAlign === "center" ? Math.max(0, (bodyAreaHeight - bodyHeight) / 2) : 0;

    const canvas = document.createElement("canvas");
    canvas.width = state.cardWidth * scale;
    canvas.height = cardHeight * scale;
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);

    if (state.cornerRadius > 0) {
      roundedPath(ctx, 0, 0, state.cardWidth, cardHeight, state.cornerRadius);
      ctx.clip();
    }

    drawBackground(ctx, state.cardWidth, cardHeight);

    ctx.font = `${state.fontSize}px ${family}`;
    ctx.textBaseline = "alphabetic";
    const metrics = measure.measureText("한Ag");
    const ascent = metrics.fontBoundingBoxAscent || state.fontSize * 0.82;
    const descent = metrics.fontBoundingBoxDescent || state.fontSize * 0.22;

    const dlgMap = state.dialogueEnabled ? buildDialogueMap(state.text) : null;
    const inkFor = (i) => {
      const t = markAt(i);
      if (t && HIGHLIGHTS[t]) return INK;
      return dlgMap && dlgMap[i] ? state.dialogueColor : state.textColor;
    };

    lines.forEach((line, lineIndex) => {
      const baseline = m.padding + bodyOffset + lineIndex * m.lineHeight + (m.lineHeight + ascent - descent) / 2;
      let startX = m.padding;
      let spaceExtra = 0;
      const spaceCount = line.tokens.filter((t) => t.kind === "space").length;
      if (state.align === "center") startX = m.padding + (contentWidth - line.width) / 2;
      else if (state.align === "right") startX = m.padding + contentWidth - line.width;
      else if (state.align === "justify" && !line.paragraphEnd && spaceCount > 0) {
        spaceExtra = (contentWidth - line.width) / spaceCount;
      }

      // 1차: 형광펜/검열 배경 사각형 + 밑줄 (밑줄은 이어진 구간 단위로 긋는다)
      const ulY = baseline + state.fontSize * 0.18 + 3;
      const ulThick = Math.max(1.5, state.fontSize * 0.1);
      let ulRun = null; // { color, x1, x2 }
      const flushUl = () => {
        if (!ulRun) return;
        ctx.fillStyle = ulRun.color;
        ctx.fillRect(ulRun.x1, ulY, ulRun.x2 - ulRun.x1, ulThick);
        ulRun = null;
      };
      let x = startX;
      for (const token of line.tokens) {
        const tokenWidth = token.width + (token.kind === "space" ? spaceExtra : 0);
        let cx = x;
        for (let k = 0; k < token.text.length; ) {
          const glyph = glyphAt(token.text, k);
          const chWidth = token.text.length === glyph.length ? tokenWidth : measure.measureText(glyph).width;
          const type = markAt(token.index + k);
          if (type === CENSOR) {
            flushUl();
            ctx.fillStyle = "#111111";
            ctx.fillRect(cx - 0.5, baseline - ascent - 1, chWidth + 1, ascent + descent + 2);
          } else if (type && HIGHLIGHTS[type]) {
            flushUl();
            ctx.fillStyle = highlightColor(type);
            ctx.fillRect(cx - 0.5, baseline - ascent - 3, chWidth + 1, ascent + descent + 6);
          } else if (type && UNDERLINES[type]) {
            const color = underlineColor(type);
            if (ulRun && ulRun.color === color) ulRun.x2 = cx + chWidth;
            else {
              flushUl();
              ulRun = { color, x1: cx, x2: cx + chWidth };
            }
          } else {
            flushUl();
          }
          cx += chWidth;
          k += glyph.length;
        }
        x += tokenWidth;
      }
      flushUl();

      // 2차: 글자 (검열 구간은 그리지 않고, 형광펜 위 글자는 진한 잉크색)
      x = startX;
      for (const token of line.tokens) {
        const tokenWidth = token.width + (token.kind === "space" ? spaceExtra : 0);
        if (token.kind !== "space") {
          let uniform = true;
          for (let k = 1; k < token.text.length; k++) {
            if (
              markAt(token.index + k) !== markAt(token.index) ||
              inkFor(token.index + k) !== inkFor(token.index)
            ) {
              uniform = false;
              break;
            }
          }
          if (uniform) {
            if (markAt(token.index) !== CENSOR) {
              ctx.fillStyle = inkFor(token.index);
              ctx.fillText(token.text, x, baseline);
            }
          } else {
            let cx = x;
            for (let k = 0; k < token.text.length; ) {
              const glyph = glyphAt(token.text, k);
              const chWidth = measure.measureText(glyph).width;
              if (markAt(token.index + k) !== CENSOR) {
                ctx.fillStyle = inkFor(token.index + k);
                ctx.fillText(glyph, cx, baseline);
              }
              cx += chWidth;
              k += glyph.length;
            }
          }
        }
        x += tokenWidth;
      }
    });

    // 작품 정보 푸터
    if (footerInfo) {
      const footerAlign = state.align === "justify" ? "left" : state.align;
      const alignX = (w) =>
        footerAlign === "center"
          ? m.padding + (contentWidth - w) / 2
          : footerAlign === "right"
            ? m.padding + contentWidth - w
            : m.padding;

      let y = m.padding + bodyAreaHeight + m.gapAboveDivider;
      ctx.fillStyle = hexToRgba(state.textColor, 0.22);
      ctx.fillRect(m.padding, y, contentWidth, 1);
      y += 1 + m.gapTitle;

      if (footerInfo.title) {
        ctx.font = `700 ${m.titleSize}px ${family}`;
        let title = footerInfo.title;
        if (ctx.measureText(title).width > contentWidth) {
          while (title.length > 1 && ctx.measureText(`${title}…`).width > contentWidth) title = title.slice(0, -1);
          title = `${title}…`;
        }
        ctx.fillStyle = state.textColor;
        ctx.fillText(title, alignX(ctx.measureText(title).width), y + m.titleSize);
        y += Math.round(m.titleSize * 1.3) + m.gapAuthor;
      }
      if (footerInfo.author) {
        ctx.font = `500 ${m.authorSize}px ${family}`;
        try {
          ctx.letterSpacing = `${Math.round(m.authorSize * 0.18)}px`;
        } catch {
          /* letterSpacing 미지원 브라우저 */
        }
        ctx.fillStyle = hexToRgba(state.textColor, 0.55);
        ctx.fillText(footerInfo.author, alignX(ctx.measureText(footerInfo.author).width), y + m.authorSize);
        try {
          ctx.letterSpacing = "0px";
        } catch {
          /* 무시 */
        }
      }
    }

    await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error("toBlob 실패"));
          return;
        }
        const stamp = new Date();
        const pad2 = (n) => String(n).padStart(2, "0");
        const name = `발췌_${stamp.getFullYear()}${pad2(stamp.getMonth() + 1)}${pad2(stamp.getDate())}_${pad2(stamp.getHours())}${pad2(stamp.getMinutes())}${pad2(stamp.getSeconds())}.png`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        resolve();
      }, "image/png");
    });
    setStatus("저장했습니다. 다운로드 폴더를 확인하세요.");
  }

  if (typeof marinara !== "undefined" && marinara.log) {
    marinara.log.info("발췌 스튜디오 v2가 준비되었습니다. 채팅에서 글을 드래그해 보세요.");
  }
})();

// ──────────────────────────────────────────────
// API 영수증 · 크레딧 (말랑 영수증·크레딧 확장 통합 모듈 · FRAME 「API 영수증」 쪽에 그림)
// 원본: https://github.com/tlsiddl/mallang-receipt-credit (v0.1.0) · 한글화와 FRAME 연결만 고침
// ──────────────────────────────────────────────
(() => {
  "use strict";
  /* ══════════════════════════════════════════════════════════
   *  말랑 홈 (공유판) v1.36.1 · Celestial Editorial
   *  마리나라 기본 홈(HomeBrowserHub.HomePage) 안에 새 홈을 그리고
   *  기본 내용은 숨긴다. 기본 홈의 버튼(새 채팅·최근 채팅 카드)은
   *  DOM에 그대로 남겨 두고 대신 눌러 주는 방식이라 앱 기능을 건드리지 않는다.
   * ══════════════════════════════════════════════════════════ */
  const REFRESH_MS = 60000;      // 홈이 보이는 동안 데이터 새로고침 주기
  const ACT_LIMIT = 8;           // 최근 활동 개수
  const ASL_URL = "https://aistupidlevel.info/api/v1/models?period=latest&sortBy=combined";
  const ASL_SITE = "https://aistupidlevel.info";
  const IGX_API = "https://rs.igx.kr/api/v2";      // IGX Radiosonde: 키 없는 공개 API, 5분 단위 측정
  const IGX_SITE = "https://rs.igx.kr";
  const IGX_EVERY = 10 * 60000;                     // 실시간 점수 갱신 주기(홈이 보일 때만)
  const HOME_SEL = '[data-component="HomeBrowserHub.HomePage"]';
  const HEARTS2 = `<svg class="mlh-hearts2" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 15 13" shape-rendering="crispEdges"><rect x="9" y="0" width="2" height="1" fill="#e0705c"/><rect x="12" y="0" width="2" height="1" fill="#e0705c"/><rect x="8" y="1" width="1" height="1" fill="#e0705c"/><rect x="9" y="1" width="1" height="1" fill="#ffffff"/><rect x="10" y="1" width="1" height="1" fill="#ff9a85"/><rect x="11" y="1" width="1" height="1" fill="#e0705c"/><rect x="12" y="1" width="2" height="1" fill="#ff9a85"/><rect x="14" y="1" width="1" height="1" fill="#e0705c"/><rect x="8" y="2" width="1" height="1" fill="#e0705c"/><rect x="9" y="2" width="5" height="1" fill="#ff9a85"/><rect x="14" y="2" width="1" height="1" fill="#e0705c"/><rect x="9" y="3" width="1" height="1" fill="#e0705c"/><rect x="10" y="3" width="3" height="1" fill="#ff9a85"/><rect x="13" y="3" width="1" height="1" fill="#e0705c"/><rect x="10" y="4" width="1" height="1" fill="#e0705c"/><rect x="11" y="4" width="1" height="1" fill="#ff9a85"/><rect x="12" y="4" width="1" height="1" fill="#e0705c"/><rect x="11" y="5" width="1" height="1" fill="#e0705c"/><rect x="1" y="5" width="3" height="1" fill="#e0705c"/><rect x="5" y="5" width="3" height="1" fill="#e0705c"/><rect x="0" y="6" width="1" height="1" fill="#e0705c"/><rect x="1" y="6" width="1" height="1" fill="#ffaf99"/><rect x="2" y="6" width="1" height="1" fill="#ffffff"/><rect x="3" y="6" width="1" height="1" fill="#ffaf99"/><rect x="4" y="6" width="1" height="1" fill="#e0705c"/><rect x="5" y="6" width="3" height="1" fill="#ffaf99"/><rect x="8" y="6" width="1" height="1" fill="#e0705c"/><rect x="0" y="7" width="1" height="1" fill="#e0705c"/><rect x="1" y="7" width="1" height="1" fill="#ffffff"/><rect x="2" y="7" width="6" height="1" fill="#ffaf99"/><rect x="8" y="7" width="1" height="1" fill="#e0705c"/><rect x="0" y="8" width="1" height="1" fill="#e0705c"/><rect x="1" y="8" width="7" height="1" fill="#ffaf99"/><rect x="8" y="8" width="1" height="1" fill="#e0705c"/><rect x="1" y="9" width="1" height="1" fill="#e0705c"/><rect x="2" y="9" width="5" height="1" fill="#ffaf99"/><rect x="7" y="9" width="1" height="1" fill="#e0705c"/><rect x="2" y="10" width="1" height="1" fill="#e0705c"/><rect x="3" y="10" width="3" height="1" fill="#ffaf99"/><rect x="6" y="10" width="1" height="1" fill="#e0705c"/><rect x="3" y="11" width="1" height="1" fill="#e0705c"/><rect x="4" y="11" width="1" height="1" fill="#ffaf99"/><rect x="5" y="11" width="1" height="1" fill="#e0705c"/><rect x="4" y="12" width="1" height="1" fill="#e0705c"/></svg>`;
  const MASC_BUNNY = `<img class="mlh-masc" src="data:image/png;base64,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" alt="" draggable="false">`;  // 말랑 갤 마스코트 (토끼)
  const MASC_BEAVER = `<img class="mlh-masc" src="data:image/png;base64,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" alt="" draggable="false">`;  // 말랑 갤 마스코트 (비버)

  const cleanups = [];
  const listen = (t, type, fn, opt) => { t.addEventListener(type, fn, opt); cleanups.push(() => t.removeEventListener(type, fn, opt)); };
  const store = typeof marinara !== "undefined" ? marinara.storage : null;
  /* FRAME 통합: 글꼴은 FRAME 테마 글꼴을 쓰므로 웹폰트를 따로 불러오지 않는다 */

  let prefs = {
    memo: "", memos: null, memoCur: "", memoArchive: [], shortcuts: [], actTab: "all",  // memo는 옛 단일 메모(자동 이전)
    connOrder: [], connHidden: [], connAsl: {}, connIgx: {},  // 연결 순서·숨김·점수 모델 수동 지정
    scoreSrc: "igx", igx: null,                   // 점수 출처: igx | asl | both · IGX 캐시 {at, ids, data}
    aslKey: "", aslUrl: "", aslHours: 3, asl: null,  // AI Stupid Level 키·서버 프록시 주소·갱신 주기·캐시 {at, rows}
    wid: [], cal: [],                              // 사진·달력 위젯 / 달력 일정 {id, d:"YYYY-MM-DD", t:"HH:MM", text}
  };
  let nativeView = false;        // 이번 세션에서 '기본 홈 보기'를 눌렀는지
  let root = null, backBtn = null, lastLoad = 0, loading = false, editingShorts = false, editingConns = false;
  let data = { feed: [], chars: new Map(), acts: [], conns: [], index: [], counts: {}, ok: true };
  let searchQ = "";

  /* ── 유틸 ── */
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const truthy = (v) => v === true || v === "true";
  function headers() {
    try { const s = localStorage.getItem("marinara_admin_secret")?.trim(); return s ? { "X-Admin-Secret": s } : {}; } catch { return {}; }
  }
  async function api(path) {
    const r = await fetch("/api" + path, { credentials: "same-origin", headers: headers() });
    if (!r.ok) throw new Error(path + " " + r.status);
    const j = await r.json();
    return Array.isArray(j?.items) ? j.items : j;
  }
  function ago(iso) {
    const t = Date.parse(iso || "");
    if (!t) return "";
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return "just now";
    if (m < 60) return `${m}m ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h}h ago`;
    const d = Math.round(h / 24);
    if (d < 30) return `${d}d ago`;
    return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  function charName(row) {
    try { const d = typeof row.data === "string" ? JSON.parse(row.data) : row.data; return d?.name || row.comment || "Untitled"; } catch { return row.comment || "Untitled"; }
  }
  function cleanPreview(text) {
    return String(text || "")
      .replace(/§[^§\n]{0,200}§/g, " ")        // §RP|…§ 상태줄
      .replace(/〔[^〕\n]{0,200}〕/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/[*_`#>]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  const MODE = { conversation: ["CHAT", "💬"], roleplay: ["RP", "🎭"], game: ["GAME", "🎮"] };
  const KIND_EN = { 캐릭터: "Character", 로어북: "Lorebook", 프리셋: "Preset", 페르소나: "Persona" };

  /* ── 저장 ── */
  // 1.17.2: 설정을 못 읽었으면(서버 재시작·429 등) 빈 값으로 덮어쓰지 않는다
  let mlhPrefsLoaded = !store;
  async function loadPrefs() {
    for (let mlhTry = 0; mlhTry < 4 && !mlhPrefsLoaded; mlhTry++) {
      try { const v = (await store?.get()) || {}; if (v.mallangHome) prefs = { ...prefs, ...v.mallangHome }; mlhPrefsLoaded = true; }
      catch { await new Promise((r) => setTimeout(r, 1500 * (mlhTry + 1))); }
    }
    if (!mlhPrefsLoaded) console.warn("[말랑 홈] 설정을 못 읽어서, 이번엔 저장하지 않아요 (새로고침하면 다시 읽어요)");
  }
  let saveTimer = 0;
  function savePrefs(showSaved) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      if (!mlhPrefsLoaded) return; // 1.17.2: 못 읽은 상태로는 저장 안 함
      try { await store?.patch({ mallangHome: prefs }); } catch { /* 무시 */ }
      if (showSaved) { const el = root?.querySelector(".mlh-saved"); if (el) el.textContent = "saved ♡"; }
    }, 500);
  }

  /* ── 데이터 ── */
  async function loadData(force) {
    if (loading || (!force && Date.now() - lastLoad < REFRESH_MS)) return;
    loading = true;
    try {
      const conns = await api("/connections");
      data.conns = Array.isArray(conns) ? conns : [];
      lastLoad = Date.now();
      apScan(false); crAuto();
    } catch (e) { console.warn("[영수증] 연결 목록을 읽지 못했어", e); }
    finally { loading = false; render(); }
  }

  /* ── AI Stupid Level 점수 ──
   * 공개 데이터 API(키 필요). 무료 키는 하루 10회라 기본 3시간 주기,
   * Pro 키면 1시간. 홈이 보일 때만, 캐시가 오래됐을 때만 부른다. */
  const asl = { busy: false, err: "", retryAt: 0 };
  function aslStale() {
    const at = prefs.asl?.at || 0;
    return Date.now() - at > (Number(prefs.aslHours) || 3) * 3600000;
  }
  async function loadAsl(force) {
    if (!useAsl()) return;  // 공유판: ASL 안 씀
    const key = String(prefs.aslKey || "").trim();
    const proxy = String(prefs.aslUrl || "").trim();
    if (!useAsl() || (!key && !proxy) || asl.busy) return;
    if (force) { if (Date.now() - (prefs.asl?.at || 0) < 60000) return; }
    else if (!aslStale() || Date.now() < asl.retryAt) return;
    asl.busy = true; render();
    try {
      const url = proxy ? (/[?]/.test(proxy) ? proxy : proxy.replace(/\/+$/, "") + "/models?period=latest&sortBy=combined") : ASL_URL;
      const sameOrigin = new URL(url, location.href).origin === location.origin;
      const r = await fetch(url, {
        mode: "cors",
        credentials: sameOrigin ? "same-origin" : "omit",
        headers: key && !proxy ? { Authorization: "Bearer " + key } : {},
      });
      if (r.status === 429) {
        const t = new Date(); t.setUTCHours(24, 0, 0, 0);
        asl.retryAt = t.getTime(); asl.err = "오늘 호출 한도를 다 썼어요 (한국 시간 오전 9시 초기화)";
      } else if (r.status === 401) {
        asl.retryAt = Date.now() + 6 * 3600000; asl.err = "API 키가 올바르지 않아요";
      } else if (!r.ok) {
        asl.retryAt = Date.now() + 30 * 60000; asl.err = `점수를 못 불러왔어요 (${r.status})`;
      } else {
        const ct = r.headers.get("content-type") || "";
        if (!/json/i.test(ct)) {
          asl.retryAt = Date.now() + 30 * 60000;
          asl.err = proxy ? `프록시 주소가 점수 대신 다른 페이지(${ct.split(";")[0] || "알 수 없음"})를 돌려줘요 — 서버 연결 확인 필요` : "점수 응답 형식이 달라요";
          return;
        }
        const j = await r.json();
        const rows = (j?.data || []).map((m) => ({
          id: String(m.id ?? ""), n: String(m.name || ""),
          s: typeof m.currentScore === "number" ? m.currentScore : m.score, t: m.trend || "",
        })).filter((x) => x.n && typeof x.s === "number");
        prefs.asl = { at: Date.now(), rows };
        asl.err = ""; asl.retryAt = 0;
        savePrefs();
      }
    } catch {
      asl.retryAt = Date.now() + 30 * 60000;
      asl.err = proxy ? "프록시 주소에 연결하지 못했어요" : "브라우저가 요청을 막았어요 (CORS) — 서버 프록시 주소를 넣어 주세요";
    } finally {
      asl.busy = false; render();
    }
  }
  const norm = (s) => String(s || "").toLowerCase().split("/").pop()
    .replace(/:.*$/, "").replace(/[._\s]+/g, "-")
    .replace(/-(preview|latest|exp|experimental)(?=-|$)/g, "")
    .replace(/-\d{4}-?\d{2}-?\d{2}$/, "").replace(/-+/g, "-").replace(/^-|-$/g, "");
  // 모델 이름 짝 찾기: 같으면 바로, 아니면 앞부분이 같은 것 (내 이름이 더 길면 가장 긴 것, 사이트 이름이 더 길면 가장 짧은 것)
  const SAME_TAIL = /^(-(\d+|thinking|high|low|medium|beta|v\d+))+$/;
  function matchName(model, names, pin) {
    if (pin === "none") return null;
    if (pin) return pin;
    const m = norm(model);
    if (!m) return null;
    let best = null, bestLen = 0, loose = null, looseLen = Infinity;
    for (const name of names) {
      const n = norm(name);
      if (n === m) return name;
      // 남는 꼬리가 날짜·숫자·thinking 같은 변형일 때만 같은 모델로 봄 (flash ↔ flash-lite 같은 오매칭 방지)
      if (m.startsWith(n + "-") && SAME_TAIL.test(m.slice(n.length)) && n.length > bestLen) { best = name; bestLen = n.length; }
      if (n.startsWith(m + "-") && SAME_TAIL.test(n.slice(m.length)) && n.length < looseLen) { loose = name; looseLen = n.length; }
    }
    return best || loose;
  }
  function aslFor(c) {
    const rows = prefs.asl?.rows;
    if (!rows?.length) return null;
    const n = matchName(c.model, rows.map((r) => r.n), prefs.connAsl?.[c.id]);
    return n ? rows.find((r) => r.n === n) || null : null;
  }
  function igxFor(c) {
    const ids = prefs.igx?.ids;
    if (!ids?.length) return null;
    const pin = prefs.connIgx?.[c.id];
    let id = matchName(c.model, ids, pin);
    if (!(id && prefs.igx.data?.[id]) && pin !== "none" && !pin) { const g = igxGuess(c.model); if (g && prefs.igx.data?.[g]) id = g; }
    const d = id ? prefs.igx.data?.[id] : null;
    return d && typeof d.s === "number" ? { id, ...d } : null;
  }
  const useIgx = () => true;     // 공유판: 점수는 IGX 실시간만 (키 필요 없음)
  const useAsl = () => false;
  const STATE = { OPERATIONAL: "OK", DEGRADED: "Slow", IMPACTED: "Impacted", CRITICAL: "Critical", UNSTABLE: "Unstable", INACTIVE: "Idle" };

  /* ── IGX Radiosonde 실시간 점수 ──
   * 목록 1번 + 내 연결과 짝이 맞는 모델만 하나씩(0.4초 간격, 초당 3회 제한 안쪽).
   * 브라우저가 막으면 서버 프록시(/asl-proxy/igx/…)로 자동 우회. */
  const igx = { busy: false, err: "", retryAt: 0, via: "" };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function igxGet(path) {
    const relay = String(prefs.igxUrl || "").trim().replace(/\/+(?:models)?\/?(?:\?.*)?$/, "").replace(/\/+$/, "");   // /models를 붙여 넣어도 중계 기본 주소로 정규화
    const bases = relay && !/[?#]/.test(relay) ? [relay, IGX_API] : [IGX_API];
    if (igx.via && bases.includes(igx.via)) bases.sort((x, y) => (y === igx.via) - (x === igx.via));
    let last = null;
    for (const base of bases) {
      try {
        const same = new URL(base, location.href).origin === location.origin;
        const r = await fetch(base + path, { credentials: same ? "same-origin" : "omit", cache: "no-store" });
        if (!r.ok || !/json/i.test(r.headers.get("content-type") || "")) { last = new Error(`${base}${path}: HTTP ${r.status}, content-type=${r.headers.get("content-type") || "없음"}`); continue; }
        const j = await r.json();
        igx.via = base;
        return j;
      } catch (e) { last = e; }
    }
    throw last || new Error("fail");
  }
  // 공식 API 별명 → IGX 이름 (IGX에 그 이름이 없을 때만 씀 · 바뀌면 편집에서 직접 적으면 됨)
  const IGX_ALIAS = { "deepseek-flash": "deepseek-v4.1-flash" };
  const igxGuess = (model) => { const g = String(model || "").toLowerCase().split("/").pop().replace(/:.*$/, "").trim(); return IGX_ALIAS[g] || g || null; };
  async function loadIgx(force) {
    if (!useIgx() || igx.busy || !data.conns.length) return;
    const at = prefs.igx?.at || 0;
    if (force) { if (Date.now() - at < 60000) return; }
    else if (Date.now() - at < IGX_EVERY || Date.now() < igx.retryAt) return;
    igx.busy = true; render();
    try {
      const list = await igxGet("/models");
      // IGX /models 목록엔 사이트에 있는 모델이 다 실리지 않아서(예: gemini-3.8-flash),
      // 목록에서 못 찾으면 내 모델 이름 그대로(앞의 google/ 등 떼고) 한 번 물어봄 — 없으면 404라 건너뜀
      if (list?.success !== true || !Array.isArray(list?.data)) throw new Error("/models 응답 형식이 올바르지 않아");
      const listed = list.data.filter((x) => typeof x === "string");
      const ids = [...new Set([...listed, ...(prefs.igx?.extra || [])])];
      const hidden = new Set(prefs.connHidden || []);
      const want = new Set();
      for (const c of data.conns) {
        if (hidden.has(c.id)) continue;
        const pin = prefs.connIgx?.[c.id];
        const id = matchName(c.model, ids, pin) || (pin === "none" ? null : igxGuess(c.model));
        if (id) want.add(id);
      }
      const out = {};
      let n = 0;
      for (const id of want) {
        if (n++) await sleep(400);
        try {
          const d = (await igxGet("/simple/" + encodeURIComponent(id)))?.data;
          if (d && typeof d.score === "number") out[id] = { s: d.score, st: d.status || "", lat: d.latency, tps: d.tps, at: d.measuredAt };
        } catch { /* 한 모델 실패는 건너뜀 */ }
      }
      const extra = [...new Set([...(prefs.igx?.extra || []), ...Object.keys(out)])].filter((x) => !listed.includes(x)).slice(-60);
      prefs.igx = { at: Date.now(), ids: [...new Set([...listed, ...extra])], extra, data: out };
      igx.err = ""; igx.retryAt = 0;
      savePrefs();
    } catch (e) {
      const relay = String(prefs.igxUrl || "").trim();
      igx.retryAt = Date.now() + (relay ? 10 : 60) * 60000;
      igx.err = relay ? `중계 점수 조회 실패: ${String(e?.message || e).slice(0, 220)}` : "";   // 실제 실패 사유 표시
    } finally {
      igx.busy = false; render();
    }
  }
  const scoreCls = (s) => (s >= 80 ? "s-blue" : s >= 60 ? "s-yellow" : s >= 40 ? "s-orange" : "s-red");
  const TREND = { up: "↑", down: "↓" };

  /* ── 연결 순서·숨김 ── */
  function orderedConns() {
    const byId = new Map(data.conns.map((c) => [c.id, c]));
    if (!prefs.connOrder?.length) {
      const curId = data.feed[0]?.chat?.connectionId || "";
      return data.conns.slice().sort((x, y) => (y.id === curId) - (x.id === curId) || truthy(y.isDefault) - truthy(x.isDefault));
    }
    const ids = prefs.connOrder.filter((id) => byId.has(id));
    for (const c of data.conns) if (!ids.includes(c.id)) ids.push(c.id);
    return ids.map((id) => byId.get(id));
  }
  function moveConn(id, dir) {
    const ids = orderedConns().map((c) => c.id);
    const i = ids.indexOf(id), j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    prefs.connOrder = ids;
  }

  /* ── 기본 홈 버튼 대신 누르기 ── */
  // FRAME 통합: 기본 홈 대신 FRAME 「API 영수증」 쪽(.mf-rcv__body)에 붙인다. 그 쪽이 닫혀 있으면 떼어 둔다.
  function home() { const b = document.querySelector(".mf-rcv__body"); return b && !b.closest("[hidden]") ? b : null; }
  function openChat(chat, index) {
    const h = home();
    const card = h?.querySelector(`[data-recent-chat-index="${index}"]`);
    if (card && (!chat.name || card.textContent.includes(chat.name))) { card.click(); return; }
    const side = document.querySelector(`[data-chat-id="${CSS.escape(chat.id)}"]`);
    if (side) { side.click(); return; }
    if (card) { card.click(); return; }
    alert("이 채팅은 왼쪽 채팅 목록에서 열어 주세요 ♡");
  }
  /* ── 상단 바 버튼 대신 누르기 (캐릭터·페르소나·로어북·프리셋·연결·설정·채팅 목록) ── */
  function topBtn(key) { return document.querySelector(`[data-topbar-hover-key="${key}"]`); }
  function openPanel(key) {
    const b = topBtn(key);
    if (!b) return false;
    if (b.getAttribute("aria-pressed") !== "true") b.click();
    return true;
  }
  const visibleInputs = () => [...document.querySelectorAll('input[type="text"], input[type="search"], input:not([type])')]
    .filter((i) => !root?.contains(i) && i.offsetParent !== null);
  function fillInput(inp, q) {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    set ? set.call(inp, q) : (inp.value = q);
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    inp.focus();
  }
  function openPanelSearch(key, q) {
    const before = new Set(visibleInputs());
    if (!openPanel(key)) { alert("상단 바 버튼을 찾지 못했어요"); return; }
    let n = 0;
    const tick = () => {
      const found = visibleInputs().find((i) => !before.has(i) && /검색|search|찾/i.test(i.placeholder || ""))
        || visibleInputs().find((i) => /검색|search|찾/i.test(i.placeholder || "") && i.closest("[class*=panel], aside, [role=dialog]"));
      if (found) { fillInput(found, q); return; }
      if (++n < 15) setTimeout(tick, 100);
    };
    setTimeout(tick, 120);
  }
  function openChatById(id, name) {
    const fi = data.feed.findIndex((f) => f.chat.id === id);
    if (fi >= 0) { openChat(data.feed[fi].chat, fi); return; }
    const side = () => document.querySelector(`[data-chat-id="${CSS.escape(id)}"]`);
    if (side()) { side().click(); return; }
    openPanelSearch("chats", name);
    let n = 0;
    const tick = () => { const el = side(); if (el) { el.click(); return; } if (++n < 20) setTimeout(tick, 120); };
    setTimeout(tick, 200);
  }
  function searchResults() {
    const q = searchQ.trim().toLowerCase();
    if (!q) return [];
    return data.index.filter((x) => x.name.toLowerCase().includes(q))
      .sort((a, b) => (a.name.toLowerCase().startsWith(q) ? 0 : 1) - (b.name.toLowerCase().startsWith(q) ? 0 : 1))
      .slice(0, 8);
  }
  function searchResHTML() {
    if (!searchQ.trim()) return "";
    const r = searchResults();
    if (!r.length) return `<div class="mlh-sres"><div class="mlh-empty">No results ♡</div></div>`;
    return `<div class="mlh-sres">${r.map((x, i) => `<button type="button" class="mlh-sitem" data-sr="${i}"><span class="mlh-skind" data-k="${x.k}">${esc(x.sub)}</span><span class="mlh-sname">${esc(x.name)}</span></button>`).join("")}</div>`;
  }
  function updateSearch() {
    const box = root?.querySelector(".mlh-sres-wrap");
    if (box) box.innerHTML = searchResHTML();
  }
  const RAIL = [["characters", "Chars"], ["personas", "Persona"], ["lorebooks", "Lore"], ["presets", "Preset"], ["connections", "LLM"], ["settings", "Settings"]];
  function railHTML() {
    return `<nav class="mlh-rail" aria-label="빠른 이동">${RAIL.map(([k, label]) => {
      return `<button type="button" class="mlh-railbtn" data-rail="${k}"><span class="mlh-railico" data-ri="${k}"></span><span class="mlh-raillbl">${label}</span></button>`;
    }).join("")}</nav>`;
  }
  function newChat(mode) {
    const btn = home()?.querySelector(`[data-home-chat-mode="${mode}"]`);
    if (btn) btn.click();
    else alert("기본 홈의 새 채팅 버튼을 찾지 못했어요. '기본 홈 보기'로 열어 주세요.");
  }

  /* ── 확장 바로가기: 화면에 떠 있는 확장 버튼 찾기 ── */
  function labelOf(el) {
    const raw = [el.getAttribute("data-dock-label"), el.getAttribute("aria-label"), el.getAttribute("title"), el.getAttribute("data-title"), el.textContent]
      .map((s) => String(s || "").replace(/\s+/g, " ").trim())
      .find((s) => s && s.length <= 40 && /[가-힣A-Za-z]/.test(s));
    return raw ? raw.replace(/\s*(열기|닫기|열기\/닫기|창 열기|패널 열기)$/g, "").slice(0, 24) : "";
  }
  function isLauncher(el) {
    if (!(el instanceof HTMLElement) || el.closest(".mlh-root, .mlh-back")) return false;
    if (el.dataset.dockManaged === "1") return true;
    if (el.closest("[data-dock-own]")) return false;
    const st = getComputedStyle(el);
    if (st.position !== "fixed" || st.display === "none" || st.visibility === "hidden") return false;
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.width > 96 || r.height < 24 || r.height > 96) return false;
    return el.tagName === "BUTTON" || el.tagName === "A" || el.getAttribute("role") === "button" || st.cursor === "pointer";
  }
  function launchers() {
    const out = new Map();
    for (const el of document.querySelectorAll('body > *, body > * > *, body > * > * > *, [data-dock-managed="1"]')) {
      if (!isLauncher(el)) continue;
      const label = labelOf(el);
      if (label && !out.has(label)) out.set(label, el);
    }
    return out;
  }
  function iconOf(el) {
    const g = el?.querySelector("svg, img");
    if (!g) return '<i class="mlh-pxi"></i>';
    const c = g.cloneNode(true);
    c.removeAttribute("id"); c.removeAttribute("class"); c.removeAttribute("style");
    return c.outerHTML;
  }
  function launch(label) {
    const el = launchers().get(label);
    if (!el) { alert(`'${label}' 확장 버튼을 찾지 못했어요. 확장이 켜져 있는지 확인해 주세요.`); return; }
    const o = { bubbles: true, cancelable: true, composed: true, view: window };
    try { el.dispatchEvent(new PointerEvent("pointerdown", { ...o, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1 })); } catch { /* 무시 */ }
    try { el.dispatchEvent(new MouseEvent("mousedown", { ...o, button: 0, buttons: 1 })); } catch { /* 무시 */ }
    try { el.dispatchEvent(new PointerEvent("pointerup", { ...o, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0 })); } catch { /* 무시 */ }
    try { el.dispatchEvent(new MouseEvent("mouseup", { ...o, button: 0 })); } catch { /* 무시 */ }
    el.click();
  }

  /* ── 누들·슬럽 같은 홈 브라우저 탭(다운로드한 인터페이스) ── */
  function browserTabs() {
    const list = document.querySelector('[data-component="HomeBrowserHub.TabList"]');
    if (!list) return [];
    return Array.from(list.querySelectorAll('[role="tab"][id^="marinara-home-tab-"]'))
      .filter((b) => !/-(home|professor)$/.test(b.id))
      .map((b) => ({
        id: b.id,
        label: (b.textContent || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim(),  // 탭에 보이는 이름 그대로
        icon: b.querySelector("img")?.getAttribute("src") || "",
        fresh: !!b.querySelector('[data-component$="RefreshBadge"]'),
      }))
      .filter((t) => t.label);
  }
  function openBrowserTab(id) {
    const b = document.getElementById(id);
    if (b) b.click();
    else alert("탭을 찾지 못했어요. 새로고침 후 다시 눌러 주세요.");
  }

  /* ── 그리기 ── */
  function dateLine() {
    const d = new Date();
    const day = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    const time = d.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
    return `${day} · ${time}`;
  }
  function chatsHTML() {
    if (!data.feed.length) return `<div class="mlh-empty">No chats yet. Start a NEW STORY above ♡</div>`;
    return `<div class="mlh-chats">${data.feed.slice(0, 3).map(({ chat, latestMessage }, i) => {
      const c = data.chars.get(chat.characterIds?.[0]);
      const [modeLabel] = MODE[chat.mode] || ["CHAT"];
      const ava = c?.avatar
        ? `<img class="mlh-ava" src="${esc(c.avatar)}" alt="" loading="lazy">`
        : `<span class="mlh-ava">${esc((c?.name || chat.name || "?").slice(0, 1))}</span>`;
      const prev = cleanPreview(latestMessage?.content) || "No messages yet";
      return `<button type="button" class="mlh-chat" data-i="${i}"><span class="mlh-ava-wrap">${ava}<i class="mlh-online"></i></span><span class="mlh-chat-body">
        <span class="mlh-chat-top"><span class="mlh-chat-name">${esc(chat.name || c?.name || "Chat")}</span><span class="mlh-badge">${modeLabel}</span><span class="mlh-chat-ago">${esc(ago(latestMessage?.createdAt || chat.lastMessageAt || chat.updatedAt))}</span></span>
        <span class="mlh-chat-prev">${esc(prev)}</span>
      </span></button>`;
    }).join("")}</div>`;
  }
  function actsHTML() {
    const tab = prefs.actTab;
    const fold = prefs.actFold === true;
    const list = data.acts.filter((a) => tab === "all" || a.kind === tab).slice(0, fold ? 4 : ACT_LIMIT);
    const tabs = [["all", "ALL"], ["캐릭터", "CHAR"], ["로어북", "LORE"], ["프리셋", "PRESET"]]
      .map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${tab === k}">${l}</button>`).join("");
    const items = list.length
      ? `<ul class="mlh-acts">${list.map((a) => `<li class="mlh-act" data-k="${esc(a.kind)}"><span class="mlh-act-ico">${a.ico}</span>
          <span class="mlh-act-main"><span class="mlh-act-name">${esc(a.name)}</span><span class="mlh-act-sub">${KIND_EN[a.kind] || a.kind} · ${a.isNew ? "new" : "edited"}</span></span>
          <span class="mlh-act-time">${esc(ago(a.at))}</span></li>`).join("")}</ul>`
      : `<div class="mlh-empty">No recent activity.</div>`;
    return `<div class="mlh-card-head mlh-has-wb"><h2 class="mlh-card-title" data-ico="star">Recent Activity</h2><span class="mlh-tabs">${tabs}</span><span class="mlh-winbtns"><button type="button" class="mlh-wb" data-wb="min" data-act="act-fold" aria-pressed="${fold}" title="접기 (4개)" aria-label="접기"></button><button type="button" class="mlh-wb" data-wb="max" data-act="act-unfold" aria-pressed="${!fold}" title="펴기 (8개)" aria-label="펴기"></button><i class="mlh-wb" data-wb="x"></i></span></div>${items}`;
  }
  let openConn = null;           // 펼쳐 본 연결 id
  function aslFootHTML() {
    const lines = [];
    if (useIgx()) {
      const src = `<a href="${IGX_SITE}" target="_blank" rel="noopener">IGX Radiosonde</a>`;
      if (igx.busy && (prefs.igx?.at || String(prefs.igxUrl || "").trim())) lines.push(`Loading live scores… · ${src}`);
      else if (igx.err) lines.push(`${esc(igx.err)} · ${src}`);
      else if (prefs.igx?.at) lines.push(`LIVE ${src} · updated ${esc(ago(new Date(prefs.igx.at).toISOString()))}`);
    }
    if (useAsl()) {
      const src = `<a href="${ASL_SITE}" target="_blank" rel="noopener">AI Stupid Level</a>`;
      if (!String(prefs.aslKey || "").trim() && !String(prefs.aslUrl || "").trim()) lines.push(`Add a key or proxy in Edit to see ${src}`);
      else if (asl.busy) lines.push(`Loading ${src}…`);
      else if (asl.err) lines.push(`${esc(asl.err)} · ${src}`);
      else if (prefs.asl?.at) lines.push(`${prefs.scoreSrc === "both" ? "ASL" : "Score"} ${src} · updated ${esc(ago(new Date(prefs.asl.at).toISOString()))}`);
    }
    return lines.length ? `<div class="mlh-asl-foot">${lines.map((l) => `<div>${l}</div>`).join("")}</div>` : "";
  }
  function pillsHTML(c) {
    const both = false, out = [];
    if (useIgx()) {
      const g = igxFor(c);
      if (g) out.push(`<span class="mlh-score ${scoreCls(g.s)}" title="IGX LIVE · ${esc(g.id)} · ${esc(STATE[g.st] || g.st || "")}">${both ? "<b>LIVE</b>" : ""}${Math.round(g.s)}</span>`);
    }
    if (useAsl()) {
      const sc = aslFor(c);
      if (sc) out.push(`<span class="mlh-score ${scoreCls(sc.s)}" title="AI Stupid Level · ${esc(sc.n)}">${both ? "<b>ASL</b>" : ""}${Math.round(sc.s)}${TREND[sc.t] ? `<i>${TREND[sc.t]}</i>` : ""}</span>`);
    }
    return out.join("");
  }
  function scoreRowsHTML(c) {
    const rows = [];
    const g = useIgx() ? igxFor(c) : null;
    if (g) {
      const lat = typeof g.lat === "number" ? (g.lat >= 50 ? `${Math.round(g.lat)}ms` : `${g.lat.toFixed(2)}s`) : "-";
      rows.push(`<div class="mlh-conn-row"><span>Live status</span><span><a href="${IGX_SITE}" target="_blank" rel="noopener">${esc(STATE[g.st] || g.st || "-")} · ${Math.round(g.s)} pts</a></span></div>`);
      rows.push(`<div class="mlh-conn-row"><span>Latency · Speed</span><span>${esc(lat)} · ${typeof g.tps === "number" ? g.tps.toFixed(1) : "-"} tok/s</span></div>`);
    }
    const sc = useAsl() ? aslFor(c) : null;
    if (sc) rows.push(`<div class="mlh-conn-row"><span>ASL score</span><span><a href="${ASL_SITE}/models/${encodeURIComponent(sc.id)}" target="_blank" rel="noopener">${esc(sc.n)} · ${Math.round(sc.s)} pts${sc.t === "up" ? " ↑" : sc.t === "down" ? " ↓" : ""}</a></span></div>`);
    return rows.join("");
  }
  function connEditHTML() {
    const hidden = new Set(prefs.connHidden || []);
    const all = orderedConns();
    const list = [...all.filter((c) => !hidden.has(c.id)), ...all.filter((c) => hidden.has(c.id))];  // 숨긴 건 아래로
    const aslNames = useAsl() ? (prefs.asl?.rows || []).map((r) => r.n).sort((x, y) => x.localeCompare(y)) : [];
    const igxNames = useIgx() ? (prefs.igx?.ids || []).slice().sort((x, y) => x.localeCompare(y)) : [];
    const pick = (c, names, pins, label, attr) => {
      if (!names.length) return "";
      const pin = pins?.[c.id] || "";
      const auto = !pin ? matchName(c.model, names, null) : null;
      return `<select class="mlh-input mlh-cedit-asl" ${attr}="${esc(c.id)}" aria-label="${label} 점수 모델">
        <option value=""${!pin ? " selected" : ""}>${label}: auto${!pin ? (auto ? ` (${esc(auto)})` : " (not found)") : ""}</option>
        <option value="none"${pin === "none" ? " selected" : ""}>${label}: hide</option>
        ${names.map((n) => `<option value="${esc(n)}"${pin === n ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
    };
    const body = list.map((c) => `<div class="mlh-cedit-row${hidden.has(c.id) ? " is-hidden" : ""}" data-cid="${esc(c.id)}">
        <span class="mlh-cedit-handle" title="끌어서 순서 바꾸기" aria-label="끌어서 순서 바꾸기">⠿</span>
        <label class="mlh-cedit-main"><input type="checkbox" data-cshow="${esc(c.id)}" ${hidden.has(c.id) ? "" : "checked"}>
          <span class="mlh-cedit-txt"><span class="mlh-conn-name">${esc(c.name || "Connection")}</span><span class="mlh-conn-model">${esc(c.model || "")}</span></span></label>
        <input type="text" class="mlh-input mlh-cedit-asl" list="mlh-igx-ids" data-cigx="${esc(c.id)}" data-fk="cigx-${esc(c.id)}" value="${esc(prefs.connIgx?.[c.id] || "")}" placeholder="LIVE: auto${(() => { const a = matchName(c.model, igxNames, null) || (prefs.igx?.data?.[igxGuess(c.model)] ? igxGuess(c.model) : ""); return a ? ` (${esc(a)})` : " (not found)"; })()}" aria-label="IGX 모델 이름 (비우면 자동, none이면 안 보기)" autocomplete="off" spellcheck="false">${pick(c, aslNames, prefs.connAsl, "ASL", "data-casl")}
      </div>`).join("");
    const src = `<div class="mlh-asl-set"><div class="mlh-asl-set-title">실시간 점수 중계 주소 (선택)</div>
        <input type="text" class="mlh-input" data-fk="igxurl" data-igxurl placeholder="예: https://내이름.workers.dev" value="${esc(prefs.igxUrl || "")}" autocomplete="off" spellcheck="false">
        <div class="mlh-asl-hint">비워 두면 점수 없이 연결 목록만 보여요 · 넣는 법은 설명서 참고 ♡</div>
        ${igx.err ? `<div class="mlh-asl-hint is-err">${esc(igx.err)}</div>` : ""}</div>`;
    const set = !useAsl() ? src : src + `<div class="mlh-asl-set">
        <div class="mlh-asl-set-title">AI Stupid Level 점수</div>
        <input type="text" class="mlh-input" data-fk="aslurl" data-aslurl placeholder="서버 프록시 주소 (예: /asl-proxy)" value="${esc(prefs.aslUrl || "")}" autocomplete="off" spellcheck="false">
        <input type="password" class="mlh-input" data-fk="aslkey" data-aslkey placeholder="asl_live_… API 키 (프록시를 쓰면 비워 두기)" value="${esc(prefs.aslKey || "")}" autocomplete="off" spellcheck="false">
        <div class="mlh-asl-set-row">
          <select class="mlh-input" data-aslhours>
            <option value="3"${Number(prefs.aslHours) !== 1 ? " selected" : ""}>3시간마다 (무료 키)</option>
            <option value="1"${Number(prefs.aslHours) === 1 ? " selected" : ""}>1시간마다 (Pro 키)</option>
          </select>
          <button type="button" class="mlh-link" data-act="asl-now">지금 갱신</button>
        </div>
        <div class="mlh-asl-hint">키는 <a href="${ASL_SITE}/account/data-keys" target="_blank" rel="noopener">여기</a>에서 무료로 만들 수 있어요. 무료 키는 하루 10회까지라 3시간 주기를 써 주세요. 브라우저가 막으면 서버 프록시 주소를 위 칸에 넣어 주세요.</div>
        ${asl.err ? `<div class="mlh-asl-hint is-err">${esc(asl.err)}</div>` : ""}
      </div>`;
    return `<div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="signal">My LLMs</h2><button type="button" class="mlh-link" data-act="conns-done">Done</button></div>
      <div class="mlh-cedit">${body || `<div class="mlh-empty">No connections yet.</div>`}</div>${set}
      <datalist id="mlh-igx-ids"><option value="none">hide</option>${igxNames.map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>`;
  }
  function connHTML() {
    if (editingConns) return connEditHTML();
    const chat = data.feed[0]?.chat;
    const curId = chat?.connectionId || "";
    const hidden = new Set(prefs.connHidden || []);
    const all = orderedConns();
    const conns = all.filter((c) => !hidden.has(c.id));
    const host = (u) => { try { return new URL(u).host; } catch { return u || "-"; } };
    const hid = all.length - conns.length;
    const head = `<div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="signal">My LLMs</h2><span class="mlh-count">${conns.length}${hid ? ` · hidden ${hid}` : ""}</span><button type="button" class="mlh-link" data-act="conns-edit">Edit</button></div>`;
    if (!all.length) return head + `<div class="mlh-empty">No connections yet.</div>`;
    const note = curId === "random" ? `<div class="mlh-empty" style="padding-top:0">Your latest chat uses a <b>random</b> connection.</div>` : "";
    const list = conns.length ? `<div class="mlh-conns">${conns.map((c) => {
      const tags = [c.id === curId ? "NOW" : "", truthy(c.isDefault) ? "DEFAULT" : "", truthy(c.useForRandom) ? "RANDOM" : ""].filter(Boolean)
        .map((t) => `<span class="mlh-badge">${t}</span>`).join("");
      const score = pillsHTML(c);
      const gv = useIgx() ? igxFor(c)?.s : (useAsl() ? aslFor(c)?.s : null);
      const gauge = gv != null ? `<span class="mlh-gauge ${scoreCls(gv)}" style="--v:${Math.max(0, Math.min(100, Math.round(gv)))}%" title="score ${Math.round(gv)}"><i></i></span>` : "";
      const open = openConn === c.id;
      const detail = open ? `<div class="mlh-conn-detail">
          <div class="mlh-conn-row"><span>Model</span><span>${esc(c.model || "-")}</span></div>
          <div class="mlh-conn-row"><span>Provider</span><span>${esc(c.provider || "-")}</span></div>
          ${c.baseUrl ? `<div class="mlh-conn-row"><span>Host</span><span>${esc(host(c.baseUrl))}</span></div>` : ""}
          ${c.maxContext ? `<div class="mlh-conn-row"><span>Context</span><span>${esc(Number(c.maxContext).toLocaleString("en-US"))}</span></div>` : ""}
          ${scoreRowsHTML(c)}
        </div>` : "";
      return `<div role="button" tabindex="0" aria-expanded="${open}" class="mlh-conn${open ? " is-open" : ""}${c.id === curId ? " is-cur" : ""}" data-conn="${esc(c.id)}">
          <span class="mlh-conn-top"><span class="mlh-conn-name">${esc(c.name || "Connection")}</span>${score}${tags}<span class="mlh-conn-caret">${open ? "▴" : "▾"}</span></span>
          <span class="mlh-conn-model">${esc(c.model || "")}</span>${gauge}${detail}</div>`;
    }).join("")}</div>` : `<div class="mlh-empty">All connections are hidden. Turn them back on in Edit.</div>`;
    return head + note + list + aslFootHTML();
  }
  /* ── 메모 여러 장 + 보관함 ── */
  const MEMO_MAX = 8;
  let memoView = "edit";
  const newMemoId = () => "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  function ensureMemos() {
    if (!Array.isArray(prefs.memos) || !prefs.memos.length) prefs.memos = [{ id: newMemoId(), text: prefs.memo || "", at: Date.now() }];
    if (!Array.isArray(prefs.memoArchive)) prefs.memoArchive = [];
    if (!prefs.memos.some((m) => m.id === prefs.memoCur)) prefs.memoCur = prefs.memos[0].id;
  }
  const curMemo = () => prefs.memos.find((m) => m.id === prefs.memoCur) || prefs.memos[0];
  const memoTitle = (t) => (String(t || "").split("\n").find((l) => l.trim()) || "").trim().slice(0, 10) || "New memo";
  function memoHTML() {
    ensureMemos();
    if (memoView === "archive") {
      const list = prefs.memoArchive.slice().sort((a, b) => (b.archivedAt || 0) - (a.archivedAt || 0));
      const body = list.length
        ? `<ul class="mlh-march">${list.map((m) => `<li>
            <div class="mlh-march-main"><b>${esc(memoTitle(m.text))}</b><span>${esc(String(m.text || "").replace(/\s+/g, " ").slice(0, 90))}</span><em>${esc(ago(new Date(m.archivedAt || m.at || Date.now()).toISOString()))} saved</em></div>
            <div class="mlh-march-act"><button type="button" class="mlh-link" data-mrestore="${esc(m.id)}">Restore</button><button type="button" class="mlh-link" data-mdel="${esc(m.id)}">Delete</button></div>
          </li>`).join("")}</ul>`
        : `<div class="mlh-empty">No saved memos yet.</div>`;
      return `<div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="pencil">Memo Archive</h2><button type="button" class="mlh-link" data-act="memo-back">Back</button></div>${body}`;
    }
    const cur = curMemo();
    const tabs = prefs.memos.map((m) => `<button type="button" class="mlh-mtab${m.id === cur.id ? " is-cur" : ""}" data-mtab="${esc(m.id)}">${esc(memoTitle(m.text))}</button>`).join("")
      + (prefs.memos.length < MEMO_MAX ? `<button type="button" class="mlh-mtab mlh-mtab-add" data-act="memo-new" title="New memo" aria-label="New memo">＋</button>` : "");
    const n = prefs.memoArchive.length;
    return `<div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="pencil">Memo</h2><span class="mlh-saved"></span><button type="button" class="mlh-link" data-act="memo-archive-view">Archive${n ? ` ${n}` : ""}</button></div>
      <div class="mlh-mtabs">${tabs}</div>
      <div class="mlh-memowrap"><textarea class="mlh-memo" data-fk="memo" placeholder="여기에 무엇이든 적어보세요.&#10;이 공간은, 당신의 작은 기록을 위한 곳이에요. ♡">${esc(cur.text)}</textarea></div>
      <div class="mlh-mfoot"><button type="button" class="mlh-link" data-act="memo-archive">SAVE ♡</button></div>`;
  }
  function memoAct(act, id) {
    ensureMemos();
    if (act === "memo-new") {
      if (prefs.memos.length >= MEMO_MAX) return;
      const m = { id: newMemoId(), text: "", at: Date.now() };
      prefs.memos.push(m); prefs.memoCur = m.id;
    } else if (act === "memo-archive") {
      const cur = curMemo();
      prefs.memos = prefs.memos.filter((m) => m.id !== cur.id);
      if (String(cur.text || "").trim()) prefs.memoArchive.push({ ...cur, archivedAt: Date.now() });   // 빈 메모는 그냥 닫기
      if (!prefs.memos.length) prefs.memos = [{ id: newMemoId(), text: "", at: Date.now() }];
      prefs.memoCur = prefs.memos[Math.max(0, prefs.memos.length - 1)].id;
    } else if (act === "memo-archive-view") memoView = "archive";
    else if (act === "memo-back") memoView = "edit";
    else if (act === "tab") prefs.memoCur = id;
    else if (act === "restore") {
      if (prefs.memos.length >= MEMO_MAX) { alert(`메모는 ${MEMO_MAX}장까지 펼쳐 둘 수 있어요. 하나를 보관한 뒤 꺼내 주세요.`); return; }
      const m = prefs.memoArchive.find((x) => x.id === id);
      if (!m) return;
      prefs.memoArchive = prefs.memoArchive.filter((x) => x.id !== id);
      const { archivedAt, ...rest } = m;
      prefs.memos.push(rest); prefs.memoCur = rest.id; memoView = "edit";
    } else if (act === "delete") {
      if (!confirm("이 메모를 완전히 지울까요? 되돌릴 수 없어요.")) return;
      prefs.memoArchive = prefs.memoArchive.filter((x) => x.id !== id);
    }
    savePrefs(); render();
    if (act === "memo-new") root?.querySelector(".mlh-memo")?.focus();
  }

  function playHTML() {
    const tabs = browserTabs();
    if (!tabs.length) return "";
    return `<section class="mlh-card"><div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="ribbon">Play</h2></div>
      <div class="mlh-shorts">${tabs.map((t) => `<button type="button" class="mlh-short" data-btab="${esc(t.id)}">
        ${t.fresh ? '<i class="mlh-dot" title="새 소식"></i>' : ""}<span class="mlh-short-ico">${t.icon ? `<img src="${esc(t.icon)}" alt="">` : '<i class="mlh-pxi"></i>'}</span>${esc(t.label)}</button>`).join("")}</div></section>`;
  }
  function shortsHTML() {
    const found = launchers();
    if (editingShorts) {
      const names = Array.from(new Set([...found.keys(), ...prefs.shortcuts]));
      const body = names.length
        ? `<div class="mlh-pick">${names.map((n) => `<label><input type="checkbox" data-pick="${esc(n)}" ${prefs.shortcuts.includes(n) ? "checked" : ""}>${esc(n)}${found.has(n) ? "" : " (not visible now)"}</label>`).join("")}</div>`
        : `<div class="mlh-empty">No extension buttons found on screen. Turn an extension on and try again.</div>`;
      return `<div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="ribbon">Shortcuts</h2><button type="button" class="mlh-link" data-act="shorts-done">Done</button></div>${body}`;
    }
    const tiles = prefs.shortcuts.length
      ? `<div class="mlh-shorts">${prefs.shortcuts.map((n) => `<button type="button" class="mlh-short" data-launch="${esc(n)}"><span class="mlh-short-ico">${iconOf(found.get(n))}</span>${esc(n)}</button>`).join("")}</div>`
      : `<div class="mlh-empty">Tap Edit to pick extensions for your home ♡</div>`;
    return `<div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="ribbon">Shortcuts</h2><button type="button" class="mlh-link" data-act="shorts-edit">Edit</button></div>${tiles}`;
  }


  /* ═══ 📷 사진(폴라로이드) · 📅 달력 위젯 ═══
     prefs.wid = [{ id, kind: "photo"|"cal", col: 0|1, slot: 0~3, … }]
     slot = 그 줄에서 위에 있는 기본 카드 수 (0 = 맨 위, 3 = 맨 아래)
     사진 파일은 서버 전체 갤러리(/api/global-gallery)의 「말랑 홈 사진」 폴더에 올리고, 여기엔 주소만 저장 */
  const WID_MAX_PHOTO = 8;
  const PHOTO_FOLDER = "말랑 홈 사진";
  const TAPES = ["coral", "peach", "mint", "butter", "none"];
  const TAPE_NAME = { coral: "Coral", peach: "Peach", mint: "Mint", butter: "Butter", none: "None" };
  let widEdit = null, widDel = null, padd = null;   // padd: { target: null|id, busy, err, gal: null|[] }
  let fileIn = null;
  const wid = () => (Array.isArray(prefs.wid) ? prefs.wid : (prefs.wid = []));
  const widById = (id) => wid().find((w) => w.id === id);
  const newWid = () => "w" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

  async function apiSend(path, opt = {}) {
    const r = await fetch("/api" + path, { credentials: "same-origin", ...opt, headers: { ...headers(), "x-marinara-csrf": "1", ...(opt.headers || {}) } });
    if (!r.ok) { let m = ""; try { m = (await r.json())?.error || ""; } catch { /* 무시 */ } throw new Error(m || `${path} ${r.status}`); }
    return r.status === 204 ? null : r.json();
  }
  async function photoFolder() {
    const list = await api("/global-gallery/folders");
    const f = (Array.isArray(list) ? list : []).find((x) => x?.name === PHOTO_FOLDER);
    if (f) return f.id;
    const made = await apiSend("/global-gallery/folders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: PHOTO_FOLDER }) });
    return made?.id || "";
  }
  /* 기기 사진 → 긴 변 1600px WebP(안 되면 JPG)로 줄여서 업로드 · 움짤 GIF는 그대로 */
  async function shrink(file) {
    if (file.type === "image/gif" && file.size < 8e6) return { blob: file, ext: ".gif" };
    let src;
    try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
    catch {
      src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("이 사진 형식은 열 수 없어요")); i.src = URL.createObjectURL(file); });
    }
    const W = src.width, H = src.height, k = Math.min(1, 1600 / Math.max(W, H));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
    c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
    try { src.close?.(); } catch { /* 무시 */ }
    for (const type of ["image/webp", "image/jpeg"]) {
      const blob = await new Promise((r) => c.toBlob(r, type, 0.86));
      if (blob && blob.type === type) return { blob, ext: type === "image/webp" ? ".webp" : ".jpg", w: c.width, h: c.height };
    }
    throw new Error("사진을 줄이지 못했어요");
  }
  async function uploadPhoto(file) {
    if (!padd) return;
    padd.busy = "Resizing photo…"; padd.err = ""; render();
    try {
      const s = await shrink(file);
      padd.busy = "Uploading…"; render();
      const folderId = await photoFolder();
      const fd = new FormData();
      if (s.w) { fd.append("width", String(s.w)); fd.append("height", String(s.h)); }
      fd.append("prompt", "말랑 홈 사진 위젯");
      fd.append("file", s.blob, "mallang-home" + s.ext);
      const img = await apiSend(`/global-gallery/upload?folderId=${encodeURIComponent(folderId || "root")}`, { method: "POST", body: fd });
      placePhoto({ gid: img.id, url: img.url, own: true, ar: s.w && s.h ? +(s.w / s.h).toFixed(3) : (img.width && img.height ? +(img.width / img.height).toFixed(3) : 0) });
    } catch (err) {
      if (padd) { padd.busy = ""; padd.err = /404/.test(String(err?.message)) ? "This server has no gallery yet (update Mallangnara)" : "Upload failed: " + (err?.message || err); }
      render();
    }
  }
  async function loadGallery() {
    if (!padd) return;
    padd.gal = "loading"; render();
    try {
      const rows = await api("/global-gallery/");
      if (padd) padd.gal = (Array.isArray(rows) ? rows : []).filter((x) => x?.url).slice(0, 30);
    } catch (err) { if (padd) { padd.gal = null; padd.err = "Couldn't load gallery: " + (err?.message || err); } }
    render();
  }
  /* [개인 패치: 채팅 갤러리] */
  /* 롤플 방에서 생성된 이미지를 사진 위젯에 쓰기. 방마다 /api/gallery/:chatId 를 물어 합친다(서버에 통합 API는 없음).
     padd.cmode = "all" | 방 id · padd.galMsg = 진행 글 · padd.cgalAll = 받아 둔 전체 목록, padd.gal 은 그중 펼친 앞부분(「＋ More」로 80장씩 더)
     고른 사진은 own:false 라 지워지지 않는다(방을 지우면 사진도 같이 사라짐) */
  const CGAL_PAGE = 80, CGAL_PAR = 6, CGAL_THUMB = 320;
  let cgalSeq = 0;
  function cgalChats() {
    return data.index.filter((x) => x.k === "chat").slice().sort((a, b) => (Date.parse(b.at || "") || 0) - (Date.parse(a.at || "") || 0));
  }
  function cgalShow(n) {   // 받아 둔 목록에서 앞 n장만 격자에 올린다
    if (!padd || !Array.isArray(padd.cgalAll)) return;
    padd.cgalN = Math.min(Math.max(n | 0, CGAL_PAGE), padd.cgalAll.length);
    padd.gal = padd.cgalAll.slice(0, padd.cgalN);
  }
  async function loadChatGallery(mode) {
    if (!padd) return;
    const seq = ++cgalSeq;
    padd.cmode = mode || "all"; padd.gal = "loading"; padd.cgalAll = null; padd.err = ""; padd.galMsg = ""; render();
    try {
      let chats = cgalChats();
      if (!chats.length) {
        const rows = await api("/chats").catch(() => []);
        chats = (Array.isArray(rows) ? rows : []).map((c) => ({ k: "chat", id: c.id, name: c.name || "채팅", sub: (MODE[c.mode] || ["CHAT"])[0], at: c.updatedAt || "" }));
      }
      const targets = padd.cmode === "all" ? chats : chats.filter((c) => c.id === padd.cmode);
      const out = [], seen = new Set();
      let done = 0;
      const one = async (c) => {
        const rows = await api(`/gallery/${encodeURIComponent(c.id)}`).catch(() => []);
        for (const x of Array.isArray(rows) ? rows : []) {
          if (!x?.url || !x.id || seen.has(x.id)) continue;
          seen.add(x.id);
          out.push({ id: x.id, url: x.url, thumb: x.url + (x.url.includes("?") ? "&" : "?") + "w=" + CGAL_THUMB,
            width: x.width, height: x.height, at: x.createdAt || "", chat: c.name, prompt: String(x.prompt || "") });
        }
        done++;
      };
      for (let i = 0; i < targets.length; i += CGAL_PAR) {
        await Promise.all(targets.slice(i, i + CGAL_PAR).map(one));
        if (!padd || seq !== cgalSeq) return;
        if (targets.length > CGAL_PAR && done < targets.length) { padd.galMsg = `Loading chat images… ${done}/${targets.length} rooms`; render(); }
      }
      out.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
      padd.cgalAll = out; padd.galMsg = ""; cgalShow(CGAL_PAGE);
    } catch (err) { if (padd && seq === cgalSeq) { padd.gal = null; padd.cgalAll = null; padd.galMsg = ""; padd.err = "Couldn't load chat images: " + (err?.message || err); } }
    if (padd && seq === cgalSeq) render();
  }
  function placePhoto(img) {
    const t = padd?.target ? widById(padd.target) : null;
    if (t) {
      if (t.own && t.gid && t.gid !== img.gid) apiSend(`/global-gallery/${encodeURIComponent(t.gid)}`, { method: "DELETE" }).catch(() => {});
      Object.assign(t, { gid: img.gid, url: img.url, own: !!img.own, ar: img.ar || 0, fy: 50 });
    } else {
      wid().push({ id: newWid(), kind: "photo", col: 1, slot: 3, gid: img.gid, url: img.url, own: !!img.own, ar: img.ar || 0,
        pw: 100, ph: "m", al: "c", tilt: -1.5, tape: "coral", fy: 50, cap: "" });
      widEdit = wid()[wid().length - 1].id;
    }
    padd = null; savePrefs(); render();
  }
  function pickFile(target) {
    if (!fileIn) {
      fileIn = document.createElement("input");
      fileIn.type = "file"; fileIn.accept = "image/*"; fileIn.hidden = true;
      fileIn.addEventListener("change", () => { const f = fileIn.files?.[0]; fileIn.value = ""; if (f) uploadPhoto(f); });
      document.body.appendChild(fileIn);
      cleanups.push(() => { fileIn?.remove(); fileIn = null; });
    }
    padd = padd || { target, busy: "", err: "", gal: null };
    fileIn.click();
  }

  /* 줄 안 순서: 기본 카드(숫자)와 위젯을 한 줄로 펼쳐 놓고 옆 칸과 자리 바꾸기 */
  const COL_CARDS = 3;
  function colSeq(col) {
    const ws = wid().filter((w) => w.col === col), seq = [];
    for (let i = 0; i <= COL_CARDS; i++) {
      for (const w of ws) if (Math.min(Math.max(0, w.slot | 0), COL_CARDS) === i) seq.push(w);
      if (i < COL_CARDS) seq.push(i);
    }
    return seq;
  }
  function moveWid(id, dir) {
    const w = widById(id); if (!w) return;
    const seq = colSeq(w.col), i = seq.indexOf(w), j = i + dir;
    if (j < 0 || j >= seq.length) return;
    [seq[i], seq[j]] = [seq[j], seq[i]];
    let cards = 0; const order = [];
    for (const x of seq) { if (typeof x === "number") cards++; else { x.slot = cards; order.push(x); } }
    prefs.wid = [...wid().filter((x) => x.col !== w.col), ...order];
  }
  function colHTML(col, cards) {
    return colSeq(col).map((x) => (typeof x === "number" ? cards[x] : widHTML(x))).join("");
  }
  function moveTools(w) { return ""; }

  function chips(label, act, w, key, opts) {
    return `<div class="mlh-tabs"><span class="mlh-ptl">${label}</span>${opts.map(([v, t]) =>
      `<button type="button" data-wa="${act}" data-wid="${w.id}" data-v="${v}" aria-pressed="${String(w[key]) === String(v)}">${t}</button>`).join("")}</div>`;
  }
  function delTools(w, what) {
    return widDel === w.id
      ? `<div class="mlh-pdel">${what} <button type="button" class="mlh-link mlh-danger" data-wa="delok" data-wid="${w.id}">네, 지울게요</button><button type="button" class="mlh-link" data-wa="delno" data-wid="${w.id}">취소</button></div>`
      : "";
  }
  function widHTML(w) {
    return w.kind === "cal" ? calHTML(w) : w.kind === "music" ? musicHTML(w) : w.kind === "weather" ? weatherHTML(w) : w.kind === "rcpt" ? rcptHTML(w) : w.kind === "credit" ? creditHTML(w) : photoHTML(w);
  }

  /* ── 📷 폴라로이드 ── */
  function photoHTML(w) {
    const ed = widEdit === w.id;
    const h = { s: "9.5rem", m: "14rem", l: "20rem" }[w.ph] || "";
    const st = `--pw:${[50, 75, 100].includes(w.pw) ? w.pw : 100}%;--tilt:${Number(w.tilt) || 0}deg;${h ? `--ph:${h};` : ""}--ar:${w.ar || 1};`;
    const tools = ed ? `<div class="mlh-ptools">
        ${moveTools(w)}
        ${chips("Width", "pw", w, "pw", [[50, "½"], [75, "¾"], [100, "Full"]])}
        ${w.pw < 100 ? chips("Align", "al", w, "al", [["l", "Left"], ["c", "Center"], ["r", "Right"]]) : ""}
        ${chips("Height", "ph", w, "ph", [["s", "Short"], ["m", "Mid"], ["l", "Tall"], ["o", "Original"]])}
        ${chips("Tilt", "tilt", w, "tilt", [[-3, "↶↶"], [-1.5, "↶"], [0, "Straight"], [1.5, "↷"], [3, "↷↷"]])}
        ${chips("Tape", "tape", w, "tape", TAPES.map((t) => [t, `<i class="mlh-tdot" data-t="${t}"></i>${TAPE_NAME[t]}`]))}
        ${w.ph !== "o" ? `<label class="mlh-prange"><span class="mlh-ptl">Focus</span><input type="range" min="0" max="100" value="${Number(w.fy ?? 50)}" data-wfy="${w.id}"><em>Top ↔ Bottom</em></label>` : ""}
        ${padd && padd.target === w.id ? paddHTML() : ""}
        <div class="mlh-pfoot">
          <button type="button" class="mlh-link" data-wa="replace" data-wid="${w.id}">Change photo</button>
          <button type="button" class="mlh-link" data-wa="del" data-wid="${w.id}">Delete</button>
          <button type="button" class="mlh-link mlh-strong" data-wa="done" data-wid="${w.id}">Done</button>
        </div>
        ${delTools(w, w.own ? "Delete this widget and its uploaded photo?" : "Delete this widget? (the gallery photo stays)")}
      </div>` : "";
    return `<section class="mlh-photo${ed ? " is-edit" : ""}" data-al="${w.pw < 100 ? w.al || "c" : "c"}" data-h="${w.ph || "m"}" style="${st}">
      <figure class="mlh-pol" data-tape="${TAPES.includes(w.tape) ? w.tape : "coral"}">
        <div class="mlh-bp-head"><span class="mlh-bp-brand"><b>MALLANG HOME</b><em>SPACE JOURNAL</em></span><span class="mlh-bp-to">✦ BOARDING PASS<br>TO A KINDER UNIVERSE</span></div>
        <div class="mlh-pol-img">${w.url ? `<img src="${esc(w.url)}" alt="" draggable="false" style="object-position:50% ${Number(w.fy ?? 50)}%">` : ""}</div>
        <figcaption><textarea class="mlh-pcap" data-fk="pcap-${w.id}" data-wcap="${w.id}" rows="1" maxlength="160" spellcheck="false" placeholder="a date or a little note ♡">${esc(w.cap || "")}</textarea></figcaption>
        ${bpStub(w)}
        <button type="button" class="mlh-pedit" data-wa="${ed ? "done" : "edit"}" data-wid="${w.id}" title="${ed ? "Close" : "Decorate"}" aria-label="Decorate">${ed ? "✓" : "✎"}</button>
      </figure>${tools}
    </section>`;
  }
  function bpStub(w) {
    const d = new Date(), seat = String(wid().filter((x) => x.kind === "photo").indexOf(w) + 1).padStart(2, "0") + "A";
    const date = `${d.getDate()} ${MON[d.getMonth()].toUpperCase()} ${d.getFullYear()}`;
    return `<div class="mlh-bp-stub"><span><em>FLIGHT</em>MH-${new Date(prefs.since || Date.now()).getFullYear()}</span><span><em>DATE</em>${date}</span><span><em>SEAT</em>${seat}</span></div>
        <div class="mlh-bp-code"><i class="mlh-barcode"></i><span>✦ &nbsp;SAME MOON,<br>DIFFERENT STORIES.</span></div>`;
  }
  function paddHTML() {
    const g = padd.gal;
    const cgalRest = Array.isArray(g) && Array.isArray(padd.cgalAll) ? padd.cgalAll.length - g.length : 0;
    const cgalMore = cgalRest > 0 ? `<button type="button" class="mlh-pgal-more" data-wa="cgalmore" title="Show ${Math.min(cgalRest, CGAL_PAGE)} more photos" style="font:inherit;font-size:.72rem;line-height:1.35;color:var(--ink);border:1px dashed var(--line);display:grid;place-items:center;text-align:center">＋ More<br><small>${g.length} / ${padd.cgalAll.length}</small></button>` : "";
    const gal = g === "loading" ? `<div class="mlh-empty">${esc(padd.galMsg || "Loading gallery…")}</div>`
      : Array.isArray(g) ? (g.length ? `<div class="mlh-pgal">${g.map((x, i) => `<button type="button" data-wa="galpick" data-v="${i}" title="${esc(x.chat ? x.chat + (x.prompt ? " · " + x.prompt.slice(0, 100) : "") : "Use this photo")}"><img src="${esc(x.thumb || x.url)}" alt="" loading="lazy"></button>`).join("")}${cgalMore}</div>` : `<div class="mlh-empty">${padd.cmode ? "No generated images here yet." : "The gallery is empty."}</div>`)
      : "";
    return `<div class="mlh-padd">
      <div class="mlh-padd-btns">
        <button type="button" data-wa="dev" ${padd.busy ? "disabled" : ""}>📱 From device</button>
        <button type="button" data-wa="gal" ${padd.busy ? "disabled" : ""}>🖼 From gallery</button>
        <button type="button" data-wa="cgal" ${padd.busy ? "disabled" : ""}>💬 From chats</button>
        <button type="button" class="mlh-link" data-wa="paddx">Close</button>
      </div>
      ${padd.cmode ? `<label class="mlh-wxset"><span class="mlh-ptl">Chat room</span><select class="mlh-input" data-cgalsel style="max-width:100%"><option value="all"${padd.cmode === "all" ? " selected" : ""}>All chats · newest first</option>${cgalChats().map((c) => `<option value="${esc(c.id)}"${padd.cmode === c.id ? " selected" : ""}>${esc(c.name)} · ${esc(c.sub)}</option>`).join("")}</select></label>` : ""}
      ${padd.busy ? `<div class="mlh-empty">${esc(padd.busy)}</div>` : ""}${padd.err ? `<div class="mlh-empty mlh-perr">${esc(padd.err)}</div>` : ""}
      ${gal}
      <div class="mlh-phint">Photos are resized to 1600px and saved in the server gallery folder 「${PHOTO_FOLDER}」, so they show on every device.</div>
    </div>`;
  }

  /* ── 🎵 음악 플레이어 (꾸밈용 · 내가 적은 노래 목록을 넘겨 보기) ── */
  let musPlay = false;
  const songsOf = (w) => String(w.songs || "").split("\n").map((x) => x.trim()).filter(Boolean);
  function musicHTML(w) {
    const ed = widEdit === w.id, list = songsOf(w), n = list.length;
    const cur = n ? list[((w.cur | 0) % n + n) % n] : "Add songs in Edit ♪";
    const [title, artist] = cur.split(/\s+-\s+/);
    return `<section class="mlh-card mlh-music">
      <div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="note">Mallang Player</h2><button type="button" class="mlh-link" data-wa="${ed ? "done" : "edit"}" data-wid="${w.id}">${ed ? "완료" : "편집"}</button></div>
      ${ed ? `<div class="mlh-ptools">${moveTools(w)}
        <label class="mlh-mlist"><span class="mlh-ptl">Songs</span><textarea class="mlh-input" data-fk="songs-${w.id}" data-wsongs="${w.id}" rows="4" placeholder="one per line · Title - Artist">${esc(w.songs || "")}</textarea></label>
        <div class="mlh-pfoot"><button type="button" class="mlh-link" data-wa="del" data-wid="${w.id}">Turn off</button></div>${delTools(w, "Turn off the player?")}</div>` : ""}
      <div class="mlh-mscreen${musPlay ? " is-play" : ""}">
        <i class="mlh-vinyl" aria-hidden="true"></i><i class="mlh-mhp" data-s="headphones"></i>
        <div class="mlh-mtitle"><span>${esc(title || cur)}</span></div>
        <div class="mlh-martist">${esc(artist || "")}</div>
        <div class="mlh-eq"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
      </div>
      <div class="mlh-mbar${musPlay ? " is-play" : ""}"><i></i></div>
      <div class="mlh-mmeta"><span>SIDE A</span><span>${n ? `${((w.cur | 0) % n + n) % n + 1} / ${n}` : "—"}</span></div>
      <div class="mlh-mctl">
        <button type="button" data-mus="-1" data-wid="${w.id}" aria-label="Previous"><i data-s="prev"></i></button>
        <button type="button" class="mlh-mplay" data-mus="0" data-wid="${w.id}" aria-label="${musPlay ? "Pause" : "Play"}"><i data-s="${musPlay ? "pause" : "play"}"></i></button>
        <button type="button" data-mus="1" data-wid="${w.id}" aria-label="Next"><i data-s="next"></i></button>
      </div>
    </section>`;
  }

  /* ── 📅 달력 ── */
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  let calView = null, calSel = null, evDraft = { t: "", x: "" };     // calView: "YYYY-MM", calSel: "YYYY-MM-DD"
  const pad2 = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const evs = () => (Array.isArray(prefs.cal) ? prefs.cal : (prefs.cal = []));
  /* 1.19: 그날의 달 모양 (0 삭 · 1~3 차오름 · 4 보름 · 5~7 기욺) — 평균 삭망월로 계산 */
  function moonPh(y, m, d) {
    const age = (((Date.UTC(y, m - 1, d, 12) - Date.UTC(2000, 0, 6, 18, 14)) / 86400000) % 29.530589 + 29.530589) % 29.530589;
    return Math.round(age / 29.530589 * 8) % 8;
  }
  function calHTML(w) {
    const ed = widEdit === w.id;
    const today = ymd(new Date());
    calSel = calSel || today;
    calView = calView || calSel.slice(0, 7);
    const [Y, M] = calView.split("-").map(Number);
    const first = new Date(Y, M - 1, 1), days = new Date(Y, M, 0).getDate(), lead = first.getDay();
    const has = new Map();
    for (const e of evs()) has.set(e.d, (has.get(e.d) || 0) + 1);
    let cells = "";
    for (let i = 0; i < lead; i++) cells += `<span class="mlh-cday is-out"></span>`;
    for (let d = 1; d <= days; d++) {
      const k = `${Y}-${pad2(M)}-${pad2(d)}`, dow = (lead + d - 1) % 7;
      cells += `<button type="button" class="mlh-cday${k === today ? " is-today" : ""}${k === calSel ? " is-sel" : ""}${has.has(k) ? " has-ev" : ""}${dow === 0 ? " is-sun" : dow === 6 ? " is-sat" : ""}" data-cday="${k}" data-ph="${moonPh(Y, M, d)}">${d}</button>`;
    }
    const sorted = evs().slice().sort((a, b) => (a.d + (a.t || "99")).localeCompare(b.d + (b.t || "99")));
    const dayList = sorted.filter((e) => e.d === calSel);
    const upcoming = sorted.filter((e) => e.d > calSel).slice(0, 4);
    const evRow = (e) => {
      const [, m, d] = e.d.split("-").map(Number);
      return `<li class="mlh-ev"><b class="mlh-evd"><span>${d}</span><em>${MON[m - 1]}</em></b><span class="mlh-evt"><span>${esc(e.text)}</span>${e.t ? `<em>${esc(e.t)}</em>` : ""}</span><button type="button" class="mlh-evx" data-evdel="${esc(e.id)}" title="Delete" aria-label="Delete">×</button></li>`;
    };
    const [sy, sm, sd] = calSel.split("-").map(Number);
    const wk = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(sy, sm - 1, sd).getDay()];
    return `<section class="mlh-card mlh-calcard">
      <div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="cal">Calendar</h2>
        <button type="button" class="mlh-link" data-wa="${ed ? "done" : "edit"}" data-wid="${w.id}">${ed ? "완료" : "편집"}</button></div>
      ${ed ? `<div class="mlh-ptools">${moveTools(w)}<div class="mlh-pfoot"><button type="button" class="mlh-link" data-wa="del" data-wid="${w.id}">Turn off</button></div>${delTools(w, "Turn off the calendar? (your plans stay)")}</div>` : ""}
      <div class="mlh-cal">
        <div class="mlh-cmonth">
          <div class="mlh-cnav"><button type="button" data-cnav="-1" aria-label="Previous month">◀</button><b>${MON[M - 1]} ${Y}</b><button type="button" data-cnav="1" aria-label="Next month">▶</button></div>
          <div class="mlh-cgrid"><i class="is-sun">S</i><i>M</i><i>T</i><i>W</i><i>T</i><i>F</i><i class="is-sat">S</i>${cells}</div>
          ${calView !== today.slice(0, 7) || calSel !== today ? `<button type="button" class="mlh-link mlh-ctoday" data-cday="${today}">Today</button>` : ""}
        </div>
        <div class="mlh-cside">
          <div class="mlh-cdayhead">${wk}, ${MON[sm - 1]} ${sd}</div>
          ${dayList.length ? `<ul class="mlh-evs">${dayList.map(evRow).join("")}</ul>` : `<div class="mlh-empty">Nothing planned ♡</div>`}
          <div class="mlh-evadd">
            <input type="time" class="mlh-input mlh-evtime" data-fk="evtime" aria-label="Time (optional)" value="${esc(evDraft.t)}">
            <input type="text" class="mlh-input mlh-evtext" data-fk="evtext" maxlength="80" placeholder="Add a plan or a note" autocomplete="off" value="${esc(evDraft.x)}">
            <button type="button" data-evadd>ADD</button>
          </div>
          ${upcoming.length ? `<div class="mlh-cdayhead mlh-cup">Upcoming</div><ul class="mlh-evs">${upcoming.map(evRow).join("")}</ul>` : ""}
        </div>
      </div>
    </section>`;
  }
  function addEv() {
    const tx = root?.querySelector(".mlh-evtext"), tm = root?.querySelector(".mlh-evtime");
    const text = (tx?.value || "").trim();
    if (!text) { tx?.focus(); return; }
    evs().push({ id: newWid(), d: calSel, t: tm?.value || "", text });
    evDraft = { t: "", x: "" };
    if (evs().length > 300) prefs.cal = evs().sort((a, b) => a.d.localeCompare(b.d)).slice(-300);
    savePrefs(); render();
    root?.querySelector(".mlh-evtext")?.focus();
  }


  /* ── ☀ 날씨 + 캐릭터 한마디 ──
     날씨: Open-Meteo (키 없음) · 위치는 이름 검색 또는 📍 현재 위치
     한마디: 마리나라 연결(편집에서 고름)로 봇카드를 읽고 한두 문장 — 오전 9시·오후 6시 자동 + ↻ */
  const WX_CODE = {
    0: ["Clear", "맑음", "sun"], 1: ["Mostly clear", "대체로 맑음", "sun"], 2: ["Partly cloudy", "구름 조금", "pcloud"], 3: ["Cloudy", "흐림", "cloud"],
    45: ["Fog", "안개", "fog"], 48: ["Fog", "안개", "fog"], 51: ["Drizzle", "이슬비", "rain"], 53: ["Drizzle", "이슬비", "rain"], 55: ["Drizzle", "이슬비", "rain"],
    56: ["Freezing drizzle", "어는 이슬비", "rain"], 57: ["Freezing drizzle", "어는 이슬비", "rain"], 61: ["Light rain", "약한 비", "rain"], 63: ["Rain", "비", "rain"], 65: ["Heavy rain", "강한 비", "rain"],
    66: ["Freezing rain", "어는 비", "rain"], 67: ["Freezing rain", "어는 비", "rain"], 71: ["Light snow", "약한 눈", "snow"], 73: ["Snow", "눈", "snow"], 75: ["Heavy snow", "많은 눈", "snow"], 77: ["Snow grains", "싸락눈", "snow"],
    80: ["Showers", "소나기", "rain"], 81: ["Showers", "소나기", "rain"], 82: ["Heavy showers", "강한 소나기", "rain"], 85: ["Snow showers", "눈 소나기", "snow"], 86: ["Snow showers", "눈 소나기", "snow"],
    95: ["Thunderstorm", "뇌우", "storm"], 96: ["Thunderstorm", "뇌우·우박", "storm"], 99: ["Thunderstorm", "뇌우·우박", "storm"],
  };
  const wx = { busy: false, err: "", gen: new Set(), genErr: "", retryAt: 0, q: "", results: null, searching: false, idx: 0 };
  const wxp = () => (prefs.wxs && typeof prefs.wxs === "object" ? prefs.wxs : (prefs.wxs = { loc: null, data: null, conn: "", fix: "", slot: "", cm: {} }));
  async function wxLoad(force) {
    const s = wxp();
    if (!s.loc || wx.busy) return;
    if (!force && s.data && Date.now() - (s.data.at || 0) < 30 * 60000) return;
    wx.busy = true;
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${s.loc.lat}&longitude=${s.loc.lon}&current=temperature_2m,apparent_temperature,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1`;
      const r = await fetch(u, { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      s.data = { at: Date.now(), t: j.current?.temperature_2m, f: j.current?.apparent_temperature, code: j.current?.weather_code, day: j.current?.is_day,
        hi: j.daily?.temperature_2m_max?.[0], lo: j.daily?.temperature_2m_min?.[0], pop: j.daily?.precipitation_probability_max?.[0] };
      wx.err = ""; savePrefs();
    } catch (e) { wx.err = "Couldn't load the weather"; }
    finally { wx.busy = false; render(); }
  }
  // 서울 25개 구는 지명 사전에 없을 때가 많아서 내장 (구청 근처 좌표)
  const SEOUL_GU = { 종로구: [37.573, 126.979], 중구: [37.564, 126.997], 용산구: [37.532, 126.990], 성동구: [37.563, 127.037], 광진구: [37.538, 127.082], 동대문구: [37.574, 127.040], 중랑구: [37.606, 127.093], 성북구: [37.589, 127.017], 강북구: [37.640, 127.011], 도봉구: [37.669, 127.047], 노원구: [37.654, 127.056], 은평구: [37.603, 126.929], 서대문구: [37.579, 126.937], 마포구: [37.566, 126.902], 양천구: [37.517, 126.866], 강서구: [37.551, 126.850], 구로구: [37.495, 126.888], 금천구: [37.457, 126.895], 영등포구: [37.526, 126.896], 동작구: [37.512, 126.940], 관악구: [37.478, 126.951], 서초구: [37.484, 127.033], 강남구: [37.517, 127.047], 송파구: [37.515, 127.106], 강동구: [37.530, 127.124] };
  async function wxSearch() {
    const q = wx.q.trim(); if (!q) return;
    wx.searching = true; wx.results = null; render();
    const out = [];
    const add = (x) => { if (out.some((y) => (y.name === x.name && Math.abs(y.lat - x.lat) < 0.1 && Math.abs(y.lon - x.lon) < 0.1) || (Math.abs(y.lat - x.lat) < 0.005 && Math.abs(y.lon - x.lon) < 0.005))) return; out.push(x); };
    const bare = q.replace(/\s+/g, "").replace(/^서울(특별시|시)?/, "");
    for (const [n, [lat, lon]] of Object.entries(SEOUL_GU)) {
      if (bare && (n === bare || n.replace(/구$/, "") === bare.replace(/구$/, ""))) add({ name: n, sub: "서울특별시", lat, lon });
    }
    // ① OpenStreetMap(Nominatim) — 구·동·읍·면 같은 행정구역까지 찾음
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&accept-language=ko&limit=6`);
      if (r.ok) for (const x of await r.json()) {
        const parts = String(x.display_name || "").split(",").map((v) => v.trim()).filter(Boolean);
        add({ name: x.name || parts[0] || q, sub: parts.slice(1, 4).join(" · "), lat: +(+x.lat).toFixed(4), lon: +(+x.lon).toFixed(4) });
      }
    } catch { /* 무시 */ }
    // ② Open-Meteo 지명 사전 — 도시·마을 이름
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=ko&format=json`);
      const j = await r.json();
      for (const x of j.results || []) add({ name: x.name, sub: [x.admin2, x.admin1, x.country].filter(Boolean).join(" · "), lat: +x.latitude.toFixed(4), lon: +x.longitude.toFixed(4) });
    } catch { /* 무시 */ }
    wx.results = out.slice(0, 8);
    wx.searching = false; render();
  }
  function wxHere() {
    if (!navigator.geolocation) { wx.err = "This browser can't share location"; render(); return; }
    wx.err = "Finding you…"; render();
    navigator.geolocation.getCurrentPosition((p) => {
      wxSetLoc({ name: "My location", lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3) });
    }, () => { wx.err = "Location permission was denied"; render(); }, { timeout: 15000, maximumAge: 3600000 });
  }
  function wxSetLoc(loc) { const s = wxp(); s.loc = loc; s.data = null; s.slot = ""; wx.results = null; wx.err = ""; savePrefs(); render(); wxLoad(true); }
  const wxSlotNow = () => {
    const d = new Date(), h = d.getHours();
    if (h < 9) { const y = new Date(d.getTime() - 86400000); return `${ymd(y)}-pm`; }
    return `${ymd(d)}-${h >= 18 ? "pm" : "am"}`;
  };
  function wxSpeakers() {
    const s = wxp(), out = [];
    if (s.fix && data.chars.get(s.fix)) return [{ charId: s.fix, chat: null }];
    for (const { chat, latestMessage } of data.feed || []) {
      const id = chat.characterIds?.[0];
      if (!id || !data.chars.get(id) || out.some((x) => x.charId === id)) continue;
      out.push({ charId: id, chat, last: latestMessage });
      if (out.length >= 3) break;
    }
    return out;
  }
  function cardText(row) {
    let d = row?.data;
    try { if (typeof d === "string") d = JSON.parse(d); } catch { d = {}; }
    d = d?.data && typeof d.data === "object" ? d.data : (d || {});
    const pick = (k, n) => String(d[k] || "").replace(/\{\{char\}\}/gi, d.name || "").trim().slice(0, n);
    return [["Name", pick("name", 80)], ["Description", pick("description", 2200)], ["Personality", pick("personality", 600)], ["Scenario", pick("scenario", 500)], ["Example dialogue", pick("mes_example", 800)]]
      .filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n");
  }
  async function wxComment(sp) {
    const s = wxp(), w = s.data;
    if (!s.conn || !w || wx.gen.has(sp.charId)) return false;
    wx.gen.add(sp.charId); render();
    try {
      let row = data.chars.get(sp.charId)?.row;
      if (!row?.data || String(row.data).length < 40) row = await api("/characters/" + encodeURIComponent(sp.charId)).catch(() => row);
      const name = data.chars.get(sp.charId)?.name || "Character";
      const [, ko] = WX_CODE[w.code] || ["", "알 수 없음"];
      const now = new Date(), part = now.getHours() < 12 ? "morning" : now.getHours() < 18 ? "afternoon" : "evening";
      const last = sp.last ? cleanPreview(sp.last.content).slice(0, 300) : "";
      const sys = `You are ${name}. Stay fully in character.\n\n[Character card]\n${cardText(row) || name}`;
      const usr = `It's ${part} (${now.toLocaleString("ko-KR")}). Weather near the user (${s.loc?.name || ""}): ${ko}, ${Math.round(w.t)}°C (feels ${Math.round(w.f)}°C), high ${Math.round(w.hi)}°C / low ${Math.round(w.lo)}°C, chance of rain ${w.pop ?? 0}%.\n` +
        (last ? `Latest line from your recent chat with the user (for mood only): "${last}"\n` : "") +
        `Write ONE short message (1–2 sentences) to the user about today's weather, in Korean, in ${name}'s own voice, speech style and relationship with the user. Weave in one natural, practical tip (clothes, umbrella, etc.) if it fits. Output only the message — no narration, no name label, no quotes.`;
      const ask = async (maxTokens) => {
        const r = await fetch("/api/generate/raw", { method: "POST", credentials: "same-origin", headers: { ...headers(), "Content-Type": "application/json", "x-marinara-csrf": "1" },
          body: JSON.stringify({ connectionId: s.conn, messages: [{ role: "system", content: sys }, { role: "user", content: usr }], parameters: { maxTokens, temperature: 0.9 }, streaming: false }) });
        const j = await r.json().catch(() => ({}));
        const t = String(j.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim().replace(/^["'“”]+|["'“”]+$/g, "").trim();
        if (!r.ok || !t) throw new Error(j.error || r.status);
        return t;
      };
      const whole = (t) => /[.!?。！？~…♡♥♪)\]」』"'”’>\u2026]$|[요다죠네까야지어아해게래걸데군나니라자봐줘워요]$/.test(t.replace(/[\s\p{Extended_Pictographic}\uFE0F]+$/u, ""));
      let text = await ask(4096);
      if (!whole(text)) { try { const t2 = await ask(8192); if (whole(t2) || t2.length > text.length) text = t2; } catch {} }
      if (!whole(text)) { const m = text.match(/^[\s\S]*[.!?。！？~…♡♥)」』”]/); if (m && m[0].length > 12) text = m[0]; }
      s.cm = { ...(s.cm || {}), [sp.charId]: { text: text.slice(0, 400), at: Date.now(), name } };
      wx.genErr = ""; savePrefs(); return true;
    } catch (e) { wx.genErr = "Couldn't write a comment: " + (e?.message || e); return false; }
    finally { wx.gen.delete(sp.charId); render(); }
  }
  async function wxAuto() {
    const s = wxp();
    if (!wid().some((x) => x.kind === "weather") || !s.loc) return;
    await wxLoad(false);
    const slot = wxSlotNow();
    if (!s.conn || !s.data || s.slot === slot || Date.now() < wx.retryAt || wx.gen.size) return;
    const sps = wxSpeakers(); if (!sps.length) return;
    let ok = 0;
    for (const sp of sps) { if (await wxComment(sp)) ok++; }
    if (ok) { s.slot = slot; savePrefs(); } else wx.retryAt = Date.now() + 15 * 60000;
    render();
  }
  function weatherHTML(w) {
    const ed = widEdit === w.id, s = wxp(), d = s.data;
    const [en, , ico0] = d ? (WX_CODE[d.code] || ["—", "", "cloud"]) : ["", "", "sun"];
    const night = !!d && !d.day;
    const ico = night && ico0 === "sun" ? "night" : night && ico0 === "pcloud" ? "ncloud" : ico0;
    const sps = wxSpeakers();
    wx.idx = Math.min(wx.idx, Math.max(0, sps.length - 1));
    const sp = sps[wx.idx], cm = sp ? s.cm?.[sp.charId] : null, ch = sp ? data.chars.get(sp.charId) : null;
    const conns = (data.conns || []);
    const charOpts = [...data.chars.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
    const tools = ed ? `<div class="mlh-ptools">${moveTools(w)}
        <div class="mlh-wxset"><span class="mlh-ptl">Location</span>
          <div class="mlh-wxrow"><input class="mlh-input" data-fk="wxq" data-wxq placeholder="e.g. 종로구, Seoul, Busan" value="${esc(wx.q)}" autocomplete="off"><button type="button" class="mlh-link mlh-strong" data-wxa="search">Search</button><button type="button" class="mlh-link" data-wxa="here">📍 Here</button></div>
          ${wx.searching ? `<div class="mlh-empty">Searching…</div>` : Array.isArray(wx.results) ? (wx.results.length ? `<div class="mlh-wxres">${wx.results.map((x, i) => `<button type="button" data-wxpick="${i}"><b>${esc(x.name)}</b><em>${esc(x.sub)}</em></button>`).join("")}</div>` : `<div class="mlh-empty">No match — try another spelling (English works too).</div>`) : ""}
          ${s.loc ? `<div class="mlh-empty">Now: <b>${esc(s.loc.name)}</b></div>` : ""}
        </div>
        <label class="mlh-wxset"><span class="mlh-ptl">Who talks</span><select class="mlh-input" data-wxfix><option value="">Recent chats (rotate)</option>${charOpts.map(([id, c]) => `<option value="${esc(id)}"${s.fix === id ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
        <label class="mlh-wxset"><span class="mlh-ptl">API</span><select class="mlh-input" data-wxconn><option value="">— pick a connection —</option>${conns.map((c) => `<option value="${esc(c.id)}"${s.conn === c.id ? " selected" : ""}>${esc(c.name || c.model || c.id)}</option>`).join("")}</select></label>
        <div class="mlh-empty">Comments refresh at 9 AM and 6 PM, or with ↻.</div>
        <div class="mlh-pfoot"><button type="button" class="mlh-link" data-wa="del" data-wid="${w.id}">Turn off</button></div>${delTools(w, "Turn off the weather?")}</div>` : "";
    const top = !s.loc ? `<div class="mlh-empty">Tap Edit and pick a location ☀</div>`
      : !d ? `<div class="mlh-empty">${esc(wx.err || "Loading weather…")}</div>`
      : `<div class="mlh-wxtop${night ? " is-night" : ""}"><div class="mlh-wxmain"><div class="mlh-wxt"><b>${Math.round(d.t * 10) / 10}°</b><span>${esc(en)}</span></div>
          <div class="mlh-wxsub">Feels ${Math.round(d.f)}° · H ${Math.round(d.hi)}° · L ${Math.round(d.lo)}° · Rain ${d.pop ?? 0}%</div>
          <div class="mlh-wxloc">${esc(s.loc.name)}</div></div><i class="mlh-wxico" data-s="wx-${ico}"></i></div>`;
    const busy = sp && wx.gen.has(sp.charId);
    const say = !s.loc ? "" : `<div class="mlh-wxsay">
        <div class="mlh-wxsay-head">${ch?.avatar ? `<img class="mlh-ava" src="${esc(ch.avatar)}" alt="">` : ""}<b>${esc(ch?.name || "")}</b><em>${cm ? esc(new Date(cm.at).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" })) : ""}</em>
          ${sps.length > 1 ? `<span class="mlh-wxnav"><button type="button" data-wxa="prev" aria-label="Previous">‹</button>${wx.idx + 1}/${sps.length}<button type="button" data-wxa="next" aria-label="Next">›</button></span>` : ""}
          <button type="button" class="mlh-wxre" data-wxa="re" title="New comment" aria-label="New comment"${busy ? " disabled" : ""}>↻</button></div>
        <div class="mlh-wxtext">${busy ? `<span class="mlh-wxdots">writing<i>.</i><i>.</i><i>.</i></span>` : cm ? esc(cm.text) : !s.conn ? "Pick an API in Edit so they can talk ♡" : !sp ? "No characters to talk yet." : "Tap ↻ to hear from them ♡"}</div>
        ${wx.genErr ? `<div class="mlh-empty mlh-perr">${esc(wx.genErr)}</div>` : ""}
      </div>`;
    return `<section class="mlh-card mlh-wxcard">
      <div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="${d ? "wx-" + ico : "sun"}">Weather</h2><button type="button" class="mlh-link" data-wa="${ed ? "done" : "edit"}" data-wid="${w.id}">${ed ? "완료" : "편집"}</button></div>
      ${tools}${top}${say}</section>`;
  }
  function wxClick(t) {
    const pk = t.closest("[data-wxpick]");
    if (pk) { const x = wx.results?.[Number(pk.dataset.wxpick)]; if (x) wxSetLoc({ name: x.name, lat: x.lat, lon: x.lon }); return true; }
    const b = t.closest("[data-wxa]"); if (!b) return false;
    const a = b.dataset.wxa, sps = wxSpeakers();
    if (a === "search") wxSearch();
    else if (a === "here") wxHere();
    else if (a === "prev" || a === "next") { wx.idx = (wx.idx + (a === "next" ? 1 : -1) + sps.length) % Math.max(1, sps.length); render(); }
    else if (a === "re") { const sp = sps[wx.idx]; if (sp) { wxLoad(false).then(() => wxComment(sp)); } }
    return true;
  }


  /* ── 🧾 API 영수증 + 💳 크레딧(구글 클라우드 · 중계 API 잔액) ──
     영수증: 채팅 메시지(리롤 포함)에 마리나라가 적어 둔 토큰 수를 모아서, 내가 적은 모델 단가로 금액 계산
     크레딧: 구글 클라우드 = 내가 적은 잔액 − 그 뒤로 구글 모델에 쓴 예상 금액 / 중계 API = 키로 잔액 조회 */
  const AP_PAGE = 100, AP_DAYS_MAX = 92, AP_STALE = 10 * 60000, CR_MAX = 4;
  const SEP = "␟";
  // price: "사이트␟모델" → [입력, 출력] (그 사이트 통화, 100만 토큰당) · 옛 키("모델"만)는 달러로 모든 사이트에
  // siteCur: 사이트별 단가 통화 · disp: 영수증 표시 통화 · fx/fxc: 손으로 적은 환율(비우면 매일 받아 온 환율)
  const apw = () => {
    const p = prefs.apiw && typeof prefs.apiw === "object" ? prefs.apiw : (prefs.apiw = {});
    if (!p.price || typeof p.price !== "object") p.price = {};
    if (!p.siteCur || typeof p.siteCur !== "object") p.siteCur = {};
    if (!p.disp) p.disp = "KRW";
    if (p.fxv !== 2) { p.fxv = 2; if (Number(p.fx) === 1400) p.fx = ""; if (Number(p.fxc) === 195) p.fxc = ""; }
    return p;
  };
  /* ── 💱 환율: 하루 한 번 (open.er-api.com → 안 되면 frankfurter) ── */
  const fxs = { busy: false };
  async function fxLoad(force) {
    const P = apw(), r = P.rates;
    if (fxs.busy || (!force && r && r.day === ymd(new Date()))) return;
    fxs.busy = true;
    try {
      let k = 0, c = 0;
      try { const j = await getJ("https://open.er-api.com/v6/latest/USD"); k = Number(j.rates?.KRW); c = Number(j.rates?.CNY); } catch {}
      if (!(k > 0 && c > 0)) { const j = await getJ("https://api.frankfurter.app/latest?from=USD&to=KRW,CNY"); k = Number(j.rates?.KRW); c = Number(j.rates?.CNY); }
      if (k > 0 && c > 0) { P.rates = { day: ymd(new Date()), at: Date.now(), KRW: k, CNY: c }; savePrefs(); render(); }
    } catch { /* 다음에 */ } finally { fxs.busy = false; }
  }
  const usdKrw = () => { const P = apw(); return Number(P.fx) > 0 ? Number(P.fx) : Number(P.rates?.KRW) || 1400; };
  const cnyKrw = () => { const P = apw(); return Number(P.fxc) > 0 ? Number(P.fxc) : P.rates?.KRW && P.rates?.CNY ? P.rates.KRW / P.rates.CNY : 195; };
  const toUSD = (v, cur) => cur === "KRW" ? v / usdKrw() : cur === "CNY" ? v * cnyKrw() / usdKrw() : v;
  const fromUSD = (v, cur) => cur === "KRW" ? v * usdKrw() : cur === "CNY" ? v * usdKrw() / cnyKrw() : v;
  const CUR_SYM = { USD: "$", KRW: "₩", CNY: "CN¥" };
  const fmtCur = (v, cur) => v > 0 && v < (cur === "KRW" ? 0.5 : 0.0005) ? "<" + (cur === "KRW" ? "₩1" : (CUR_SYM[cur] || "$") + "0.001") : cur === "KRW" ? "₩" + Math.round(v).toLocaleString("ko-KR") : (CUR_SYM[cur] || "$") + (v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : v.toFixed(3));

  /* ── 기본 단가 (공식 가격, 100만 토큰당 $) — 2026-10 기준 · 사이트마다 고쳐 적으면 그게 우선 ── */
  const DEF_PRICES = [
    [/opus.?5.?5|opus-5-5/i, [4, 20]], [/opus.?5\b|opus-5(?!\.)/i, [5, 25]], [/opus/i, [5, 25]],
    [/sonnet.?5/i, [2, 10]], [/sonnet/i, [3, 15]],
    [/haiku.?5/i, [0.1, 0.5]], [/haiku/i, [1, 5]],
    [/fable|mythos/i, [10, 50]],
    [/argon/i, () => Date.now() < Date.parse("2026-12-01T00:00:00-08:00") ? [2, 10] : [4, 20]],
    [/gemini.?3\.[678].?flash(?!.?lite)/i, () => Date.now() < Date.parse("2027-01-01T00:00:00-08:00") ? [0.75, 3.75] : [1.5, 7.5]],
    [/gemini.?3\.5.?flash.?lite/i, [0.3, 2.5]], [/gemini.?3\.1.?flash.?lite/i, [0.25, 1.5]],
    [/gemini.?3\.\d.?pro/i, [2, 12]], [/gemini.?2\.5.?pro/i, [1.25, 10]], [/gemini.?2\.5.?flash.?lite/i, [0.1, 0.4]], [/gemini.?2\.5.?flash/i, [0.3, 2.5]],
    [/gemma/i, [0.15, 0.6]],
    [/glm.?[\d.]*.?flash/i, [0.15, 0.5]], [/glm/i, [1.4, 4.4]],
    [/deepseek/i, [0.3, 1.2]],
    [/kimi|moonshot/i, [3, 15]],
  ];
  function defPrice(model) {
    for (const [re, v] of DEF_PRICES) if (re.test(model)) return typeof v === "function" ? v() : v;
    return null;
  }
  const PROV_NAME = { google_vertex: "Vertex AI", google: "Google AI Studio", anthropic: "Anthropic", claude_subscription: "Claude (구독)", openai: "OpenAI 호환", custom: "커스텀", nanogpt: "NanoGPT", openrouter: "OpenRouter", deepseek: "DeepSeek", zai: "Z.ai", xai: "xAI", mistral: "Mistral", cohere: "Cohere", arli: "ArliAI" };
  // 사이트 이름: 그 공급자로 된 내 연결 이름을 붙여서 (예: "Custom · LinkAPI")
  function siteName(prov) {
    const names = (data.conns || []).filter((c) => c.provider === prov).map((c) => c.name).filter(Boolean);
    const base = PROV_NAME[prov] || prov || "알 수 없음";
    return names.length ? `${base} · ${names.slice(0, 2).join(", ")}${names.length > 2 ? "…" : ""}` : base;
  }
  const siteCur = (prov) => apw().siteCur[prov] || PRESETS[apw().sitePre?.[prov] || ""]?.cur || "USD";
  /* ── 링크API 가격표 (2026-11-01, 사이트 화면 기준 · CN¥) ──
     t: [입력, 출력] 100만 토큰당(적힌 값 — 실제는 사이트 곱하기 ×1.6, 이름 끝 -r은 그대로)
     c: 한 번 부를 때마다 고정 가격 ([次]·[SP]·[free]) — 곱하기 없음 */
  const LINK_T = {
    "claude-fable-5": [5, 25], "claude-fable-5-1": [5, 25], "claude-haiku-4-5-20251001": [0.5, 2.5], "claude-haiku-4-5-20251001-r": [0.5, 2.5], "claude-haiku-5-5": [0.14, 0.7],
    "claude-opus-4-5-20251101": [4, 20], "claude-opus-4-6": [2.5, 12.5], "claude-opus-4-6-max": [8, 40], "claude-opus-4-6-r": [2.5, 12.5], "claude-opus-4-6-thinking": [2.5, 12.5],
    "claude-opus-4-7": [2.5, 12.5], "claude-opus-4-7-r": [2.5, 12.5], "claude-opus-4-8": [2.5, 12.5], "claude-opus-4-8-r": [2.5, 12.5], "claude-opus-5": [2.5, 12.5], "claude-opus-5-r": [2.5, 12.5], "claude-opus-5-max": [8, 40],
    "claude-opus-5-5": [2, 10], "claude-opus-5-5-r": [2, 10], "claude-opus-5-5-max": [6.4, 32],
    "claude-sonnet-4-6": [1.5, 7.5], "claude-sonnet-4-6-r": [1.5, 7.5], "claude-sonnet-4-6-thinking": [1.5, 7.5], "claude-sonnet-5": [1, 5], "claude-sonnet-5-r": [1, 5], "claude-sonnet-5-5": [1, 5], "claude-sonnet-5-5-r": [1, 5],
    "codex-auto-review": [0.04, 0.24],
    "gemini-2.5-flash-r": [0.15, 1.25], "gemini-2.5-pro": [0.625, 5], "gemini-2.5-pro-r": [0.625, 5], "gemini-3-flash-preview": [0.25, 1.5], "gemini-3-flash-preview-r": [0.25, 1.5],
    "gemini-3-pro-image": [3.2, 192], "gemini-3-pro-preview": [1, 6], "gemini-3-pro-preview-r": [1, 6], "gemini-3.1-flash-image": [0.8, 96], "gemini-3.1-flash-image-preview": [0.8, 96],
    "gemini-3.1-flash-lite": [0.125, 0.75], "gemini-3.1-flash-lite-r": [0.125, 0.752], "gemini-3.1-flash-lite-preview": [0.4, 2.4], "gemini-3.1-pro-preview": [1, 6], "gemini-3.1-pro-preview-r": [1, 6],
    "gemini-3.5-flash": [0.75, 4.5], "gemini-3.5-flash-r": [0.75, 4.5], "gemini-3.5-flash-lite": [0.15, 1.25], "gemini-3.5-flash-lite-r": [0.15, 1.25],
    "gemini-3.6-flash": [0.375, 1.875], "gemini-3.6-flash-r": [0.375, 1.875], "gemini-3.7-flash": [0.375, 1.875], "gemini-3.7-flash-r": [0.375, 1.875], "gemini-3.8-flash": [0.375, 1.875], "gemini-3.8-flash-r": [0.375, 1.875],
    "gemini-4-argon": [1, 5], "gemini-4-argon-high": [1, 5], "gemini-4-argon-r": [1, 5],
    "glm-5.2": [3.2, 11.2], "glm-5.3": [3.2, 11.2], "glm-5.3-flash": [0.16, 0.56],
    "gpt-4.1": [1, 4], "gpt-4.1-mini": [0.2, 0.8], "gpt-4o": [1.25, 5], "gpt-4o-mini": [0.075, 0.3], "gpt-5": [2.375, 19], "gpt-5-mini": [0.125, 1], "gpt-5-nano": [0.095, 0.76],
    "gpt-5.1": [2.375, 19], "gpt-5.2": [3.325, 26.6], "gpt-5.3-codex": [3.325, 26.6], "gpt-5.4": [4.75, 28.5], "gpt-5.4-mini": [0.375, 2.25], "gpt-5.4-nano": [0.38, 2.375],
    "gpt-5.5": [4, 24], "gpt-5.5-pro": [96, 576], "gpt-5.6-luna": [0.04, 0.24], "gpt-5.6-sol": [0.8, 4],
  };
  const LINK_C = {
    "[次]claude-fable-5": 0.2, "[次]claude-fable-5-1": 0.2, "[次]claude-opus-4-5": 0.2, "[次]claude-opus-4-6": 0.2, "[次]claude-opus-4-6-thinking": 0.2, "[次]claude-opus-4-7": 0.2, "[次]claude-opus-4-7-thinking": 0.2,
    "[次]claude-opus-4-8": 0.2, "[次]claude-opus-5": 0.2, "[次]claude-opus-5-5": 0.2, "[次]claude-sonnet-4-6": 0.15, "[次]claude-sonnet-4-6-thinking": 0.15, "[次]claude-sonnet-5": 0.15,
    "[次]deepseek-v4-flash": 0.015, "[次]deepseek-v4-pro": 0.05, "[次]deepseek-v4.1-flash": 0.04,
    "[次]gemini-2.5-pro": 0.03, "[次]gemini-3-flash-preview": 0.015, "[次]gemini-3-pro-preview": 0.05, "[次]gemini-3.1-pro-preview": 0.05,
    "[次]gemini-3.5-flash": 0.02, "[次]gemini-3.6-flash": 0.02, "[次]gemini-3.7-flash": 0.02, "[次]gemini-3.8-flash": 0.02, "[次]gemini-4-argon": 0.05,
    "[次]glm-5.1": 0.03, "[次]glm-5.2": 0.03, "[次]glm-5.3": 0.05, "[次]glm-5.3-flash": 0.035, "[次]grok-4.5": 0.015, "[次]grok-4.6": 0.03, "[次]grok-4.7": 0.015,
    "[SP]claude-fable-5": 0.1, "[SP]claude-fable-5-1": 0.1, "[SP]claude-opus-4-6": 0.1, "[SP]claude-opus-4-7": 0.1, "[SP]claude-opus-4-8": 0.1, "[SP]claude-opus-5": 0.1, "[SP]claude-opus-5-5": 0.1,
    "[SP]claude-sonnet-4-6": 0.1, "[SP]claude-sonnet-5": 0.1, "[SP]deepseek-v4-flash": 0.015, "[SP]deepseek-v4-pro": 0.02, "[SP]deepseek-v4.1-flash": 0.03,
    "gemini-2.5-flash-image": 0.08, "gemini-3-pro-image-c": 0.18, "gemini-3-pro-image-preview": 0.35, "gemini-3.1-flash-image-c": 0.12, "gemini-3.1-flash-lite-image": 0.06,
  };
  const PRESETS = { linkapi: { cur: "CNY", mul: 1.6 } };
  const nm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, "");
  const LINK_T2 = Object.fromEntries(Object.entries(LINK_T).map(([k, v]) => [nm(k), v]));
  const LINK_C2 = Object.fromEntries(Object.entries(LINK_C).map(([k, v]) => [nm(k), v]));
  const sitePre = (prov) => apw().sitePre?.[prov] || "";
  const siteMul = (prov) => { const v = apw().siteMul?.[prov]; return v === "" || v == null ? (PRESETS[sitePre(prov)]?.mul || 1) : Number(v) || 1; };
  const isCallName = (name) => /^\s*\[[^\]]+\]/.test(name);
  // 사이트 기본 단가 (그 사이트 통화) — {pin, pout, pcall, src} · 곱하기 적용(회당·-r 제외)
  function siteDefault(prov, name) {
    const pre = sitePre(prov), key = nm(name), mul = siteMul(prov), skipR = /-r$/i.test(name.trim());
    if (pre === "linkapi") {
      if (/^\[free\]/i.test(key)) return { pin: 0, pout: 0, pcall: 0, src: "pre" };
      if (LINK_C2[key] != null) return { pin: 0, pout: 0, pcall: LINK_C2[key], src: "pre" };
      if (LINK_T2[key]) { const m = skipR ? 1 : mul; return { pin: LINK_T2[key][0] * m, pout: LINK_T2[key][1] * m, pcall: 0, src: "pre" }; }
    }
    const d = defPrice(name.replace(/^\s*\[[^\]]+\]\s*/, ""));
    if (!d || isCallName(name)) return null;
    const c = siteCur(prov), m = skipR ? 1 : mul;
    return { pin: fromUSD(d[0], c) * m, pout: fromUSD(d[1], c) * m, pcall: 0, src: "def" };
  }


  const ap = { busy: false, err: "", at: 0, done: 0, todo: 0, from: "", hours: {}, cache: null, gm: null };
  const AP_LS = "mlh-api-usage-v3";
  function apCache() {
    if (ap.cache) return ap.cache;
    try { ap.cache = JSON.parse(localStorage.getItem(AP_LS) || "null"); } catch { ap.cache = null; }
    if (!ap.cache || typeof ap.cache !== "object" || !ap.cache.chats) ap.cache = { from: "", chats: {} };
    return ap.cache;
  }
  function apSaveCache() { try { localStorage.setItem(AP_LS, JSON.stringify(ap.cache)); } catch { /* 가득 참 · 사생활 모드 */ } }
  const hourKey = (t) => { const d = new Date(t); return `${ymd(d)}T${pad2(d.getHours())}`; };
  function apFrom() {
    const now = new Date(); let from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    for (const w of wid()) if (w.kind === "credit" && (w.mode || "gc") === "gc" && w.at) from = Math.min(from, Date.parse(w.at) || from);
    from = Math.max(from, now.getTime() - AP_DAYS_MAX * 86400000);
    const d = new Date(from); d.setMinutes(0, 0, 0); return d.toISOString();
  }
  const parseX = (x) => { if (x && typeof x === "object") return x; try { return JSON.parse(x || "{}") || {}; } catch { return {}; } };
  async function apScanChat(c, fromMs) {
    const out = {}; let before = "", pages = 0;
    const add = (ex, ts) => {
      const t = Date.parse(ts || ""); if (!t || t < fromMs) return;
      const g = parseX(ex).generationInfo; if (!g || typeof g !== "object") return;
      // 구글(Gemini·Vertex)은 생각(추론) 토큰을 출력 토큰과 따로 알려 줌 → 요금은 출력으로 매겨지니 더해 줌
      // (OpenAI·Claude는 이미 출력 토큰 안에 들어 있어서 그대로)
      const th = Number(g.tokensReasoning) || 0, gg = /google|gemini|vertex/i.test(String(g.provider || ""));
      const p = Number(g.tokensPrompt) || 0, o = (Number(g.tokensCompletion) || 0) + (gg ? th : 0);
      if (!p && !o) return;
      const k = hourKey(t), m = `${g.provider || "?"}${SEP}${g.model || "unknown"}`;
      const h = out[k] || (out[k] = {}), r = h[m] || (h[m] = [0, 0, 0, 0]);
      r[0] += p; r[1] += o; r[2] += Math.max(1, Number(g.requestCount) || 1); r[3] = (r[3] || 0) + th;
    };
    while (pages++ < Math.ceil(8000 / AP_PAGE)) {
      const rows = await api(`/chats/${encodeURIComponent(c.id)}/messages?limit=${AP_PAGE}${before ? "&before=" + encodeURIComponent(before) : ""}`);
      if (!Array.isArray(rows) || !rows.length) break;
      for (const m of rows) {
        if (m.role === "user") continue;
        if (Number(m.swipeCount) > 1) {
          const sw = await api(`/chats/${encodeURIComponent(c.id)}/messages/${encodeURIComponent(m.id)}/swipes`).catch(() => null);
          if (Array.isArray(sw) && sw.length) { for (const x of sw) add(x.extra, x.createdAt || m.createdAt); continue; }
        }
        add(m.extra, m.createdAt);
      }
      // 브라우저가 화면을 그리고 입력을 처리할 기회를 준다.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const first = rows[0];
      if (rows.length < AP_PAGE || Date.parse(first.createdAt || "") < fromMs) break;
      before = `${first.createdAt}|${encodeURIComponent(first.id)}`;
    }
    return out;
  }
  // Vertex: 구글 카드에 서비스 계정/로그인이 있으면 오늘·이번 달을 구글이 센 토큰으로
  async function apGoogle() {
    const w = wid().find((x) => x.kind === "credit" && x.mode === "gc" && hasG(x) && (x.sa || oValid(x)));
    if (!w) { ap.gm = null; return; }
    const now = new Date(), t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    try { ap.gm = { today: await gTokens(w, t0, Date.now()), month: await gTokens(w, m0, Date.now()), at: Date.now(), err: "" }; }
    catch (e) { ap.gm = { ...(ap.gm || {}), err: e?.message === "SIGNIN" ? "" : errText(e) }; }
  }
  /* ── 확장 프로그램이 부른 모델(/api/generate/raw) 엿보기 ──
     마리나라가 토큰 수를 돌려주지 않아서 주고받은 글자 수로 어림 (이 기기에서 홈이 켜져 있을 때만, 생각 토큰은 모름) */
  const EXT_LS = "mlh-ext-usage-v1";
  const estTok = (str) => { const t = String(str || ""); const ko = (t.match(/[\u3131-\u318e\uac00-\ud7a3\u3040-\u30ff\u4e00-\u9fff]/g) || []).length; return Math.ceil(ko * 1.1 + (t.length - ko) / 4); };
  // 서버(마리나라 확장 저장소)에 하루 단위로 모아 둠 → 모든 기기 공통. 저장할 때 서버 값을 다시 읽어 합쳐서 기기끼리 덮어쓰지 않게
  const ext = { cache: null, pending: {}, timer: 0, loaded: false };
  const extAddTo = (days, day, m, a) => { const D = days[day] || (days[day] = {}), r = D[m] || (D[m] = [0, 0, 0]); r[0] += a[0]; r[1] += a[1]; r[2] += a[2]; };
  async function extLoad() {
    if (ext.loaded) return; ext.loaded = true;
    try { const v = (await store?.get()) || {}; ext.cache = v.mallangExt && v.mallangExt.days ? v.mallangExt : { days: {} }; } catch { ext.cache = { days: {} }; ext.loaded = false; }
    // 예전(이 기기에만 저장) 기록 옮기기
    try { const old = JSON.parse(localStorage.getItem(EXT_LS) || "null"); if (old?.hours) { for (const [k, H] of Object.entries(old.hours)) for (const [m, r] of Object.entries(H)) { extAddTo(ext.pending, k.slice(0, 10), m, r); extAddTo(ext.cache.days, k.slice(0, 10), m, r); } localStorage.removeItem(EXT_LS); extFlushSoon(); } } catch {}
  }
  function extFlushSoon() { clearTimeout(ext.timer); ext.timer = setTimeout(extFlush, 15000); }
  async function extFlush() {
    if (!store || !Object.keys(ext.pending).length) return;
    const add = ext.pending; ext.pending = {};
    try {
      const v = (await store.get()) || {}, cur = v.mallangExt && v.mallangExt.days ? v.mallangExt : { days: {} };
      for (const [day, D] of Object.entries(add)) for (const [m, r] of Object.entries(D)) extAddTo(cur.days, day, m, r);
      const cut = ymd(new Date(Date.now() - 70 * 86400000)); for (const d of Object.keys(cur.days)) if (d < cut) delete cur.days[d];
      await store.patch({ mallangExt: cur }); ext.cache = cur;
    } catch { for (const [day, D] of Object.entries(add)) for (const [m, r] of Object.entries(D)) extAddTo(ext.pending, day, m, r); extFlushSoon(); }
  }
  cleanups.push(() => { clearTimeout(ext.timer); extFlush(); });
  function extAdd(prov, model, p, o) {
    const day = ymd(new Date()), m = `${prov || "?"}${SEP}${model || "unknown"}`;
    extAddTo(ext.pending, day, m, [p, o, 1]);
    if (ext.cache) extAddTo(ext.cache.days, day, m, [p, o, 1]);
    extFlushSoon();
  }
  // 영수증 계산용: 하루 묶음을 그날 0시 칸으로
  function extHours() {
    const out = {}, days = ext.cache?.days || {};
    for (const [d, D] of Object.entries(days)) { const H = out[d + "T00"] = {}; for (const [m, r] of Object.entries(D)) H[m] = [r[0], r[1], r[2], 0]; }
    if (!ext.cache) for (const [d, D] of Object.entries(ext.pending)) { const H = out[d + "T00"] || (out[d + "T00"] = {}); for (const [m, r] of Object.entries(D)) H[m] = [r[0], r[1], r[2], 0]; }
    return out;
  }
  if (!window.__mlhRawSpy) {
    const orig = window.fetch;
    window.__mlhRawSpy = true;
    const spy = async function (input, init) {
      const res = await orig.apply(this, arguments);
      try {
        const url = typeof input === "string" ? input : input?.url || "";
        if (/\/api\/generate\/raw(\?|$)/.test(url) && (init?.method || "POST").toUpperCase() === "POST" && res.ok) {
          const body = JSON.parse(typeof init?.body === "string" ? init.body : "{}");
          const conn = (data.conns || []).find((c) => c.id === body.connectionId) || (data.conns || []).find((c) => truthy(c.isDefault));
          const pin = estTok((body.messages || []).map((m) => typeof m.content === "string" ? m.content : JSON.stringify(m.content || "")).join("\n"));
          res.clone().text().then((txt) => {
            let out = "";
            try { const j = JSON.parse(txt); out = j.content || ""; }
            catch { for (const line of txt.split("\n")) { const d = line.replace(/^data:\s*/, ""); try { const j = JSON.parse(d); out += j.content || j.delta || j.text || j.data?.content || ""; } catch {} } }
            if (conn) extAdd(conn.provider, conn.model, pin, estTok(out));
          }).catch(() => {});
        }
      } catch { /* 엿보기 실패는 무시 */ }
      return res;
    };
    window.fetch = spy;
    cleanups.push(() => { if (window.fetch === spy) window.fetch = orig; window.__mlhRawSpy = false; });
  }
  // 진행률은 텍스트만 바꾸고, 완료 뒤에도 관련 카드만 갱신한다.
  function apPaint(progressOnly = false) {
    if (!root) return;
    const foot = root.querySelector(".mlh-rcptcard .mlh-rc-foot");
    if (foot) {
      const label = foot.querySelector("span"), button = foot.querySelector("[data-apre]");
      if (label) label.textContent = ap.busy ? `읽는 중 ${ap.done}/${ap.todo || "…"}` : `확인 ${ap.at ? new Date(ap.at).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" }) : "—"}`;
      if (button) button.disabled = ap.busy;
    }
    if (progressOnly || drag || adrag || arranging) return;
    for (const w of wid()) {
      if ((w.kind !== "rcpt" && w.kind !== "credit") || widEdit === w.id) continue;
      const slot = [...root.querySelectorAll(".mlh-slot[data-card]")].find((el) => el.dataset.card === String(w.id));
      const card = slot?.querySelector(":scope > .mlh-card");
      if (!card || card.contains(document.activeElement) && document.activeElement.matches("input, textarea, select")) continue;
      card.outerHTML = widHTML(w);
    }
  }
  async function apScan(force) {
    if (ap.busy || !wid().some((w) => w.kind === "rcpt" || w.kind === "credit")) return;
    if (!force && Date.now() - ap.at < AP_STALE) return;
    ap.busy = true; ap.err = ""; ap.done = 0; ap.todo = 0; apPaint(true);
    fxLoad(false);
    try {
      const from = apFrom(), fromMs = Date.parse(from), cache = apCache();
      if (cache.from !== from) { cache.from = from; cache.chats = {}; }
      const chats = (await api("/chats").catch(() => [])) || [];
      const live = chats.filter((c) => Date.parse(c.lastMessageAt || c.updatedAt || "") >= fromMs);
      const keep = {};
      const todo = live.filter((c) => { const k = `${c.lastMessageAt || ""}|${c.updatedAt || ""}`, hit = cache.chats[c.id]; if (hit && hit.k === k) { keep[c.id] = hit; return false; } return true; });
      ap.todo = todo.length;
      let i = 0;
      const worker = async () => {
        while (i < todo.length) {
          const c = todo[i++];
          try { keep[c.id] = { k: `${c.lastMessageAt || ""}|${c.updatedAt || ""}`, h: await apScanChat(c, fromMs) }; }
          catch { /* 이 방은 다음에 */ }
          ap.done++; if (ap.done % 4 === 0 || ap.done === ap.todo) apPaint(true);
        }
      };
      // iOS는 동시 처리량을 낮춰 메모리를 아끼고, 다른 기기는 기존 속도를 유지한다.
      const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      await Promise.all(Array.from({ length: ios ? 2 : 3 }, () => worker()));
      cache.chats = keep; apSaveCache();
      const hours = {};
      await extLoad();
      for (const { h } of [...Object.values(keep), { h: extHours() }]) for (const [k, ms] of Object.entries(h || {})) {
        const H = hours[k] || (hours[k] = {});
        for (const [m, r] of Object.entries(ms)) { const R = H[m] || (H[m] = [0, 0, 0, 0]); R[0] += r[0]; R[1] += r[1]; R[2] += r[2]; R[3] += r[3] || 0; }
      }
      ap.hours = hours; ap.from = from; ap.at = Date.now();
      if (wid().some((w) => w.kind === "rcpt")) await apGoogle();
    } catch (e) { ap.err = "사용량을 읽지 못했어요: " + (e?.message || e); }
    finally { ap.busy = false; apPaint(); }
  }
  const apModelName = (m) => m.split(SEP)[1] || m;
  const apProv = (m) => m.includes(SEP) ? m.split(SEP)[0] : "";
  // 단가 찾기: 사이트별로 적은 값 → 옛 값(모델만, $) → 기본값($). 돌려주는 값은 $ 기준
  // 내가 적은 값은 그대로(곱하기 안 함) · [입력, 출력, 회당]
  function apPrice(m) {
    const P = apw(), prov = apProv(m), name = apModelName(m), own = P.price[prov + SEP + name], c = siteCur(prov);
    const has = (x) => x !== "" && x != null && Number(x) >= 0;
    if (own && (has(own[0]) || has(own[1]) || has(own[2]))) return { pin: toUSD(Number(own[0]) || 0, c), pout: toUSD(Number(own[1]) || 0, c), pcall: toUSD(Number(own[2]) || 0, c), src: "set" };
    const old = P.price[name];
    if (old && (Number(old[0]) > 0 || Number(old[1]) > 0)) return { pin: Number(old[0]) || 0, pout: Number(old[1]) || 0, pcall: 0, src: "set" };
    const rw = relayFor(m); if (rw) return { relay: rw, src: "relay" };
    const d = siteDefault(prov || "", name);
    return d ? { pin: toUSD(d.pin, c), pout: toUSD(d.pout, c), pcall: toUSD(d.pcall, c), src: d.src } : null;
  }
  function apCost(m, p, o, n = 0) {
    const pr = apPrice(m); if (!pr) return null;
    if (pr.relay) return toUSD(relayCost(pr.relay, m, p, o, n), pr.relay.cur === "CNY" ? "CNY" : "USD");
    return (p * pr.pin + o * pr.pout) / 1e6 + n * pr.pcall;
  }
  // 기간(시작 시각~) 합계 — filter(m)로 모델 거르기 · 금액은 $
  function apSum(fromMs, filter) {
    const tot = { n: 0, p: 0, o: 0, th: 0, cost: 0, unpriced: 0, models: {}, sites: {} };
    for (const [k, H] of Object.entries(ap.hours)) {
      if (Date.parse(k + ":00:00") < fromMs) continue;
      for (const [m, r] of Object.entries(H)) {
        if (filter && !filter(m)) continue;
        const c = apCost(m, r[0], r[1], r[2]), prov = apProv(m);
        tot.n += r[2]; tot.p += r[0]; tot.o += r[1]; tot.th += r[3] || 0;
        if (c == null) tot.unpriced += r[2]; else tot.cost += c;
        const name = apModelName(m), x = tot.models[name] || (tot.models[name] = { n: 0, p: 0, o: 0, cost: 0, priced: c != null });
        x.n += r[2]; x.p += r[0]; x.o += r[1]; if (c != null) x.cost += c; else x.priced = false;
        const S = tot.sites[prov] || (tot.sites[prov] = { n: 0, cost: 0, unpriced: 0 });
        S.n += r[2]; if (c == null) S.unpriced += r[2]; else S.cost += c;
      }
    }
    return tot;
  }
  const kTok = (n) => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + "k" : String(n | 0);
  const usd = (v) => "$" + (v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : v.toFixed(3));
  const won = (v, rate) => rate > 0 ? "≈₩" + Math.round(v * rate).toLocaleString("ko-KR") : "";
  // 사이트별 모델 목록 (마리나라 기록 + 구글 모니터링 + 적어 둔 단가)
  function apSiteModels() {
    const by = {};
    const add = (prov, name) => (by[prov] || (by[prov] = new Set())).add(name);
    for (const H of Object.values(ap.hours)) for (const m of Object.keys(H)) add(apProv(m), apModelName(m));
    for (const k of Object.keys(apw().price)) if (k.includes(SEP)) add(apProv(k), apModelName(k));
    for (const w of wid()) if (w.kind === "credit" && w.mon) for (const m of Object.keys(monSum(w))) add("google_vertex", m);
    if (ap.gm?.month) for (const m of Object.keys(ap.gm.month)) add("google_vertex", m);
    return Object.entries(by).sort((a, b) => a[0].localeCompare(b[0])).map(([p, s]) => [p, [...s].sort()]);
  }
  const monCost = (T) => { let c = 0, un = 0; for (const [m, r] of Object.entries(T || {})) { const x = apCost("google_vertex" + SEP + m, r[0], r[1]); if (x == null) { if (r[0] + r[1]) un++; } else c += x; } return { c, un }; };

  // 영수증 합계: 사이트마다 가장 정확한 출처 하나만 (겹쳐 세지 않게)
  //  Vertex = 구글 모니터링(있으면) · 중계 사이트 = 그 사이트가 알려 준 사용액(연결을 골라 둔 경우) · 나머지 = 마리나라 기록 × 단가
  const hostOf = (u) => { try { return new URL(/^https?:/i.test(String(u)) ? u : "https://" + u).hostname.replace(/^(www|api)\./, ""); } catch { return ""; } };
  // 이 중계 카드에 해당하는 마리나라 연결들: 골라 둔 게 있으면 그것, 없으면 사이트 주소가 같은 연결 전부
  function relayConns(w) {
    const all = data.conns || [];
    if (w.conn) return all.filter((c) => c.id === w.conn);
    const h = hostOf(w.url); if (!h) return [];
    return all.filter((c) => hostOf(c.baseUrl || "") === h || String(c.baseUrl || "").includes(h));
  }
  // 중계 카드: 기록을 시작하기 전 몫을 마리나라 기록으로 (사이트 통화)
  async function relayQpu(w, base) {
    if (w.qpu?.at && Date.now() - w.qpu.at < 86400000) return w.qpu.v;
    let v = 500000;
    try { const st = (await getJ(base + "/api/status"))?.data || {}; v = Number(st.quota_per_unit) || v; const dt = String(st.quota_display_type || "").toUpperCase(); if (dt === "USD" && w.cur === "CNY" && Number(st.usd_exchange_rate) > 0) v = v / Number(st.usd_exchange_rate); } catch {}
    w.qpu = { at: Date.now(), v }; return v;
  }
  const relayLogKey = (w) => "mlh-relay-log-" + (hostOf(w.url) || "site") + "-" + w.id;
  function relayLogStore(w) {
    let st = null; try { st = JSON.parse(localStorage.getItem(relayLogKey(w)) || "null"); } catch {}
    if (!st || !Array.isArray(st.rows)) st = { rows: [], ids: {} };
    if (!st.ids) { st.ids = {}; }
    return st;
  }
  function relayLogSave(w, st) {
    const cut = Date.now() - 70 * 86400000;
    if (st.rows.some((r) => r[0] < cut)) st.rows = st.rows.filter((r) => r[0] >= cut);
    if (Object.keys(st.ids).length > st.rows.length * 2 + 2000) { st.ids = {}; }
    try { localStorage.setItem(relayLogKey(w), JSON.stringify(st)); } catch { try { st.ids = {}; st.rows = st.rows.slice(-20000); localStorage.setItem(relayLogKey(w), JSON.stringify(st)); } catch {} }
  }
  // 실시간 단가: New API /api/pricing → 100만 토큰당(사이트 단위) = model_ratio × 2, 출력 = × completion_ratio, 회당 = model_price
  async function relayPricing(w, base) {
    try {
      const j = await getJ(base + "/api/pricing");
      const list = Array.isArray(j?.data) ? j.data : Array.isArray(j?.data?.models) ? j.data.models : null;
      if (!list) throw new Error(j?.message || "목록 없음");
      const qpu = await relayQpu(w, base), scale = 500000 / qpu, rows = {};
      for (const x of list) {
        const name = nm(x.model_name || x.model || ""); if (!name) continue;
        if (Number(x.quota_type) === 1) rows[name] = { c: (Number(x.model_price) || 0) * scale };
        else { const i = (Number(x.model_ratio) || 0) * 2 * scale; rows[name] = { t: [i, i * (Number(x.completion_ratio) || 1)] }; }
      }
      w.lp = { at: Date.now(), rows, n: Object.keys(rows).length, err: "" };
    } catch (e) { w.lp = { at: Date.now(), rows: w.lp?.rows || null, n: w.lp?.n || 0, err: errText(e) }; }
    savePrefs(); render();
  }
  let relayMemo = { key: "", list: [] };
  function relayFor(m) {
    const ws = wid().filter((x) => x.kind === "credit" && x.mode === "relay" && x.url);
    if (!ws.length) return null;
    const key = (data.conns || []).length + "|" + ws.map((x) => x.id + x.url + (x.conn || "")).join(",");
    if (relayMemo.key !== key) relayMemo = { key, list: ws.map((x) => [x, relayMatcher(x)]) };
    for (const [x, hit] of relayMemo.list) if (hit(m)) return x;
    return null;
  }
  // 이 사이트로 보낸 기록 고르기: 연결 종류 + 그 연결의 모델 이름 (연결에 모델이 없으면 종류만)
  function relayMatcher(w) {
    const cs = relayConns(w), pairs = new Set(), anyOf = new Set();
    for (const c of cs) { if (!c.provider) continue; if (c.model) pairs.add(c.provider + SEP + nm(c.model)); else anyOf.add(c.provider); }
    return (m) => pairs.has(apProv(m) + SEP + nm(apModelName(m))) || anyOf.has(apProv(m));
  }
  // 이 사이트 가격(사이트 통화): 내가 적은 값 → 사이트 가격표(링크API면 그 표 × 곱하기) → 공식 × 곱하기
  function relayCost(w, m, p, o, n) {
    const P = apw(), own = P.price[m];
    if (own && own.some((x) => x !== "" && x != null)) return fromUSD(apCost(m, p, o, n) || 0, w.cur === "CNY" ? "CNY" : "USD");
    const name = apModelName(m), key = nm(name), linky = /linkapi/i.test(hostOf(w.url)), mul = Number(w.mul) > 0 ? Number(w.mul) : linky ? 1.6 : 1, noMul = /-r$/i.test(name.trim());
    const cur = w.cur === "CNY" ? "CNY" : "USD";
    const live = w.lp?.rows?.[key];
    if (live) { if (live.c != null) return n * live.c; if (live.t) return (p * live.t[0] + o * live.t[1]) / 1e6 * (noMul ? 1 : mul); }
    if (linky) {
      if (/^\[free\]/i.test(key)) return 0;
      if (LINK_C2[key] != null) return n * LINK_C2[key];
      if (LINK_T2[key]) return (p * LINK_T2[key][0] + o * LINK_T2[key][1]) / 1e6 * (noMul ? 1 : mul);
    }
    const d = defPrice(name.replace(/^\s*\[[^\]]+\]\s*/, "")); if (!d) return 0;
    return fromUSD((p * d[0] + o * d[1]) / 1e6, cur) * (noMul ? 1 : mul);
  }
  function relayFill(w, from, to) {
    if (!(to > from)) return 0;
    const hit = relayMatcher(w); let v = 0;
    for (const [k, H] of Object.entries(ap.hours)) { const t = Date.parse(k + ":00:00"); if (t < from || t >= to) continue;
      for (const [m, r] of Object.entries(H)) if (hit(m)) v += relayCost(w, m, r[0], r[1], r[2]); }
    return v;
  }
  function relayPeriods(w) {
    const L = w.last; if (!L) return null;
    if (!L.trk) return { today: L.today, month: L.month };
    const now = new Date(), t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const ft = relayFill(w, t0, Math.max(t0, L.daySince || t0)), fm = relayFill(w, m0, Math.max(m0, L.monthSince || m0));
    return { today: L.today + ft, month: L.month + fm, ft, fm };
  }
  function vxMatcher() {
    const vx = (data.conns || []).filter((c) => c.provider !== "google_vertex" && /aiplatform\.googleapis\.com/i.test(String(c.baseUrl || "")));
    const pairs = new Set(vx.map((c) => c.provider + SEP + nm(c.model || ""))), anyP = new Set(vx.filter((c) => !c.model).map((c) => c.provider)), inVx = apw().inVx || {};
    return (m) => apProv(m) === "google_vertex" || pairs.has(apProv(m) + SEP + nm(apModelName(m))) || anyP.has(apProv(m)) || !!inVx[apProv(m)];
  }
  // 오늘 쓴 모델 전부: Vertex = 구글 집계 · 로그 있는 중계 사이트 = 사이트 로그 · 나머지 = 채팅 기록 (겹치지 않게)
  function apTodayModels() {
    const now = new Date(), t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), out = [];
    const gm = ap.gm?.today, vx = gm ? vxMatcher() : null;
    if (gm) for (const [m, r] of Object.entries(gm)) if (r[0] + r[1] > 0) out.push({ name: m, site: "Vertex AI", src: "G", cost: apCost("google_vertex" + SEP + m, r[0], r[1]), tok: r[0] + r[1] });
    const logged = [];
    for (const w of wid()) {
      if (w.kind !== "credit" || w.mode !== "relay" || w.last?.src !== "logs") continue;
      logged.push(w);
      const st = relayLogStore(w), by = {};
      for (const [t, q, mdl] of st.rows) if (t >= t0) { const x = by[mdl || "?"] || (by[mdl || "?"] = { q: 0, n: 0 }); x.q += q; x.n++; }
      for (const [mdl, x] of Object.entries(by)) out.push({ name: mdl, site: w.name || hostOf(w.url), src: "site", cost: toUSD(x.q, w.cur === "CNY" ? "CNY" : "USD"), n: x.n });
    }
    const nanoW = wid().filter((x) => x.kind === "credit" && x.mode === "nano" && x.last?.nu);
    for (const w of nanoW) for (const [mdl, r] of Object.entries(w.last.nu.days[w.last.nu.today] || {})) out.push({ name: mdl, site: w.name || "NanoGPT", src: "site", cost: r.c, n: r.n, tok: r.i + r.o + r.th });
    const chat = {};
    for (const [k, H] of Object.entries(ap.hours)) { if (Date.parse(k + ":00:00") < t0) continue;
      for (const [m, r] of Object.entries(H)) {
        if (vx && vx(m)) continue;
        if (nanoW.length && apProv(m) === "nanogpt") continue;
        const rw = relayFor(m); if (rw && logged.includes(rw)) continue;
        const x = chat[m] || (chat[m] = { p: 0, o: 0, n: 0 }); x.p += r[0]; x.o += r[1]; x.n += r[2];
      } }
    for (const [m, x] of Object.entries(chat)) { const rw = relayFor(m); out.push({ name: apModelName(m), site: rw ? (rw.name || hostOf(rw.url)) : (PROV_NAME[apProv(m)] || apProv(m)), src: "chat", cost: apCost(m, x.p, x.o, x.n), n: x.n, tok: x.p + x.o }); }
    return out.sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1));
  }
  function apTotals() {
    const now = new Date(), t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const T = apSum(t0), M = apSum(m0), rows = {};
    const relayHosts = new Set(wid().filter((x) => x.kind === "credit" && x.mode === "relay").map((x) => hostOf(x.url)).filter(Boolean));
    const shortName = (prov) => (data.conns || []).find((c) => c.provider === prov && !relayHosts.has(hostOf(c.baseUrl || "")))?.name || PROV_NAME[prov] || prov || "Other";
    const row = (prov) => rows[prov] || (rows[prov] = { prov, name: shortName(prov), t: 0, m: 0, src: "chat", tn: 0, mn: 0, un: 0 });
    for (const [p, s] of Object.entries(T.sites)) { const r = row(p); r.t = s.cost; r.tn = s.n; }
    for (const [p, s] of Object.entries(M.sites)) { const r = row(p); r.m = s.cost; r.mn = s.n; r.un = s.unpriced; }
    if (ap.gm?.month) {
      const r = row("google_vertex"), a = monCost(ap.gm.today), b = monCost(ap.gm.month); r.t = a.c; r.m = b.c; r.src = "google"; r.un = b.un; r.name = "Vertex AI";
      const vx = (data.conns || []).filter((c) => c.provider !== "google_vertex" && /aiplatform\.googleapis\.com|vertex/i.test(String(c.baseUrl || "") + " " + String(c.name || "")) && /aiplatform\.googleapis\.com/i.test(String(c.baseUrl || "")));
      const pairs = new Set(vx.map((c) => c.provider + SEP + nm(c.model || ""))), anyP = new Set(vx.filter((c) => !c.model).map((c) => c.provider));
      for (const [k, H] of Object.entries(ap.hours)) { const t = Date.parse(k + ":00:00"); if (t < m0) continue;
        for (const [m, x] of Object.entries(H)) { if (!(pairs.has(apProv(m) + SEP + nm(apModelName(m))) || anyP.has(apProv(m)))) continue; const R2 = rows[apProv(m)]; if (!R2 || apProv(m) === "google_vertex") continue; const c = apCost(m, x[0], x[1], x[2]) || 0; R2.m -= c; if (t >= t0) R2.t -= c; R2.mn -= x[2]; if (c === 0 && apCost(m, x[0], x[1], x[2]) == null) R2.un -= x[2]; } }
    }
    for (const w of wid()) {
      if (w.kind !== "credit" || w.mode !== "relay" || !w.last || !(w.last.acct || w.last.trk)) continue;
      if (w.last.acct && w.last.month == null) continue;
      if (!relayConns(w).length) continue;
      const cur = w.cur === "CNY" ? "CNY" : "USD", hit = relayMatcher(w), PR = relayPeriods(w) || {};
      // 이 사이트로 보낸 채팅 몫은 종류별 칸에서 빼고, 사이트가 센 금액으로 따로 한 줄
      const now = new Date(), t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      for (const [k, H] of Object.entries(ap.hours)) { const t = Date.parse(k + ":00:00"); if (t < m0) continue;
        for (const [m, r] of Object.entries(H)) { if (!hit(m)) continue; const c = apCost(m, r[0], r[1], r[2]) || 0, R2 = rows[apProv(m)]; if (!R2) continue; R2.m -= c; if (t >= t0) R2.t -= c; R2.mn -= r[2]; } }
      const r = row("relay:" + w.id);
      r.name = w.name || hostOf(w.url) || "중계 API"; r.src = "site"; r.m = toUSD(PR.month || 0, cur); r.t = toUSD(PR.today || 0, cur);
    }
    for (const w of wid()) {
      if (w.kind !== "credit" || w.mode !== "nano" || !w.last || w.last.today == null) continue;
      delete rows["nanogpt"];
      const r = row("nano:" + w.id); r.name = w.name || "NanoGPT"; r.src = "site"; r.m = w.last.month || 0; r.t = w.last.today || 0;
    }
    for (const w of wid()) {
      if (w.kind !== "credit" || (w.mode !== "ds" && w.mode !== "or") || !w.last || w.last.today == null) continue;
      delete rows[w.mode === "ds" ? "deepseek" : "openrouter"];
      const r = row(w.mode + ":" + w.id); r.name = w.name || (w.mode === "ds" ? "DeepSeek" : "OpenRouter"); r.src = "site";
      const c = w.mode === "ds" && w.cur === "CNY" ? "CNY" : "USD"; r.m = toUSD(w.last.month || 0, c); r.t = toUSD(w.last.today || 0, c);
    }
    // 직접 표시한 "Vertex에 이미 포함" 사이트는 구글 모니터링이 있을 때 빼기
    if (ap.gm?.month) for (const [p, on] of Object.entries(apw().inVx || {})) if (on && p !== "google_vertex" && rows[p]) delete rows[p];
    for (const r of Object.values(rows)) { if (Math.abs(r.m) < 1e-9) r.m = 0; if (Math.abs(r.t) < 1e-9) r.t = 0; r.m = Math.max(0, r.m); r.t = Math.max(0, r.t); }
    const list = Object.values(rows).filter((r) => r.t || r.m || r.mn > 0 || r.src !== "chat").sort((a, b) => b.m - a.m);
    return { T, M, list, today: list.reduce((a, r) => a + r.t, 0), month: list.reduce((a, r) => a + r.m, 0), un: list.reduce((a, r) => a + r.un, 0) };
  }

  function rcptHTML(w) {
    const ed = widEdit === w.id, P = apw(), D = P.disp === "USD" ? "USD" : "KRW";
    const show = (vUSD) => fmtCur(fromUSD(vUSD, D), D), sub = (vUSD) => D === "KRW" ? usd(vUSD) : won(vUSD, usdKrw());
    const now = new Date(), y = now.getFullYear(), mo = now.getMonth(), m0 = new Date(y, mo, 1).getTime();
    const A = apTotals(), T = A.T, M = A.M;
    const dim = new Date(y, mo + 1, 0).getDate(), el = Math.max(1, (now.getTime() - m0) / 86400000);
    const est = A.month / el * dim;
    const top = Object.entries(M.models).sort((a, b) => (b[1].cost - a[1].cost) || (b[1].n - a[1].n)).slice(0, 5);
    const scanned = ap.at ? new Date(ap.at).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" }) : "—";
    const R = P.rates;
    const priceRow = (prov, name) => {
      const key = prov + SEP + name, pr = P.price[key] || [], c = siteCur(prov), d = siteDefault(prov, name);
      const call = isCallName(name) || (d && d.pcall > 0) || (pr[2] !== "" && pr[2] != null);
      const f = (v) => String(+Number(v).toFixed(c === "KRW" ? 0 : 4));
      const inp = (i, ph) => `<input class="mlh-input" type="number" min="0" step="any" inputmode="decimal" data-fk="apr-${esc(key)}-${i}" data-apr="${esc(key)}" data-i="${i}" value="${pr[i] ?? ""}" placeholder="${ph}">`;
      return call ? `<label class="is-call"><span title="${esc(name)}">${esc(name)}</span>${inp(2, d ? f(d.pcall) +  "/회" : "호출당")}</label>`
        : `<label><span title="${esc(name)}">${esc(name)}</span>${inp(0, d ? f(d.pin) : "입력")}${inp(1, d ? f(d.pout) : "출력")}</label>`;
    };
    const sites = apSiteModels();
    const tools = ed ? `<div class="mlh-ptools">${moveTools(w)}
        ${chips("표시 통화", "apdisp", { id: w.id, disp: D }, "disp", [["KRW", "₩ 원"], ["USD", "$ 달러"]])}
        <div class="mlh-wxset"><span class="mlh-ptl">환율 · ${R ? `${esc(R.day)} 기준` : "불러오는 중…"}</span>
          <div class="mlh-rc-fx"><label>$1당 ₩<input class="mlh-input" type="number" min="0" step="any" data-apfx="fx" value="${esc(P.fx ?? "")}" placeholder="${R ? Math.round(R.KRW * 100) / 100 : "자동"}"></label>
          <label>CN¥1당 ₩<input class="mlh-input" type="number" min="0" step="any" data-apfx="fxc" value="${esc(P.fxc ?? "")}" placeholder="${R ? Math.round(R.KRW / R.CNY * 100) / 100 : "자동"}"></label></div>
          <div class="mlh-empty">비워 두면 오늘 환율을 써요 (하루 한 번 확인).</div></div>
        <div class="mlh-wxset"><span class="mlh-ptl">100만 토큰당 단가 (입력 / 출력) · 사이트별</span>
          ${sites.map(([prov, models]) => `<div class="mlh-rc-site"><div class="mlh-rc-sitehead"><b>${esc(siteName(prov))}</b>${chips("", "apscur", { id: w.id, cur: siteCur(prov) }, "cur", [["USD", "$"], ["CNY", "CN¥"], ["KRW", "₩"]]).replace(/data-wa="apscur"/g, `data-wa="apscur" data-prov="${esc(prov)}"`)}</div>
            <div class="mlh-rc-sitehead">${chips("가격표", "appre", { id: w.id, pre: sitePre(prov) }, "pre", [["", "공식"], ["linkapi", "LinkAPI"]]).replace(/data-wa="appre"/g, `data-wa="appre" data-prov="${esc(prov)}"`)}
              <label class="mlh-rc-mul">× <input class="mlh-input" type="number" min="0" step="any" data-apmul="${esc(prov)}" value="${esc(apw().siteMul?.[prov] ?? "")}" placeholder="${siteMul(prov)}"></label></div>
            ${prov !== "google_vertex" ? `<div class="mlh-rc-sitehead"><button type="button" class="mlh-link" data-wa="apinvx" data-wid="${w.id}" data-prov="${esc(prov)}" aria-pressed="${!!apw().inVx?.[prov]}">${apw().inVx?.[prov] ? "☑" : "☐"} 이것도 Vertex예요 · 구글 집계(✓G)에 이미 포함</button></div>` : ""}
            <div class="mlh-rc-prices">${models.map((m) => priceRow(prov, m)).join("")}</div></div>`).join("") || `<div class="mlh-empty">첫 답장을 받으면 여기에 모델이 나타나요</div>`}
          <div class="mlh-empty">회색 숫자는 기본값이에요: 공식 가격(2026년 10월) 또는 LinkAPI 가격표에 ×배율을 곱한 값 (호출당 과금 모델과 -r로 끝나는 모델은 제외). 직접 적은 숫자는 그대로 써요.</div></div>
        <div class="mlh-empty">구글 클라우드 크레딧이 연결돼 있으면 Vertex는 구글 집계를, 중계 사이트는 크레딧에서 연결을 골라 두면 사이트 자체 사용액을 써요. 나머지는 마리나라의 채팅 답장과 다시 생성 기록으로 계산해요.</div>
        <div class="mlh-pfoot"><button type="button" class="mlh-link" data-wa="del" data-wid="${w.id}">영수증 끄기</button></div>${delTools(w, "영수증을 끌까요?")}</div>` : "";
    const line = (a, b, c = "") => `<div class="mlh-rc-line"><span>${a}</span><i></i><b>${b}</b>${c ? `<em>${c}</em>` : ""}</div>`;
    const tag = { google: " ✓G", site: " ✓site", chat: "" };
    return `<section class="mlh-card mlh-rcptcard">
      <div class="mlh-card-head"><h2 class="mlh-card-title">API 영수증</h2><button type="button" class="mlh-link" data-wa="${ed ? "done" : "edit"}" data-wid="${w.id}">${ed ? "완료" : "편집"}</button></div>
      ${tools}
      <div class="mlh-rc">
        <div class="mlh-rc-head"><b>MARINARA API 영수증</b><em>${y}년 ${mo + 1}월 · 전체 사이트</em></div>
        <div class="mlh-rc-big"><span>오늘</span><b>${A.list.length ? show(A.today) : "—"}</b><em>${A.list.length ? sub(A.today) : "아직 요청이 없어요"}</em></div>
        <div class="mlh-rc-cut"></div>
        ${line("이번 달", A.list.length ? show(A.month) : "—", A.list.length ? sub(A.month) : "")}
        ${A.month && el >= 3 ? line("월말 예상", show(est), sub(est)) : A.month ? line("월말 예상", "—", "3일째부터") : ""}
        ${line("오늘 답장", T.n + "", `${kTok(T.p)}↑ ${kTok(T.o)}↓`)}
        ${A.list.length ? `<div class="mlh-rc-cut"></div><div class="mlh-rc-sub">사이트별 · 이번 달 (오늘)</div><div class="mlh-rc-items">${A.list.map((r) => line((tag[r.src] ? `<u>${tag[r.src].trim()}</u> ` : "") + esc(r.name), show(r.m), show(r.t))).join("")}</div>` : ""}
        ${(() => {
          // 구독은 정액이라 금액 합계에는 안 넣고, 얼마나 썼는지만 따로
          const subs = wid().filter((x) => x.kind === "credit" && x.mode === "nano" && x.last?.sub);
          if (!subs.length) return "";
          const pc = (x) => { if (!x) return null; const lim = Number(x.lim) || (Number(x.used) + Number(x.rem)) || 0, used = Number(x.used) || 0; const p = x.pct != null ? Number(x.pct) * (Number(x.pct) <= 1 ? 100 : 1) : lim ? used / lim * 100 : 0; return { p: Math.round(Math.min(100, p)), used }; };
          return `<div class="mlh-rc-cut"></div><div class="mlh-rc-sub">구독 · 사용량 (정액이라 합계에는 빠져요)</div><div class="mlh-rc-items">${subs.map((x) => { const S = x.last.sub, d = pc(S.d), wk = pc(S.wk), nmx = esc(x.name || "NanoGPT");
            const nu = x.last.nu, share = (win, fromDay) => {
              if (!nu || !win) return "";
              const lim = Number(win.lim) || (Number(win.used) + Number(win.rem)) || 0; if (!lim) return "";
              const by = {};
              for (const [day, D] of Object.entries(nu.days)) { if (day < fromDay) continue; for (const [mdl, r] of Object.entries(D)) if (!(r.c >= 0.0005)) { const v = r.i || (r.i + r.o + r.th); by[mdl] = by[mdl] || { v: 0, n: 0 }; by[mdl].v += v; by[mdl].n += r.n; } }
              return Object.entries(by).filter(([, x]) => x.v > 0 || x.n > 0).sort((a, b) => b[1].v - a[1].v).map(([mdl, x]) => { const p = x.v / lim * 100; return line(`<small>└ ${esc(mdl)}</small>`, x.v ? (p < 0.1 ? "<0.1%" : Math.round(p * 10) / 10 + "%") : "—", x.v ? kTok(x.v) + " 입력" : x.n + "회"); }).join("");
            };
            const wkFrom = S.wk?.reset ? new Date(Number(S.wk.reset) - 7 * 86400000).toISOString().slice(0, 10) : "";
            return (d ? line(nmx + " · 오늘", d.p + "%", kTok(d.used) + " 토큰") + share(S.d, nu?.today || "") : "") + (wk ? line(nmx + " · 이번 주", wk.p + "%", kTok(wk.used) + " 토큰") + share(S.wk, wkFrom) : ""); }).join("")}</div>`;
        })()}
        ${(() => {
          const L = apTodayModels(); if (!L.length) return "";
          const lim = ap.allModels ? L.length : 10, tg = { G: "✓G", site: "✓site", chat: "" };
          return `<div class="mlh-rc-cut"></div><div class="mlh-rc-sub">오늘 · 모든 모델 (${L.length})</div><div class="mlh-rc-items">${L.slice(0, lim).map((x) => line(`${tg[x.src] ? `<u>${tg[x.src]}</u> ` : ""}${esc(x.name)} <small>· ${esc(x.site)}</small>`, x.cost == null ? "?" : show(x.cost), x.n ? x.n + "회" : kTok(x.tok || 0) + " 토큰")).join("")}</div>${L.length > 10 ? `<button type="button" class="mlh-link" data-apall>${ap.allModels ? "접기" : `${L.length}개 모두 보기`}</button>` : ""}`;
        })()}
        ${top.length ? `<div class="mlh-rc-cut"></div><div class="mlh-rc-sub">채팅에서 많이 쓴 모델 · 이번 달</div><div class="mlh-rc-items">${top.map(([m, x]) => line(esc(m), x.priced ? show(x.cost) : "?", `${x.n}회`)).join("")}</div>` : ""}
        ${(() => { const miss = new Set(); for (const [n, x] of Object.entries(M.models)) if (!x.priced) miss.add(n); if (ap.gm?.month) for (const [m, r] of Object.entries(ap.gm.month)) if (r[0] + r[1] > 0 && apCost("google_vertex" + SEP + m, r[0], r[1]) == null) miss.add(m); return miss.size ? `<div class="mlh-rc-note">✎ 단가 없음: ${[...miss].slice(0, 6).map(esc).join(", ")}${miss.size > 6 ? "…" : ""} · 편집에서 적어 주세요</div>` : ""; })()}
        ${ap.err ? `<div class="mlh-empty mlh-perr">${esc(ap.err)}</div>` : ""}${ap.gm?.err ? `<div class="mlh-empty mlh-perr">Google: ${esc(ap.gm.err)}</div>` : ""}
        <div class="mlh-rc-foot"><i class="mlh-barcode"></i><span>${ap.busy ? `읽는 중 ${ap.done}/${ap.todo || "…"}` : `확인 ${esc(scanned)}`}</span><button type="button" class="mlh-wxre" data-apre title="다시 세기" aria-label="다시 세기"${ap.busy ? " disabled" : ""}>↻</button></div>
        <div class="mlh-rc-thx">✦ ✓G = 구글이 센 값 · ✓site = 사이트 자체 합계 ✦</div>
      </div>
    </section>`;
  }

  /* 크레딧 — 종류 3가지
     gc   : 구글 클라우드. 내가 적은 잔액 − 그 뒤로 쓴 금액
            (서비스 계정을 넣으면 구글 모니터링이 센 Vertex 토큰 = 채팅·에이전트·확장·다른 기기 전부, 없으면 마리나라 채팅 기록)
     relay: One API / New API 기반 중계 사이트 — 키로 잔액 + 이번 달 쓴 금액
     nano : 나노지피티 — 충전 잔액(키) + 구독 사용량(마리나라 연결로 읽음, 키 필요 없음) */
  const crScopeOk = (w) => (m) => { const p = apProv(m).toLowerCase(); return (w.scope || "vertex") === "vertex" ? p.includes("vertex") : /google|gemini|vertex/.test(p); };
  const errText = (e) => {
    const m = String(e?.message || e);
    return /timeout|timed out|abort/i.test(m) ? "사이트가 20초 동안 답하지 않았어요"
      : /failed to fetch|load failed|networkerror/i.test(m) ? "사이트가 브라우저에서 조회하는 걸 막았어요 (CORS)"
      : /^40[13]$/.test(m) ? "키가 거절됐어요 (편집에서 확인해 주세요)" : m.slice(0, 160);
  };
  const getJ = (url, opt) => fetch(url, { ...(opt || {}), signal: opt?.signal || AbortSignal.timeout(20000) }).then(async (r) => { if (!r.ok) { let t = ""; try { const j = await r.json(); t = j?.error?.message || j?.error_description || j?.message || ""; } catch {} throw new Error(t ? `${r.status} ${t}` : String(r.status)); } return r.json(); });

  /* 구글 서비스 계정 → 접근 토큰 (모니터링 읽기 전용) */
  const gTok = new Map();
  const b64u = (buf) => { let s = ""; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  async function gToken(sa) {
    const hit = gTok.get(sa.client_email); if (hit && hit.exp > Date.now() + 60000) return hit.tok;
    if (!globalThis.crypto?.subtle) throw new Error("이 페이지가 https/localhost가 아니라서 여기서는 구글에 로그인할 수 없어요. PC에서 한 번 열어 주세요");
    const now = Math.floor(Date.now() / 1000), enc = new TextEncoder();
    const head = b64u(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
    const claim = b64u(enc.encode(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/monitoring.read", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })));
    const der = Uint8Array.from(atob(String(sa.private_key).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(head + "." + claim));
    const j = await getJ("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + head + "." + claim + "." + b64u(sig) });
    gTok.set(sa.client_email, { tok: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 });
    return j.access_token;
  }
  /* 열쇠 파일을 못 만드는 계정용: 구글 로그인(OAuth) 팝업으로 1시간짜리 토큰 받기 */
  const G_SCOPE = "https://www.googleapis.com/auth/monitoring.read";
  const hasG = (w) => !!(w.sa || (w.gcid && w.proj));
  const gProj = (w) => w.sa?.project_id || String(w.proj || "").trim();
  const oKey = (w) => "o:" + String(w.gcid || "").trim();
  const oValid = (w) => { const h = gTok.get(oKey(w)); return !!h && h.exp > Date.now() + 60000; };
  let gisP = null;
  function gisLoad() {
    if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
    if (gisP) return gisP;
    gisP = new Promise((res, rej) => {
      const sc = document.createElement("script"); sc.src = "https://accounts.google.com/gsi/client"; sc.async = true;
      sc.onload = () => res(); sc.onerror = () => { gisP = null; rej(new Error("Couldn't load Google sign-in")); };
      document.head.appendChild(sc); cleanups.push(() => sc.remove());
    });
    return gisP;
  }
  // 반드시 클릭 안에서 바로 불러야 팝업이 안 막힘
  function gSignIn(w) {
    const cid = String(w.gcid || "").trim();
    if (!globalThis.google?.accounts?.oauth2) { w.mon = { ...(w.mon || {}), at: w.at, err: "구글 로그인을 불러오는 중… ↻를 한 번 더 눌러 주세요" }; gisLoad().then(render, (e) => { w.mon.err = errText(e); render(); }); render(); return; }
    const tc = google.accounts.oauth2.initTokenClient({ client_id: cid, scope: G_SCOPE,
      callback: (r) => {
        if (!r?.access_token) { w.mon = { ...(w.mon || {}), at: w.at, err: "구글 로그인이 취소됐어요" }; render(); return; }
        gTok.set(oKey(w), { tok: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 });
        if (w.mon) w.mon.err = ""; crLookup(w);
      },
      error_callback: (e) => { w.mon = { ...(w.mon || {}), at: w.at, err: e?.type === "popup_closed" ? "구글 로그인 창이 닫혔어요" : "구글 로그인: " + (e?.message || e?.type || "실패") }; render(); } });
    tc.requestAccessToken({ prompt: "" });
  }
  async function gAccess(w) {
    if (w.sa) return gToken(w.sa);
    const h = gTok.get(oKey(w)); if (h && h.exp > Date.now() + 60000) return h.tok;
    throw new Error("SIGNIN");
  }
  // [from, to] 동안 Vertex 모델별 입력·출력 토큰 합계 {model: [in, out]}
  async function gTokens(w, fromMs, toMs) {
    const sa = { project_id: gProj(w) };
    const tok = await gAccess(w), sec = Math.max(60, Math.ceil((toMs - fromMs) / 1000));
    const q = new URLSearchParams();
    q.set("filter", 'metric.type="aiplatform.googleapis.com/publisher/online_serving/token_count"');
    q.set("interval.startTime", new Date(toMs - sec * 1000).toISOString()); q.set("interval.endTime", new Date(toMs).toISOString());
    q.set("aggregation.alignmentPeriod", sec + "s"); q.set("aggregation.perSeriesAligner", "ALIGN_SUM"); q.set("aggregation.crossSeriesReducer", "REDUCE_SUM");
    q.append("aggregation.groupByFields", "resource.label.model_user_id"); q.append("aggregation.groupByFields", "metric.label.type");
    const out = {}; let page = "";
    for (let n = 0; n < 10; n++) {
      if (page) q.set("pageToken", page);
      const j = await getJ(`https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(sa.project_id)}/timeSeries?${q}`, { headers: { Authorization: "Bearer " + tok } });
      for (const s of j.timeSeries || []) {
        const m = s.resource?.labels?.model_user_id || "unknown", t = String(s.metric?.labels?.type || "").toLowerCase();
        const v = (s.points || []).reduce((a, p) => a + (Number(p.value?.int64Value ?? p.value?.doubleValue) || 0), 0);
        const r = out[m] || (out[m] = [0, 0]); r[t.startsWith("in") ? 0 : 1] += v;
      }
      page = j.nextPageToken || ""; if (!page) break;
    }
    return out;
  }
  const addTok = (a, b) => { const o = { ...(a || {}) }; for (const [m, r] of Object.entries(b || {})) { const x = (o[m] || [0, 0]).slice(); x[0] += r[0]; x[1] += r[1]; o[m] = x; } return o; };
  // 모니터링 기록은 6주만 남아서, 일주일 넘게 지난 몫은 접어서(base) 보관
  async function gcMonLoad(w) {
    const at = Date.parse(w.at || ""); if (!hasG(w) || !at) return;
    const mon = w.mon && w.mon.at === w.at ? w.mon : (w.mon = { at: w.at, from: at, base: {}, live: {}, upd: 0 });
    const now = Date.now();
    if (now - mon.from > 7 * 86400000) { const cut = now - 86400000; mon.base = addTok(mon.base, await gTokens(w, mon.from, cut)); mon.from = cut; }
    mon.live = await gTokens(w, mon.from, now); mon.upd = now; mon.err = "";
  }
  const monSum = (w) => addTok(w.mon?.base, w.mon?.live);

  // 잔액이 줄어든 만큼 = 쓴 돈 (충전으로 늘면 기준점도 같이 올림) · 통화가 바뀌면 처음부터
  function balTrack(w, last, B, curKey) {
    const now = new Date(), day = ymd(now), ym = day.slice(0, 7);
    let T = w.ntrk; if (!T || T.cur !== curKey) T = w.ntrk = curKey ? { cur: curKey } : {};
    if (T.lastB != null && B > T.lastB + 0.005) { const up = B - T.lastB; if (T.d) T.d.b += up; if (T.m) T.m.b += up; }
    const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime(), had = T.lastB != null;
    if (!T.d || T.d.k !== day) T.d = { k: day, b: had && T.lastAt < t0 ? T.lastB : B, since: had && T.lastAt < t0 ? t0 : Date.now() };
    if (!T.m || T.m.k !== ym) T.m = { k: ym, b: had && T.lastAt < m0 ? T.lastB : B, since: had && T.lastAt < m0 ? m0 : Date.now() };
    T.lastB = B; T.lastAt = Date.now();
    last.today = Math.max(0, T.d.b - B); last.month = Math.max(0, T.m.b - B); last.daySince = T.d.since; last.monthSince = T.m.since;
  }
  // FRAME 추가: 마리나라 서버가 대신 읽은 잔액 (연결 설정에 액세스 토큰·키가 있고 「Prices, plan badges and balances」가 켜져 있을 때)
  // 브라우저는 LinkAPI 같은 사이트에 직접 묻지 못하는 경우가 많다(CORS). 마리나라 서버는 그 제한이 없다.
  async function relayViaMarinara(w, force) {
    const host = hostOf(w.url); if (!host) return null;
    const list = await api("/connection-accounts").catch(() => null);
    if (!Array.isArray(list)) return null;   // 연결 계정 기능이 없는 마리나라
    const acc = list.filter((a) => a && hostOf(a.baseUrl) === host).sort((a, b) => (b.balanceSource ? 2 : 0) + (b.hasManagementToken ? 1 : 0) - (a.balanceSource ? 2 : 0) - (a.hasManagementToken ? 1 : 0))[0];
    if (!acc) return null;
    if (!acc.balanceSource) return { off: "nosrc", name: acc.name };
    const r = await fetch(`/api/connection-accounts/${encodeURIComponent(acc.id)}/balance${force ? "?refresh=true" : ""}`, { credentials: "same-origin", headers: headers(), signal: AbortSignal.timeout(30000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error || "마리나라 서버 " + r.status);
    const b = j?.balance;
    if (!b) return { off: "reads", name: acc.name };
    return { left: b.left, used: b.used, granted: b.granted, unit: String(b.unit || "USD").toUpperCase(), scope: b.scope, notice: j.notice || "", name: acc.name };
  }
  async function crLookup(w, force) {
    if (w.busy) return;
    w.busy = true; render();
    try {
      if (w.mode === "gc") {
        if (!hasG(w)) return;
        try { await gcMonLoad(w); } catch (e) { const m = e?.message === "SIGNIN" ? "" : errText(e); if (w.mon) w.mon.err = m; else w.mon = { at: w.at, err: m }; }
        if (w.mon) w.mon.chk = Date.now();
        return;
      }
      if (w.mode === "ds") {
        const keys = String(w.key || "").split(/[\s,]+/).filter(Boolean);
        if (!keys.length) { w.last = { at: Date.now(), err: "편집에서 DeepSeek 키를 넣어 주세요" }; return; }
        const last = { at: Date.now() };
        try {
          const j = await getJ("https://api.deepseek.com/user/balance", { headers: { Authorization: "Bearer " + keys[0], Accept: "application/json" } });
          const infos = Array.isArray(j?.balance_infos) ? j.balance_infos : [];
          if (!infos.length) throw new Error("예상과 다른 응답");
          const pick = infos.find((x) => x.currency === w.cur && w.curSet) || infos.find((x) => Number(x.total_balance) > 0) || infos[0];
          if (!w.curSet) w.cur = pick.currency === "USD" ? "USD" : "CNY";
          last.c = pick.currency === "USD" ? "USD" : "CNY";
          last.bal = Number(pick.total_balance); last.gr = Number(pick.granted_balance) || 0; last.tp = Number(pick.topped_up_balance) || 0; last.avail = j.is_available !== false;
          if (!(last.bal >= 0)) throw new Error("예상과 다른 응답");
          balTrack(w, last, last.bal, last.c);
        } catch (e) { last.err = "잔액: " + errText(e) + (/fetch|network|failed/i.test(errText(e)) ? " · 브라우저에서 읽는 게 막혔을 수 있어요" : ""); }
        w.last = last; return;
      }
      if (w.mode === "or") {
        const keys = String(w.key || "").split(/[\s,]+/).filter(Boolean).slice(0, 12), mg = String(w.mgmt || "").trim();
        if (!keys.length && !mg) { w.last = { at: Date.now(), err: "편집에서 OpenRouter 키를 넣어 주세요" }; return; }
        const last = { at: Date.now(), keys: 0 };
        let td = 0, mo = 0, used = 0, lim = 0, limRem = 0, limN = 0; const errs = [];
        for (const k of keys) {
          try {
            const j = (await getJ("https://openrouter.ai/api/v1/key", { headers: { Authorization: "Bearer " + k } }))?.data;
            if (!j) throw new Error("예상과 다른 응답");
            td += Number(j.usage_daily) || 0; mo += Number(j.usage_monthly) || 0; used += Number(j.usage) || 0; last.keys++;
            if (j.limit != null && j.limit_remaining != null) { lim += Number(j.limit) || 0; limRem += Number(j.limit_remaining) || 0; limN++; }
          } catch (e) { errs.push("키: " + errText(e)); }
        }
        if (last.keys) { last.today = td; last.month = mo; last.used = used; }
        // 계정 잔액: 관리 키(없으면 첫 키)로 /credits → 안 되면 적어 둔 잔액에서 쓴 만큼 빼기 → 안 되면 키 한도
        const ck = mg ? [mg] : keys.slice(0, 1);
        for (const k of ck) {
          try { const c = (await getJ("https://openrouter.ai/api/v1/credits", { headers: { Authorization: "Bearer " + k } }))?.data; const a = Number(c?.total_credits), b = Number(c?.total_usage); if (a >= 0 && b >= 0) { last.bal = Math.max(0, a - b); last.total = a; last.balSrc = "credits"; if (!last.used) last.used = b; } } catch (e) { last.creditErr = errText(e); }
        }
        if (last.bal == null && w.rbal !== "" && w.rbal != null && last.used != null) {
          if (w.rbase == null) w.rbase = last.used;
          last.bal = Math.max(0, Number(w.rbal) - (last.used - (Number(w.rbase) || 0))); last.total = Number(w.rbal); last.balSrc = "typed";
        }
        if (last.bal == null && limN) { last.bal = limRem; last.total = lim; last.balSrc = "limit"; }
        if (!last.keys && !last.today && errs.length) last.err = errs[0];
        else if (errs.length) last.err = errs.join(" · ");
        w.last = last; return;
      }
      if (w.mode === "nano") {
        const last = { at: Date.now() };
        const nkeys = String(w.key || "").split(/[\s,]+/).filter(Boolean).slice(0, 12);
        // 키별 사용 내역 (날짜·모델별 요청·토큰·금액, UTC 날짜) — 이번 달 1일(UTC)부터
        if (nkeys.length) {
          try {
            const now = new Date(), iso = (d) => d.toISOString().slice(0, 10);
            const mFrom = iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))), wFrom = iso(new Date(Date.now() - 8 * 86400000)), to = iso(now);
            const from = wFrom < mFrom ? wFrom : mFrom;
            const days = {};
            for (const k of nkeys) {
              const j = await getJ(`https://api.nano-gpt.com/api/v1/usage?from=${from}&to=${to}&group_by=day,model`, { headers: { Authorization: "Bearer " + k } })
                .catch(() => getJ(`https://nano-gpt.com/api/v1/usage?from=${from}&to=${to}&group_by=day,model`, { headers: { Authorization: "Bearer " + k } }));
              for (const x of j.byDayModel || []) {
                const D = days[x.date] || (days[x.date] = {}), r = D[x.model] || (D[x.model] = { c: 0, n: 0, i: 0, o: 0, th: 0 });
                r.c += Number(x.netCostUsd ?? x.costUsd) || 0; r.n += Number(x.requests) || 0; r.i += Number(x.inputTokens) || 0; r.o += Number(x.outputTokens) || 0; r.th += Number(x.reasoningTokens) || 0;
              }
            }
            last.nu = { days, today: iso(now), month: mFrom, at: Date.now() };
          } catch (e) { last.errUse = "사용 기록: " + errText(e); }
        }
        if (w.key) {
          try { const j = await getJ("https://nano-gpt.com/api/check-balance", { method: "POST", headers: { "x-api-key": nkeys[0] || String(w.key).trim() } }); last.bal = Number(j.usd_balance); if (!(last.bal >= 0)) throw new Error("예상과 다른 응답"); }
          catch (e) { last.err = "잔액: " + errText(e); }
        }
        // 구독: 골라 둔 연결, 없으면 나노지피티 연결을 차례로 시도
        const cand = w.conn ? [w.conn] : (data.conns || []).filter((c) => /nano/i.test(String(c.provider || ""))).map((c) => c.id);
        if (!cand.length && !w.subOff) last.errSub = "Subscription: no NanoGPT connection found in Marinara";
        if (cand.length) {
          try {
            let u = null, lastE = null;
            for (const id of cand) { try { u = await api(`/connections/${encodeURIComponent(id)}/subscription-usage`); if (u && (u.active != null || u.dailyInputTokens || u.weeklyInputTokens)) { last.subConn = id; break; } u = null; } catch (e) { lastE = e; } }
            if (!u) throw lastE || new Error("no subscription");
            const win = (x, lim) => x ? { used: x.used, rem: x.remaining, pct: x.percentUsed, reset: x.resetAt, lim } : null;
            last.sub = { active: !!u.active, state: u.state || "", d: win(u.dailyInputTokens, u.limits?.dailyInputTokens), wk: win(u.weeklyInputTokens, u.limits?.weeklyInputTokens), end: u.currentPeriodEnd || null };
          } catch (e) { last.errSub = "구독: " + errText(e); }
        }
        if (last.bal >= 0) balTrack(w, last, last.bal);
        if (last.nu) {
          let td = 0, mo = 0; for (const [d, D] of Object.entries(last.nu.days)) for (const r of Object.values(D)) { if (d >= (last.nu.month || "")) mo += r.c; if (d === last.nu.today) td += r.c; }
          last.today = td; last.month = mo; last.fromUsage = true;
        }
        w.last = last; return;
      }
      const base = String(w.url || "").trim().replace(/\/+$/, "").replace(/\/v1$/, ""), key = String(w.key || "").trim();
      const tok = String(w.tok || "").trim(), uid = String(w.uid || "").trim();
      let V = null, vErr = "";
      try { V = base ? await relayViaMarinara(w, force) : null; } catch (e) { vErr = errText(e); }
      const VB = V && !V.off && V.left != null ? V : null;
      const viaLast = (why) => {
        const cur = VB.unit === "CNY" ? "CNY" : "USD";
        if (!w.curSet) w.cur = cur;
        const used = Number(VB.used) || 0, rem = Number(VB.left) || 0;
        return { at: Date.now(), total: rem + used, used, rem, month: null, today: null, acct: true, via: VB.name || "마리나라", scope: VB.scope, notice: VB.notice, statErr: why || "" };
      };
      if (!base || (!key && !tok)) {
        if (VB) { w.last = viaLast(""); return; }
        w.last = { at: Date.now(), err: base && V?.off === "reads" ? "편집에서 액세스 토큰(또는 키)을 넣거나, 마리나라 연결 화면에서 「Prices, plan badges and balances」를 켜 주세요" : "편집에서 사이트 주소와 액세스 토큰(또는 키)을 넣어 주세요" }; return;
      }
      // ① 계정 접근 토큰 (New API: 개인 설정 → 시스템 접근 토큰) — 계정 잔액과 기간별 사용액이 정확
      let acctErr = "";
      if (tok) {
        try {
          let qpu = 500000, mul = 1, cur = "USD";
          try { const st = (await getJ(base + "/api/status"))?.data || {}; qpu = Number(st.quota_per_unit) || qpu;
            const dt = String(st.quota_display_type || "").toUpperCase(); if (dt === "CNY") { cur = "CNY"; mul = Number(st.usd_exchange_rate) || 1; } } catch {}
          const conv = (q) => (Number(q) || 0) / qpu * mul;
          const h = { Authorization: "Bearer " + tok, ...(uid ? { "New-Api-User": uid } : {}) };
          const me = await getJ(base + "/api/user/self", { headers: h });
          if (me && me.success === false) throw new Error((me.message || "거절됨") + (uid ? "" : " · 사용자 ID를 넣어 보세요"));
          const rem = conv(me.data?.quota), used = conv(me.data?.used_quota);
          const now = new Date(), sec = (t) => Math.floor(t / 1000);
          const stat = async (from) => { const j = await getJ(`${base}/api/log/self/stat?type=0&start_timestamp=${sec(from)}&end_timestamp=${sec(Date.now())}`, { headers: h }); if (j && j.success === false) throw new Error(j.message || "거절됨"); return conv(j.data?.quota); };
          let today = null, month = null, statErr = "";
          try { today = await stat(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()); month = await stat(new Date(now.getFullYear(), now.getMonth(), 1).getTime()); } catch (e) { statErr = errText(e); }
          if (!w.curSet) w.cur = cur;
          w.last = { at: Date.now(), total: rem + used, used, rem, month, today, acct: true, statErr };
          return;
        } catch (e) {
          acctErr = "액세스 토큰: " + errText(e);
          if (VB) { w.last = viaLast(errText(e)); return; }   // 잔액은 마리나라가 읽어 준 것으로
          w.last = { at: Date.now(), err: acctErr, vErr, off: V?.off || "" }; if (!key) return;
        }
      }
      // ② API 키로: 키들이 지금까지 쓴 총액을 재서 기록 → 오늘·이번 달 = 지금 − 기준점, 잔액 = 적어 둔 잔액 − 그 뒤로 쓴 만큼
      try {
        const keys = key.split(/[\s,]+/).filter(Boolean).slice(0, 12), end = ymd(new Date(Date.now() + 86400000));
        let U = 0;
        for (const k of keys) {
          const u = await getJ(`${base}/v1/dashboard/billing/usage?start_date=2023-01-01&end_date=${end}`, { headers: { Authorization: "Bearer " + k } });
          const v = Number(u.total_usage) / 100; if (!(v >= 0)) throw new Error("예상과 다른 응답"); U += v;
        }
        const now = new Date(), day = ymd(now), ym = day.slice(0, 7);
        const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
        const T = w.trk && w.trk.keys === keys.join(" ").length + ":" + keys.length ? w.trk : (w.trk = { keys: keys.join(" ").length + ":" + keys.length });
        const had = T.lastU != null;
        if (!T.d || T.d.k !== day) T.d = { k: day, u: had && T.lastAt < t0 ? T.lastU : U, since: had && T.lastAt < t0 ? t0 : Date.now() };
        if (!T.m || T.m.k !== ym) T.m = { k: ym, u: had && T.lastAt < m0 ? T.lastU : U, since: had && T.lastAt < m0 ? m0 : Date.now() };
        T.lastU = U; T.lastAt = Date.now();
        if (w.rbal !== "" && w.rbal != null && w.rbase == null) w.rbase = U;
        const rem = w.rbal !== "" && w.rbal != null ? Math.max(0, Number(w.rbal) - (U - (Number(w.rbase) || 0))) : null;
        let today = Math.max(0, U - T.d.u), month = Math.max(0, U - T.m.u), daySince = T.d.since, monthSince = T.m.since, src = "trk";
        // 키 사용 로그: 요청마다 시각·금액 (최근 1,000건씩) → 이 기기에 쌓아 두고 오늘·이번 달 계산
        let logInfo = "", logN = 0;
        try {
          const qpu = await relayQpu(w, base);
          const store = relayLogStore(w), before = store.rows.length;
          let capped = false, okAny = false, lastErr = "";
          for (const k of keys) {
            let j = null;
            const tries = [...new Set([w.logWay, "hdr", "q", "qs"].filter(Boolean))];
            for (const way of tries) {
              try {
                const url = way === "hdr" ? `${base}/api/log/token` : `${base}/api/log/token?key=${encodeURIComponent(way === "qs" ? k.replace(/^sk-/, "") : k)}`;
                const r = await getJ(url, way === "hdr" ? { headers: { Authorization: "Bearer " + k } } : undefined);
                const rows = Array.isArray(r?.data) ? r.data : Array.isArray(r?.data?.items) ? r.data.items : Array.isArray(r?.data?.logs) ? r.data.logs : null;
                if (!r || r.success === false || !rows) throw new Error(r?.message || "목록 없음");
                j = rows; w.logWay = way; break;
              } catch (e) { lastErr = errText(e); }
            }
            if (!j) continue;
            okAny = true; if (j.length >= 1000) capped = true;
            for (const r of j) {
              const t = (Number(r.created_at) || 0) * 1000; if (!t) continue;
              const id = String(r.id ?? `${r.created_at}:${r.quota}:${r.model_name}:${r.prompt_tokens}`);
              if (store.ids[id]) continue; store.ids[id] = 1;
              store.rows.push([t, (Number(r.quota) || 0) / qpu, String(r.model_name || "")]);
            }
          }
          if (!okAny) throw new Error(lastErr || "기록 없음");
          relayLogSave(w, store);
          const first = store.rows.reduce((a, r) => Math.min(a, r[0]), Infinity);
          let td = 0, mo = 0;
          for (const [t, q] of store.rows) { if (t >= m0) mo += q; if (t >= t0) td += q; }
          // 1,000건 한도에 걸렸고 그보다 앞선 기록이 없으면, 그 앞은 채팅 기록으로 채움(아래 relayPeriods)
          const cover = store.first0 ? Math.min(store.first0, first) : first;
          today = td; month = mo; src = "logs";
          daySince = capped && cover > t0 ? cover : t0; monthSince = capped && cover > m0 ? cover : m0;
          if (!capped && first < Infinity) store.first0 = Math.min(store.first0 || first, m0);
          logN = store.rows.length; logInfo = `✓ 사용 기록 · ${logN.toLocaleString("ko-KR")}건 보관${store.rows.length > before ? ` (+${store.rows.length - before})` : ""}`;
          relayLogSave(w, store);
        } catch (e) { logInfo = "사용 기록: " + errText(e); }
        // 실시간 단가표 (6시간마다)
        if (!w.lp || Date.now() - (w.lp.at || 0) > 6 * 3600000) relayPricing(w, base).catch(() => {});
        w.last = { at: Date.now(), trk: true, src, used: U, today, month, daySince, monthSince, rem: VB ? Number(VB.left) || 0 : rem, total: VB ? null : rem != null ? Number(w.rbal) : null, acctErr, logInfo, via: VB ? VB.name || "마리나라" : "" };
      } catch (e) {
        if (VB) { w.last = viaLast(errText(e)); return; }
        w.last = { at: Date.now(), err: (acctErr ? acctErr + " · " : "") + "키: " + errText(e), vErr, off: V?.off || "" };
      }
    } finally { w.busy = false; savePrefs(); render(); }
  }
  function crAuto() {
    if (wid().some((w) => w.kind === "credit" || w.kind === "rcpt")) fxLoad(false);
    if (wid().some((w) => w.kind === "credit" && w.mode === "gc" && !w.sa && w.gcid)) gisLoad().catch(() => {});
    for (const w of wid()) {
      if (w.kind !== "credit" || w.busy) continue;
      const ready = w.mode === "relay" ? w.url && (w.key || w.tok) : w.mode === "ds" || w.mode === "or" ? w.key || w.mgmt : w.mode === "nano" ? w.key || w.conn || (data.conns || []).some((c) => /nano/i.test(String(c.provider || ""))) : w.at && (w.sa || (hasG(w) && oValid(w)));
      const last = w.mode === "gc" ? w.mon?.chk || 0 : w.last?.at || 0;
      if (ready && Date.now() - last > 30 * 60000) crLookup(w);
    }
  }
  const tm = (t) => new Date(t).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
  function creditHTML(w) {
    w.mode = w.mode || "gc"; w.scope = w.scope || "vertex"; w.cur = w.cur || "USD"; w.gcur = w.gcur || "USD";
    const ed = widEdit === w.id, P = apw(), mode = w.mode;
    // 구글 콘솔이 원화로 보여 주면 원화로: 잔액·총액은 ₩, 사용 금액($ 단가)은 구글 환율로 바꿔서 뺌
    const KRW = mode === "gc" && w.gcur === "KRW";
    const gRate = Number(w.grate) || (KRW && Number(w.tot) > 1000 ? Number(w.tot) / 300 : usdKrw());
    const cur = KRW ? "₩" : (mode === "relay" || mode === "ds") && w.cur === "CNY" ? "CN¥" : "$", rate = KRW ? 0 : cur === "CN¥" ? cnyKrw() : usdKrw();
    const money = KRW ? (v) => "₩" + Math.round(v).toLocaleString("ko-KR") : (v) => cur + (v >= 1000 ? Math.round(v).toLocaleString("en-US") : v.toFixed(2));
    const toG = (usdV) => KRW ? usdV * gRate : usdV;
    let total = 0, rem = null, sub = "", foot = "", warn = "", extra = "", err = "", chk = 0;
    if (mode === "gc") {
      total = Number(w.tot) || (KRW ? 0 : 300);
      if (w.at && Number(w.bal) >= 0 && w.bal !== "" && w.bal != null) {
        const since = new Date(w.at).toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "numeric" });
        if (hasG(w) && w.mon && w.mon.at === w.at && w.mon.upd) {
          const T = monSum(w); let cost = 0, tin = 0, tout = 0; const nop = [];
          for (const [m, r] of Object.entries(T)) { tin += r[0]; tout += r[1]; const c = apCost("google_vertex" + SEP + m, r[0], r[1]); if (c == null) { if (r[0] + r[1] > 0) nop.push(m); } else cost += c; }
          rem = Math.max(0, Number(w.bal) - toG(cost));
          sub = `${since} 이후 사용: ${money(toG(cost))} · ${kTok(tin)} ↑ ${kTok(tout)} ↓`;
          extra = `<div class="mlh-cr-tag">✓ 구글 집계 · 채팅, 에이전트, 확장, 모든 기기 포함</div>`;
          if (nop.length) warn = `✎ 영수증에 단가가 필요해요: ${nop.map(esc).join(", ")}`;
        } else {
          const S = apSum(Date.parse(w.at) || 0, crScopeOk(w));
          rem = Math.max(0, Number(w.bal) - toG(S.cost));
          sub = `${since} 이후 사용: ${money(toG(S.cost))} · ${S.n}건`;
          if (S.unpriced) warn = `✎ 단가 없는 요청 ${S.unpriced}건 · 영수증에서 단가를 적어 주세요`;
          if (hasG(w)) extra = `<div class="mlh-cr-tag">${w.busy ? "구글에 묻는 중…" : !w.sa && !oValid(w) ? "↻를 눌러 구글에 로그인하면 전부 셀 수 있어요 · 지금은 채팅 기록으로 계산 중" : "구글 집계를 아직 못 불러왔어요 · 채팅 기록으로 계산 중"}</div>`;
        }
      }
      if (w.mon?.err) err = "Google: " + w.mon.err;
      chk = w.mon?.upd || 0;
      if (w.exp) { const dl = Math.ceil((new Date(w.exp + "T23:59:59").getTime() - Date.now()) / 86400000); foot = `만료 ${esc(w.exp)} · ${dl >= 0 ? "D-" + dl : "만료됨"}`; }
    } else if (mode === "ds") {
      const L = w.last || {};
      if (L.bal >= 0) { rem = L.bal; total = 0; sub = `지급 ${money(L.gr || 0)} · 충전 ${money(L.tp || 0)}${L.avail === false ? " · ⚠ 잔액이 부족해 호출할 수 없어요" : ""}`; }
      if (L.today != null) {
        extra += `<div class="mlh-rc-line"><span>오늘</span><i></i><b>${money(L.today)}</b><em>${won(L.today, rate)}</em></div><div class="mlh-rc-line"><span>이번 달</span><i></i><b>${money(L.month)}</b><em>${won(L.month, rate)}</em></div>`;
        const mstart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
        extra += `<div class="mlh-cr-tag">잔액이 줄어든 만큼${L.monthSince > mstart + 60000 ? ` · ${esc(new Date(L.monthSince).toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}부터 셈` : ""} · 에이전트와 확장 포함</div>`;
      }
      err = L.err || ""; chk = L.at || 0;
    } else if (mode === "or") {
      const L = w.last || {};
      if (L.bal != null) { rem = L.bal; total = L.total > 0 ? L.total : 0; sub = L.balSrc === "credits" ? `크레딧 ${money(L.total)} · 사용 ${money(L.used || 0)}` : L.balSrc === "typed" ? `직접 적은 잔액에서 키 사용액만큼 줄여 가요` : `키 한도 ${money(L.total)} (계정 잔액은 관리 키가 필요해요)`; }
      if (L.today != null) extra += `<div class="mlh-rc-line"><span>오늘</span><i></i><b>${money(L.today)}</b><em>${won(L.today, rate)}</em></div><div class="mlh-rc-line"><span>이번 달</span><i></i><b>${money(L.month)}</b><em>${won(L.month, rate)}</em></div><div class="mlh-cr-tag">✓ OpenRouter 집계 · 키 ${L.keys}개 · 날짜는 UTC 기준 (하루가 오전 9시에 시작)</div>`;
      if (L.bal == null && L.today != null) warn = "계정 잔액을 보려면 편집에서 관리 키를 넣거나, OpenRouter에 보이는 잔액을 한 번 적어 주세요.";
      err = L.err || ""; chk = L.at || 0;
    } else if (mode === "nano") {
      const L = w.last || {};
      if (L.bal >= 0) { rem = L.bal; total = 0; }
      const S = L.sub, bar = (x, label) => {
        if (!x) return "";
        const lim = Number(x.lim) || (Number(x.used) + Number(x.rem)) || 0, used = Number(x.used) || 0;
        const pct = x.pct != null ? Number(x.pct) * (Number(x.pct) <= 1 ? 100 : 1) : lim ? used / lim * 100 : 0;
        const left = Math.max(0, 100 - pct);
        return `<div class="mlh-cr-subq"><div><span>${label}</span><b>${Math.round(Math.min(100, pct))}% 사용 · ${kTok(Number(x.rem) || Math.max(0, lim - used))} 남음</b><em>${x.reset ? "초기화 " + esc(new Date(Number(x.reset)).toLocaleString("ko-KR", { weekday: "short", hour: "numeric", minute: "2-digit" })) : ""}</em></div><div class="mlh-cr-bar"><i style="width:${left.toFixed(1)}%"></i></div></div>`;
      };
      if (L.today != null) {
        const st = (t) => new Date(t).toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
        extra += `<div class="mlh-rc-line"><span>오늘</span><i></i><b>${money(L.today)}</b><em>${won(L.today, rate)}</em></div><div class="mlh-rc-line"><span>이번 달</span><i></i><b>${money(L.month)}</b><em>${won(L.month, rate)}</em></div>`;
        if (L.fromUsage) extra += `<div class="mlh-cr-tag">✓ NanoGPT 사용 기록 기준 (날짜는 UTC · 「오늘」은 오전 9시에 시작)</div>`;
        else if (L.monthSince > new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime() + 60000) extra += `<div class="mlh-cr-tag">${esc(st(L.monthSince))}부터 셈 · 잔액이 줄어든 만큼</div>`;
      }
      if (S) extra += `<div class="mlh-cr-subs"><div class="mlh-ptl">구독 · ${S.active ? "사용 중" : esc(S.state || "꺼짐")}</div>${bar(S.d, "오늘")}${bar(S.wk, "이번 주")}${S.end ? `<div class="mlh-cr-sub">갱신 ${esc(new Date(S.end).toLocaleDateString("ko-KR", { month: "short", day: "numeric" }))}</div>` : ""}</div>`;
      err = [L.err, L.errSub, L.errUse].filter(Boolean).join(" · ");
      chk = L.at || 0;
    } else if (w.last && w.last.trk) {
      const L = w.last, sinceTxt = (t) => new Date(t).toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      rem = L.rem; total = 0;
      sub = `키 누적 사용 ${money(L.used)}${w.rbal !== "" && w.rbal != null ? ` · 잔액을 적은 뒤 ${money(Math.max(0, L.used - (Number(w.rbase) || 0)))}` : ""}`;
      const PR = relayPeriods(w);
      extra += `<div class="mlh-rc-line"><span>오늘</span><i></i><b>${money(PR.today)}</b><em>${won(PR.today, rate)}</em></div>`;
      extra += `<div class="mlh-rc-line"><span>이번 달</span><i></i><b>${money(PR.month)}</b><em>${won(PR.month, rate)}</em></div>`;
      extra += `<div class="mlh-cr-tag">${L.src === "logs" ? (PR.fm > 0 ? `사이트 사용 기록 기준 · ${esc(sinceTxt(L.monthSince))} 이전은 마리나라 채팅으로 어림` : "✓ 사이트 사용 기록 기준") : PR.fm > 0 || PR.ft > 0 ? `${esc(sinceTxt(L.monthSince))} 이전은 마리나라 채팅으로 어림 · 이후는 사이트 자체 집계` : `${esc(sinceTxt(L.monthSince))}부터 셈 (사이트 자체 집계)`}</div>`;
      extra += `<div class="mlh-cr-tag">${esc(L.logInfo || "")}${w.lp ? ` · ${w.lp.err ? "실시간 단가: " + esc(w.lp.err) : `✓ 실시간 단가 · 모델 ${w.lp.n}개`}` : ""}</div>`;
      if (L.via) extra += `<div class="mlh-cr-tag">✓ 잔액은 마리나라 서버가 「${esc(L.via)}」 연결로 읽었어요</div>`;
      if (rem == null) warn = "사이트에 보이는 잔액을 편집에서 한 번 적어 주세요. 키가 쓴 만큼 알아서 줄어들어요.";
      chk = L.at;
    } else if (w.last && !w.last.err && w.last.total >= 0) {
      total = w.last.total; rem = w.last.rem; sub = w.last.acct ? `누적 사용 ${money(w.last.used)}` : `이 키: 한도 ${money(w.last.total)} 중 ${money(w.last.used)} 사용`;
      if (w.last.today != null) extra += `<div class="mlh-rc-line"><span>오늘</span><i></i><b>${money(w.last.today)}</b><em>${won(w.last.today, rate)}</em></div>`;
      if (w.last.month != null) extra += `<div class="mlh-rc-line"><span>이번 달</span><i></i><b>${money(w.last.month)}</b><em>${won(w.last.month, rate)}</em></div>`;
      if (w.last.acct && w.last.via) extra += `<div class="mlh-cr-tag">✓ 마리나라 서버가 「${esc(w.last.via)}」 연결로 ${w.last.scope === "key" ? "이 키의 한도를" : "계정 잔액을"} 읽었어요${w.last.notice === "linkapi_missing_profile_read" ? " · 연결의 액세스 토큰에 프로필 읽기 권한이 없어 키 기준이에요" : w.last.notice === "linkapi_token_rejected" ? " · 연결의 액세스 토큰이 거절돼 키 기준이에요" : ""}</div><div class="mlh-cr-tag">오늘·이번 달은 브라우저에서 사이트에 직접 못 물어서 채팅 기록으로 어림해요${w.last.statErr ? ` (${esc(w.last.statErr)})` : ""}</div>`;
      else if (w.last.acct) extra += `<div class="mlh-cr-tag">${w.last.statErr ? `오늘·이번 달 사용액을 못 읽었어요 (${esc(w.last.statErr)}) · 토큰에 사용량 읽기 권한이 있는지 확인해 주세요` : "✓ 액세스 토큰으로 사이트 계정 잔액·사용액을 읽었어요"}</div>`;
      chk = w.last.at;
    } else {
      err = w.last?.err || ""; chk = w.last?.at || 0;
      // FRAME 추가: 브라우저가 막혔을 때 마리나라 서버로 읽는 방법 안내
      if (mode === "relay" && w.last && (w.last.off || /CORS|답하지 않았어요/.test(err))) warn = w.last.off === "nosrc" ? "마리나라의 이 사이트 연결은 잔액을 읽을 수 없는 종류예요." : "브라우저는 이 사이트에 직접 묻지 못해요. 마리나라 연결 화면에서 이 사이트 연결에 액세스 토큰(또는 키)을 넣고 「Prices, plan badges and balances」를 켜면 마리나라 서버가 대신 잔액을 읽어 줘요.";
      if (w.last?.vErr) err += (err ? " · " : "") + "마리나라 서버: " + w.last.vErr;
    }
    const pct = rem != null && total > 0 ? Math.max(0, Math.min(100, rem / total * 100)) : 0;
    const title = esc(w.name || (mode === "gc" ? "Google Cloud" : mode === "nano" ? "NanoGPT" : mode === "ds" ? "DeepSeek" : mode === "or" ? "OpenRouter" : "API 크레딧"));
    const tag = mode === "gc" ? `무료 체험 · ${KRW ? (Number(w.tot) ? money(Number(w.tot)) : "₩") : "$" + (Number(w.tot) || 300)}` : mode === "nano" ? "잔액 · 구독" : mode === "ds" ? "잔액 · API.DEEPSEEK.COM" : mode === "or" ? "크레딧 · OPENROUTER.AI" : esc(String(w.url || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "") || "중계 API");
    const fld = (k, label, type, ph, ex = "") => `<label class="mlh-wxset"><span class="mlh-ptl">${label}</span><input class="mlh-input" type="${type}" data-fk="cr-${w.id}-${k}" data-cr="${k}" data-wid="${w.id}" value="${esc(w[k] ?? "")}" placeholder="${ph}" ${ex}></label>`;
    const nanoConns = (data.conns || []).filter((c) => /nano/i.test(String(c.provider || "")));
    const kinds = { gc: () => `${chips("통화", "crgcur", w, "gcur", [["USD", "$"], ["KRW", "₩"]])}
          ${fld("bal", `지금 남은 금액 (${KRW ? "₩" : "$"}) · 클라우드 콘솔의 전체에서 사용액을 뺀 값`, "number", KRW ? "예: 378023" : "예: 287.40", 'min="0" step="any" inputmode="decimal"')}
          ${fld("tot", `전체 크레딧 (${KRW ? "₩" : "$"})`, "number", KRW ? "예: 407626" : "300", 'min="0" step="any"')}
          ${fld("lag", "콘솔 지연 (시간) · 콘솔 잔액은 보통 24시간쯤 늦어요", "number", "24", 'min="0" max="72" step="1"')}
          ${KRW ? fld("grate", `$1당 ₩ · 구글 환율 (비우면 전체 ÷ 300 = ${Math.round(gRate * 100) / 100})`, "number", String(Math.round(gRate * 100) / 100), 'min="0" step="any"') : ""}
          ${fld("exp", "만료일", "date", "", "")}
          <div class="mlh-wxset"><span class="mlh-ptl">Vertex를 구글로 집계 (선택) · 로그인</span></div>
          ${fld("gcid", "OAuth 클라이언트 ID", "text", "1234…apps.googleusercontent.com", 'autocomplete="off" spellcheck="false"')}
          ${fld("proj", "프로젝트 ID", "text", "예: concise-wharf-513208-j1", 'autocomplete="off" spellcheck="false"')}
          <div class="mlh-empty">클라이언트 ID에 허용할 출처: <b>${esc(location.origin)}</b></div>
          <div class="mlh-wxset"><span class="mlh-ptl">…또는 서비스 계정 키 파일</span>
            ${w.sa ? `<div class="mlh-empty">✓ ${esc(w.sa.client_email)} · ${esc(w.sa.project_id)} <button type="button" class="mlh-link" data-wa="crsax" data-wid="${w.id}">지우기</button></div>`
              : `<textarea class="mlh-input" rows="3" data-cr="sa" data-wid="${w.id}" spellcheck="false" placeholder="서비스 계정 키(.json)를 여기에 붙여 넣어 주세요"></textarea>`}
            ${w.saErr ? `<div class="mlh-empty mlh-perr">${esc(w.saErr)}</div>` : ""}
          </div>
          ${hasG(w) ? "" : chips("집계 범위", "crscope", w, "scope", [["vertex", "Vertex만"], ["google", "구글 전체"]])}
          <div class="mlh-empty">잔액을 적을 때마다 그때부터 다시 세요. 금액은 API 영수증의 단가로 계산해요.</div>`,
      relay: () => `${fld("url", "사이트 주소", "url", "https://api.linkapi.ai", 'autocomplete="off"')}
          ${fld("tok", "액세스 토큰 (선택 · 개인 설정 › 액세스 토큰, 프로필·사용량 읽기 권한 필요)", "password", "계정 페이지에 있는 긴 토큰", 'autocomplete="off"')}
          ${fld("uid", "사용자 ID · 같은 페이지에 있어요", "text", "예: 1234", 'autocomplete="off" inputmode="numeric"')}
          ${fld("key", "API 키 · 이 사이트에서 쓰는 키를 모두, 띄어쓰기로 구분", "password", "sk-aaa sk-bbb …", 'autocomplete="off"')}
          ${fld("mul", "어림 계산용 단가 배율 (LinkAPI: 1.6 · 호출당 과금·-r 모델 제외)", "number", /linkapi/i.test(hostOf(w.url)) ? "1.6" : "1", 'min="0" step="any"')}
          ${fld("rbal", "지금 잔액 · 사이트에 보이는 그대로 (이후 알아서 줄어들어요)", "number", "예: 97.62", 'min="0" step="any" inputmode="decimal"')}
          ${chips("통화", "crcur", w, "cur", [["USD", "$"], ["CNY", "CN¥"]])}
          <label class="mlh-wxset"><span class="mlh-ptl">이 사이트를 쓰는 마리나라 연결 (영수증이 이 연결은 사이트 자체 합계를 써요)</span><select class="mlh-input" data-crconn="${w.id}"><option value="">자동 · ${(() => { const n = w.conn ? 0 : relayConns(w).length; return w.conn ? "사이트 주소로 찾기" : n ? `${esc(hostOf(w.url))}를 쓰는 연결 ${n}개` : "아직 이 주소를 쓰는 연결이 없어요"; })()}</option>${(data.conns || []).filter((c) => !/nano|google|anthropic|claude/i.test(String(c.provider || ""))).map((c) => `<option value="${esc(c.id)}"${w.conn === c.id ? " selected" : ""}>${esc(c.name || c.model || c.id)} · ${esc(c.provider)}</option>`).join("")}</select></label>
          <div class="mlh-empty">One API / New API 기반 사이트에서 쓸 수 있어요. 30분마다, 또는 ↻를 누르면 확인해요.</div>`,
      ds: () => `${fld("key", "API 키 · platform.deepseek.com → API keys (잔액은 계정 단위라 하나면 충분해요)", "password", "sk-…", 'autocomplete="off"')}
          ${chips("통화", "crcur", w, "cur", [["CNY", "CN¥"], ["USD", "$"]])}
          <div class="mlh-empty">DeepSeek은 잔액만 알려 줘요. 오늘·이번 달은 잔액이 줄어든 만큼으로 세서, 처음 확인한 때부터 세기 시작해요. 30분마다, 또는 ↻를 누르면 확인해요.</div>`,
      or: () => `${fld("key", "API 키 · 쓰는 OpenRouter 키를 모두, 띄어쓰기로 구분", "password", "sk-or-v1-…", 'autocomplete="off"')}
          ${fld("mgmt", "관리 키 (선택) · 계정 잔액을 볼 때만", "password", "sk-or-v1-… (Settings → Management keys)", 'autocomplete="off"')}
          ${fld("rbal", "…또는 OpenRouter에 보이는 잔액을 한 번 적기 (이후 알아서 줄어들어요)", "number", "예: 12.50", 'min="0" step="any" inputmode="decimal"')}
          <div class="mlh-empty">오늘·이번 달은 키마다의 사용량으로 계산해요 (UTC 날짜). 30분마다, 또는 ↻를 누르면 확인해요.</div>`,
      nano: () => `${fld("key", "API 키 · 쓰는 NanoGPT 키를 모두(에이전트용 포함), 띄어쓰기로 구분. 잔액은 첫 번째 키로 확인해요.", "password", "NanoGPT 키", 'autocomplete="off"')}
          <label class="mlh-wxset"><span class="mlh-ptl">구독 · 이 연결로 읽기</span><select class="mlh-input" data-crconn="${w.id}"><option value="">자동 · ${nanoConns.length ? `NanoGPT 연결 ${nanoConns.length}개` : "NanoGPT 연결 없음"}</option>${nanoConns.map((c) => `<option value="${esc(c.id)}"${w.conn === c.id ? " selected" : ""}>${esc(c.name || c.model || c.id)}</option>`).join("")}</select></label>
          <div class="mlh-empty">구독은 마리나라를 거쳐 읽어서 키가 필요 없어요.</div>` };
    const tools = ed ? `<div class="mlh-ptools">${moveTools(w)}${chips("종류", "crmode", w, "mode", [["gc", "Google Cloud"], ["relay", "중계 API"], ["nano", "NanoGPT"], ["ds", "DeepSeek"], ["or", "OpenRouter"]])}
        ${fld("name", "이름", "text", title, 'maxlength="40"')}
        ${(kinds[mode] || kinds.gc)()}
        <div class="mlh-pfoot"><button type="button" class="mlh-link" data-wa="del" data-wid="${w.id}">삭제</button></div>${delTools(w, "이 크레딧을 지울까요?")}</div>` : "";
    const hint = mode === "gc" ? "편집을 눌러 남은 크레딧을 적어 주세요" : w.busy ? "확인 중…" : (mode === "nano" || mode === "ds" || mode === "or") ? (w.key ? "" : "편집에서 키를 넣으면 잔액이 보여요") : "편집을 눌러 사이트와 키를 넣어 주세요";
    const body = rem == null ? (w.last?.keyOnly ? `<div class="mlh-cr-sub">${sub}</div>` : hint ? `<div class="mlh-empty">${esc(hint)}</div>` : "")
      : `<div class="mlh-cr-big"><b>${money(rem)}</b>${total > 0 ? `<span>/ ${money(total)}</span>` : ""}</div>
        ${rate > 0 ? `<div class="mlh-cr-won">${won(rem, rate)}</div>` : ""}
        ${total > 0 ? `<div class="mlh-cr-bar"><i style="width:${pct.toFixed(1)}%"></i></div>` : ""}
        ${sub ? `<div class="mlh-cr-sub">${sub}</div>` : ""}`;
    const canRe = mode !== "gc" || hasG(w);
    return `<section class="mlh-card mlh-crcard" data-mode="${mode}">
      <div class="mlh-card-head"><h2 class="mlh-card-title">크레딧</h2><button type="button" class="mlh-link" data-wa="${ed ? "done" : "edit"}" data-wid="${w.id}">${ed ? "완료" : "편집"}</button></div>
      ${tools}
      <div class="mlh-cr">
        <div class="mlh-cr-brand"><i class="mlh-cr-ico" aria-hidden="true"></i><span><b>${title}</b><em>${tag}</em></span>${canRe ? `<button type="button" class="mlh-wxre" data-crre="${w.id}" title="지금 확인" aria-label="지금 확인"${w.busy ? " disabled" : ""}>↻</button>` : ""}</div>
        ${body}${extra}
        ${warn ? `<div class="mlh-rc-note">${warn}</div>` : ""}
        ${err ? `<div class="mlh-empty mlh-perr">${esc(err)}</div>` : ""}
        ${foot || chk ? `<div class="mlh-cr-foot">${[foot, chk ? "확인 " + esc(tm(chk)) : ""].filter(Boolean).join(" · ")}</div>` : ""}
      </div>
    </section>`;
  }
  function apClick(t) {
    if (t.closest("[data-apre]")) { apScan(true); return true; }
    if (t.closest("[data-apall]")) { ap.allModels = !ap.allModels; render(); return true; }
    const cr = t.closest("[data-crre]"); if (cr) {
      const w = widById(cr.dataset.crre);
      if (w) { if (w.mon) w.mon.chk = 0; if (w.mode === "gc" && !w.sa && hasG(w) && !oValid(w)) gSignIn(w); else crLookup(w, true); }
      return true;
    }
    const b = t.closest("[data-wa]"); if (!b) return false;
    const a = b.dataset.wa, w = b.dataset.wid ? widById(b.dataset.wid) : null, v = b.dataset.v;
    if (a === "addrcpt") { startOpen = false; if (!wid().some((x) => x.kind === "rcpt")) { const m = { id: newWid(), kind: "rcpt", col: 1, slot: 9 }; wid().push(m); savePrefs(); apScan(true); } render(); return true; }
    if (a === "addcredit") { startOpen = false; if (wid().filter((x) => x.kind === "credit").length < CR_MAX) { const m = { id: newWid(), kind: "credit", col: 1, slot: 9, mode: "gc", tot: 300, scope: "vertex" }; wid().push(m); widEdit = m.id; savePrefs(); } render(); return true; }
    if (!w) return false;
    if (a === "crmode") { if (w.mode !== v) { w.mode = v; w.last = null; w.key = ""; w.mgmt = ""; w.rbal = ""; delete w.rbase; delete w.ntrk; delete w.curSet; w.cur = v === "ds" ? "CNY" : "USD"; } }
    else if (a === "crscope") w.scope = v;
    else if (a === "crcur") { w.cur = v; w.curSet = true; if (w.mode === "ds") { delete w.ntrk; w.last = null; savePrefs(); crLookup(w); } }
    else if (a === "apdisp") apw().disp = v;
    else if (a === "apscur") { const prov = b.dataset.prov; if (prov != null) apw().siteCur[prov] = v; }
    else if (a === "apinvx") { const prov = b.dataset.prov, P = apw(); if (prov != null) P.inVx = { ...(P.inVx || {}), [prov]: !P.inVx?.[prov] }; }
    else if (a === "appre") { const prov = b.dataset.prov, P = apw(); if (prov != null) { P.sitePre = { ...(P.sitePre || {}), [prov]: v }; if (PRESETS[v]) { P.siteCur[prov] = PRESETS[v].cur; } } }
    else if (a === "crgcur") { if (w.gcur !== v) { w.gcur = v; w.bal = ""; w.at = ""; w.tot = v === "KRW" ? "" : 300; delete w.mon; } }
    else if (a === "crsax") { delete w.sa; delete w.mon; w.saErr = ""; }
    else return false;
    savePrefs(); render(); crAuto(); return true;
  }
  function apChange(t) {
    if (t instanceof HTMLSelectElement && t.dataset.crconn) {
      const w = widById(t.dataset.crconn); if (w) { w.conn = t.value; savePrefs(); render(); crLookup(w); } return true;
    }
    if (t instanceof HTMLTextAreaElement && t.dataset.cr === "sa") {
      const w = widById(t.dataset.wid); if (!w) return true;
      try {
        const j = JSON.parse(t.value);
        if (!j.client_email || !j.private_key || !j.project_id) throw new Error("서비스 계정 키 파일이 아닌 것 같아요");
        w.sa = { client_email: j.client_email, private_key: j.private_key, project_id: j.project_id }; w.saErr = ""; delete w.mon;
      } catch (e) { w.saErr = /JSON/.test(String(e)) ? "{ 로 시작하는 .json 파일 내용을 통째로 붙여 넣어 주세요" : String(e.message || e); }
      savePrefs(); render(); if (w.sa) crLookup(w); return true;
    }
    if (!(t instanceof HTMLInputElement)) return false;
    if (t.dataset.apr) {
      const P = apw(), m = t.dataset.apr, i = Number(t.dataset.i), pr = (P.price[m] || ["", "", ""]).slice();
      while (pr.length < 3) pr.push("");
      pr[i] = t.value === "" ? "" : Math.max(0, Number(t.value) || 0);
      if (pr.every((x) => x === "" || x == null)) delete P.price[m]; else P.price[m] = pr;
      savePrefs(); render(); return true;
    }
    if ("apmul" in t.dataset) { const P = apw(); P.siteMul = { ...(P.siteMul || {}), [t.dataset.apmul]: t.value === "" ? "" : Math.max(0, Number(t.value) || 0) }; savePrefs(); render(); return true; }
    if (t.dataset.apfx) { apw()[t.dataset.apfx] = Math.max(0, Number(t.value) || 0); savePrefs(); render(); return true; }
    if (t.dataset.cr) {
      const w = widById(t.dataset.wid); if (!w) return true;
      const k = t.dataset.cr, v = t.value.trim();
      // 콘솔 잔액은 하루쯤 늦게 깎이니, "지금 − 지연 시간" 시점의 잔액으로 보고 그 뒤 쓴 만큼 뺌
      if (k === "rbal") { w.rbal = v === "" ? "" : Math.max(0, Number(v) || 0); w.rbase = w.trk?.lastU ?? null; }
      else if (k === "bal") { const lag = w.lag === "" || w.lag == null ? 24 : Number(w.lag) || 0; w.bal = v === "" ? "" : Math.max(0, Number(v) || 0); w.at = v === "" ? "" : new Date(Date.now() - lag * 3600000).toISOString(); ap.at = 0; delete w.mon; }
      else if (k === "lag") { const old = w.lag === "" || w.lag == null ? 24 : Number(w.lag) || 0; w.lag = v === "" ? "" : Math.max(0, Math.min(72, Number(v) || 0)); const nw = w.lag === "" ? 24 : w.lag; if (w.at) { w.at = new Date(Date.parse(w.at) + (old - nw) * 3600000).toISOString(); delete w.mon; ap.at = 0; } }
      else if (k === "tot") w.tot = Math.max(0, Number(v) || 0) || (w.gcur === "KRW" ? "" : 300);
      else if (k === "grate") w.grate = v === "" ? "" : Math.max(0, Number(v) || 0);
      else w[k] = v.slice(0, k === "key" || k === "tok" ? 400 : 200);
      savePrefs(); render();
      if (k === "bal" || k === "lag") { apScan(true); if (hasG(w)) crLookup(w); }
      if (k === "gcid" || k === "proj") { delete w.mon; if (k === "gcid") gTok.delete(oKey(w)); if (w.gcid) gisLoad().catch(() => {}); }
      if ((w.mode === "relay" && (k === "url" || k === "key" || k === "tok" || k === "uid" || k === "rbal")) || ((w.mode === "nano" || w.mode === "ds") && k === "key") || (w.mode === "or" && (k === "key" || k === "mgmt" || k === "rbal"))) { if (k === "rbal") delete w.rbase; w.last = null; crLookup(w); }
      return true;
    }
    return false;
  }

  /* ── 위젯 이벤트 ── */
  function widClick(t) {
    if (wxClick(t) || apClick(t)) return true;
    const day = t.closest("[data-cday]");
    if (day) { calSel = day.dataset.cday; calView = calSel.slice(0, 7); render(); return true; }
    const nav = t.closest("[data-cnav]");
    if (nav) {
      const [y, m] = (calView || ymd(new Date()).slice(0, 7)).split("-").map(Number);
      const d = new Date(y, m - 1 + Number(nav.dataset.cnav), 1);
      calView = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; render(); return true;
    }
    if (t.closest("[data-evadd]")) { addEv(); return true; }
    const mu = t.closest("[data-mus]");
    if (mu) {
      const w = widById(mu.dataset.wid), d = Number(mu.dataset.mus);
      if (w && d) { w.cur = (w.cur | 0) + d; savePrefs(); } else musPlay = !musPlay;
      render(); return true;
    }
    const ex = t.closest("[data-evdel]");
    if (ex) { prefs.cal = evs().filter((e) => e.id !== ex.dataset.evdel); savePrefs(); render(); return true; }
    const b = t.closest("[data-wa]");
    if (!b) return false;
    const a = b.dataset.wa, w = b.dataset.wid ? widById(b.dataset.wid) : null, v = b.dataset.v;
    if (a === "addphoto" || a === "addcal") startOpen = false;
    if (a === "addphoto") { if (wid().filter((x) => x.kind === "photo").length < WID_MAX_PHOTO) { padd = { target: null, busy: "", err: "", gal: null }; } render(); return true; }
    if (a === "start") { startOpen = !startOpen; render(); return true; }
    if (a === "addweather") { startOpen = false; if (!wid().some((x) => x.kind === "weather")) { const m = { id: newWid(), kind: "weather", col: 1, slot: 0 }; wid().push(m); widEdit = m.id; savePrefs(); } render(); return true; }
    if (a === "addmusic") { startOpen = false; if (!wid().some((x) => x.kind === "music")) { const m = { id: newWid(), kind: "music", col: 1, slot: 2, songs: "말랑 왈츠 - 토끼 오케스트라\n복숭아 우유 - 피치 밴드", cur: 0 }; wid().push(m); widEdit = m.id; savePrefs(); } render(); return true; }
    if (a === "addcal") { if (!wid().some((x) => x.kind === "cal")) { wid().push({ id: newWid(), kind: "cal", col: 0, slot: 1 }); savePrefs(); } render(); return true; }
    if (a === "dev") { pickFile(padd?.target ?? null); return true; }
    if (a === "gal") { if (padd) { padd.cmode = null; padd.cgalAll = null; padd.galMsg = ""; } loadGallery(); return true; }
    if (a === "cgal") { loadChatGallery(padd?.cmode || "all"); return true; }
    if (a === "cgalmore") {
      const box = b.closest(".mlh-pgal"), top = box ? box.scrollTop : 0;
      cgalShow((padd?.cgalN || 0) + CGAL_PAGE); render();
      const nb = root?.querySelector(".mlh-pgal"); if (nb && top) nb.scrollTop = top;
      return true;
    }
    if (a === "paddx") { padd = null; render(); return true; }
    if (a === "galpick") {
      const x = Array.isArray(padd?.gal) ? padd.gal[Number(v)] : null;
      if (x) placePhoto({ gid: x.id, url: x.url, own: false, ar: x.width && x.height ? +(x.width / x.height).toFixed(3) : 0 });
      return true;
    }
    if (!w) return true;
    if (a === "edit") { widEdit = w.id; widDel = null; }
    else if (a === "done") { widEdit = null; widDel = null; if (padd?.target === w.id) padd = null; }
    else if (a === "up" || a === "down") moveWid(w.id, a === "up" ? -1 : 1);
    else if (a === "col") { w.col = w.col ? 0 : 1; prefs.wid = [...wid().filter((x) => x !== w), w]; }
    else if (a === "pw") w.pw = Number(v);
    else if (a === "al" || a === "ph" || a === "tape") w[a] = v;
    else if (a === "tilt") w.tilt = Number(v);
    else if (a === "replace") padd = { target: w.id, busy: "", err: "", gal: null };
    else if (a === "del") widDel = w.id;
    else if (a === "delno") widDel = null;
    else if (a === "delok") {
      if (w.kind === "photo" && w.own && w.gid) apiSend(`/global-gallery/${encodeURIComponent(w.gid)}`, { method: "DELETE" }).catch(() => {});
      prefs.wid = wid().filter((x) => x !== w); widEdit = widDel = null;
    }
    savePrefs(); render();
    return true;
  }
  function widInput(t) {
    if (t instanceof HTMLTextAreaElement && t.dataset.wcap) {
      const w = widById(t.dataset.wcap); if (!w) return true;
      w.cap = t.value.slice(0, 160); fitCap(t); savePrefs(); return true;
    }
    if (t instanceof HTMLTextAreaElement && t.dataset.wsongs) {
      const w = widById(t.dataset.wsongs); if (w) { w.songs = t.value.slice(0, 2000); savePrefs(); } return true;
    }
    if (t instanceof HTMLInputElement && t.dataset.wfy) {
      const w = widById(t.dataset.wfy); if (!w) return true;
      w.fy = Number(t.value);
      const img = t.closest(".mlh-photo")?.querySelector(".mlh-pol-img img"); if (img) img.style.objectPosition = `50% ${w.fy}%`;
      savePrefs(); return true;
    }
    if (t instanceof HTMLInputElement && (t.classList.contains("mlh-evtext") || t.classList.contains("mlh-evtime"))) {
      evDraft = { t: root?.querySelector(".mlh-evtime")?.value || "", x: root?.querySelector(".mlh-evtext")?.value || "" }; return true;
    }
    return false;
  }
  function fitCap(t) { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; }
  /* ── 작업표시줄 + 시작 메뉴 (위젯 추가 · 기본 홈 보기) ── */
  let startOpen = false;
  const tclock = () => new Date().toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
  function widFoot() {
    const nP = wid().filter((x) => x.kind === "photo").length, hasCal = wid().some((x) => x.kind === "cal"), hasMus = wid().some((x) => x.kind === "music");
    const items = [
      nP < WID_MAX_PHOTO ? `<button type="button" data-wa="addphoto"><i data-s="camera"></i>Add Photo</button>` : "",
      hasCal ? "" : `<button type="button" data-wa="addcal"><i data-s="cal"></i>Add Calendar</button>`,
      hasMus ? "" : `<button type="button" data-wa="addmusic"><i data-s="headphones"></i>Add Player</button>`,
      wid().some((x) => x.kind === "weather") ? "" : `<button type="button" data-wa="addweather"><i data-s="wx-sun"></i>Add Weather</button>`,
      wid().some((x) => x.kind === "rcpt") ? "" : `<button type="button" data-wa="addrcpt"><i data-s="clip"></i>Add API Receipt</button>`,
      wid().filter((x) => x.kind === "credit").length >= CR_MAX ? "" : `<button type="button" data-wa="addcredit"><i data-s="star"></i>Add Credit</button>`,
      `<button type="button" data-act="arrange"><i data-s="clip"></i>${arranging ? "Stop arranging" : "Arrange widgets"}</button>`,
      `<button type="button" data-act="phone"><i data-s="crt"></i>Phone view: ${prefs.phone === "mini" ? "Mini PC" : "Stack"}</button>`,
      `<button type="button" data-act="playat"><i data-s="star"></i>Play menu: ${playAt() === "card" ? "Card" : "Top bar"}</button>`,
      `<button type="button" data-act="native"><i data-s="house"></i>Classic Home</button>`,
    ].join("");
    return `${padd && !padd.target ? `<section class="mlh-card mlh-paddcard"><div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="camera">Add Photo</h2></div>${paddHTML()}</section>` : ""}
      <div class="mlh-taskbar">
        <div class="mlh-startwrap">
          <button type="button" class="mlh-start" data-wa="start" aria-expanded="${startOpen}"><i data-s="heart"></i>START</button>
          ${startOpen ? `<div class="mlh-startmenu" role="menu"><div class="mlh-startside">MALLANG</div><div class="mlh-startlist">${items}${playAt() === "start" ? `<div class="mlh-start-play">${playItemsHTML()}</div>` : ""}</div></div>` : ""}
        </div>
        <span class="mlh-task is-on"><i data-s="bunny"></i>Mallang Home</span>
        <span class="mlh-tray"><i class="mlh-hearts"></i><span data-tclock>${esc(tclock())}</span></span>
      </div>`;
  }


  const STICKERS = `<div class="mlh-stk" aria-hidden="true">${[
    [50, 0.35, 4, 14], [1.1, 24, 8, 9], [98.9, 19, 4, 12], [0.9, 47, 4, 8], [99.1, 44, 8, 10], [1.2, 71, 8, 12], [98.8, 68, 4, 9], [1, 93, 4, 10], [99, 92, 8, 9], [33, 99.6, 8, 8], [67, 99.6, 4, 10],
  ].map(([x, y, k, sz], i) => `<i class="mlh-spark" data-k="${k}" style="left:${x}%;top:${y}%;--sz:${sz}px;--d:${(i % 5) * 0.7}s"></i>`).join("")}</div>`;
  const HELLO = () => `<section class="mlh-card mlh-hello"><i class="mlh-postmark" aria-hidden="true"></i>
            <div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="heart">Mallang Homepage</h2></div>
            <div class="mlh-browser">
              <span class="mlh-navbtns"><i class="mlh-nb" data-nb="back"></i><i class="mlh-nb" data-nb="fwd"></i><button type="button" class="mlh-nb" data-nb="home" data-act="refresh" title="Refresh" aria-label="Refresh"></button></span>
              <div class="mlh-search"><input type="search" class="mlh-input mlh-sinput" data-fk="search" placeholder="" aria-label="Search" value="${esc(searchQ)}" autocomplete="off" spellcheck="false"><div class="mlh-sres-wrap">${searchResHTML()}</div></div>
              <i class="mlh-nb" data-nb="star"></i>
            </div>
            <div class="mlh-date" data-clock>${esc(dateLine())}</div>
            <h1 class="mlh-greet">Who shall we <u>talk to</u> today?</h1>
            <div class="mlh-dialog">
              <div class="mlh-dialog-bar"><i class="mlh-hearts"></i><i class="mlh-x"></i></div>
              <div class="mlh-dialog-q">NEW STORY?</div>
              <div class="mlh-new">
                <button type="button" data-new="conversation"><i data-s="chat"></i><span>CHAT</span></button>
                <button type="button" data-new="roleplay"><i data-s="rp"></i><span>RP</span></button>
                <button type="button" data-new="game"><i data-s="game"></i><span>GAME</span></button>
              </div>
            </div>
          </section>`;

  /* ═══ 🏠 진짜 홈페이지 레이아웃 — 머리 배너 · 메뉴 탭 · 3단 · 자유 배치 · 꼬리말 ═══
     prefs.lay = { L:[카드id…], C:[…], R:[…] } — 기본 카드 + 위젯 id. ✥ Arrange에서 끌어 옮기거나 ◀▲▼▶ */
  const BUILTIN = ["profile", "hello", "chats", "acts", "conns", "memo", "shorts"];
  /* 1.19: 마리나라 홈 위쪽 줄(탭·북마크)을 숨기고 말랑 홈 안 메뉴로 — prefs.playAt: nav(기본) | card */
  const playAt = () => (prefs.playAt === "card" ? "card" : "nav");
  let playOpen = false;
  function bookmarks() {
    const hub = document.querySelector('[data-component="HomeBrowserHub"]');
    if (!hub) return [];
    const out = [], seen = new Set();
    for (const el of hub.querySelectorAll('nav:not(#marinara-mobile-bookmarks) :is(a, button)')) {
      if (el.closest(".mlh-root, [data-component='HomeBrowserHub.TabList']")) continue;
      const label = (el.textContent || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
      if (!label || seen.has(label)) continue;
      seen.add(label);
      out.push({ i: out.length, label, icon: el.querySelector("img")?.getAttribute("src") || "", el });
    }
    return out;
  }
  function playItemsHTML() {
    const tabs = browserTabs(), bm = bookmarks();
    const ico = (src) => `<span class="mlh-play-ico">${src ? `<img src="${esc(src)}" alt="">` : '<i class="mlh-pxi"></i>'}</span>`;
    const t = tabs.length ? `<div class="mlh-play-sec"><b>PLAY</b><div class="mlh-play-list">${tabs.map((x) => `<button type="button" class="mlh-play-item" data-btab="${esc(x.id)}">${x.fresh ? '<i class="mlh-dot"></i>' : ""}${ico(x.icon)}<span>${esc(x.label)}</span></button>`).join("")}</div></div>` : "";
    const b = bm.length ? `<div class="mlh-play-sec"><b>BOOKMARKS</b><div class="mlh-play-list">${bm.map((x) => `<button type="button" class="mlh-play-item" data-bmk="${x.i}">${ico(x.icon)}<span>${esc(x.label)}</span></button>`).join("")}</div></div>` : "";
    return t + b || `<div class="mlh-empty">No tabs or bookmarks yet.</div>`;
  }
  function playNavHTML() {
    if (playAt() !== "nav") return "";
    return `<div class="mlh-playwrap"><button type="button" class="mlh-play-btn" data-act="play-toggle" aria-expanded="${playOpen}"><i class="mlh-railico" data-ti="play"></i>Play <em>▾</em></button></div>`;
  }
  function playDropHTML() {
    return playAt() === "nav" && playOpen ? `<div class="mlh-play-anchor mlh-playwrap"><div class="mlh-play-drop" role="menu">${playItemsHTML()}</div></div>` : "";
  }
  function playCardHTML() {
    return `<section class="mlh-card mlh-playcard"><div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="star">Play</h2></div>${playItemsHTML()}</section>`;
  }
  const NAV = [["home", "Home"], ["chats", "Chats"], ["characters", "Characters"], ["personas", "Persona"], ["lorebooks", "Lore"], ["presets", "Presets"], ["connections", "LLMs"], ["settings", "Settings"]];
  let arranging = false, adrag = null;
  function layNorm() {
    const ws = wid(), ids = [...BUILTIN, ...(playAt() === "card" ? ["play"] : []), ...ws.map((w) => w.id)];
    let lay = prefs.lay && typeof prefs.lay === "object" ? prefs.lay : null;
    if (!lay) {
      const k = (kind) => ws.filter((w) => w.kind === kind).map((w) => w.id);
      lay = { L: ["profile", "memo", "shorts"], C: ["hello", ...k("cal"), "chats", "acts"], R: [...k("weather"), "conns", ...k("music"), ...k("photo")] };
    }
    const seen = new Set(), out = { L: [], C: [], R: [] };
    for (const c of ["L", "C", "R"]) for (const id of lay[c] || []) if (ids.includes(id) && !seen.has(id)) { seen.add(id); out[c].push(id); }
    for (const id of ids) if (!seen.has(id)) {
      const w = ws.find((x) => x.id === id);
      const col = !w ? (["profile", "memo", "shorts", "play"].includes(id) ? "L" : ["conns"].includes(id) ? "R" : "C") : w.kind === "cal" ? "C" : "R";
      if (w?.kind === "weather") out[col].unshift(id); else out[col].push(id);
    }
    prefs.lay = out; return out;
  }
  function layMove(id, dir) {
    const lay = layNorm(), cols = ["L", "C", "R"];
    const c = cols.find((k) => lay[k].includes(id)); if (!c) return;
    const i = lay[c].indexOf(id);
    if (dir === "up" && i > 0) [lay[c][i - 1], lay[c][i]] = [lay[c][i], lay[c][i - 1]];
    else if (dir === "down" && i < lay[c].length - 1) [lay[c][i + 1], lay[c][i]] = [lay[c][i], lay[c][i + 1]];
    else if (dir === "left" || dir === "right") {
      const n = cols[cols.indexOf(c) + (dir === "left" ? -1 : 1)]; if (!n) return;
      lay[c].splice(i, 1); lay[n].splice(Math.min(i, lay[n].length), 0, id);
    }
    savePrefs();
  }
  const GAPSTK = [["bow", "heart_s"], ["clip"], ["sparkle", "cherry"], ["pencil2"], ["heart_s", "sparkle"], ["flower"], ["bow"], ["cherry", "sparkle"]];
  /* 여백 스티커: 줄마다 남는 빈칸 크기를 재서 그만큼만 흩뿌림 (위젯 추가/삭제·접기 때마다 다시) */
  const FILLSTK = ["crt", "floppy", "cupcake", "bear", "sparkle", "heart_s", "flower", "strawberry", "cherry", "bow", "sparkle", "heart_s"];
  const hash = (n) => { n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d); n = Math.imul(n ^ (n >>> 12), 0x297a2d39); return ((n ^ (n >>> 15)) >>> 0) / 4294967296; };
  let fillRO = null;
  function fillOne(el) {
    const w = el.clientWidth, h = el.clientHeight, key = `${w}x${Math.round(h / 24)}`;
    if (el.dataset.k === key) return; el.dataset.k = key;
    const ci = "LCR".indexOf(el.parentElement?.dataset.col || "L"), out = [];
    const rows = Math.floor((h - 30) / 92), per = Math.max(1, Math.min(3, Math.floor(w / 105)));
    for (let r = 0; r < rows; r++) for (let c = 0; c < per; c++) {
      const sd = ci * 997 + r * 31 + c * 7 + 1;
      if (hash(sd) < 0.3) continue;
      const x = ((c + 0.2 + hash(sd + 3) * 0.6) / per) * 100;
      const y = 30 + r * 92 + hash(sd + 5) * 60;
      const k = FILLSTK[Math.floor(hash(sd + 9) * FILLSTK.length)];
      out.push(`<i data-s="${k}" style="left:${x.toFixed(1)}%;top:${Math.round(y)}px;--d:${(hash(sd + 11) * 4).toFixed(1)}s;--sc:${(1.3 + hash(sd + 13) * 0.5).toFixed(2)}"></i>`);
    }
    el.innerHTML = out.join("");
  }
  function fillStk() {
    if (!root) return;
    fillRO?.disconnect();
    const els = [...root.querySelectorAll(".mlh-fill")];
    els.forEach(fillOne);
    if (typeof ResizeObserver === "function") { fillRO = new ResizeObserver((es) => es.forEach((e) => fillOne(e.target))); els.forEach((el) => fillRO.observe(el)); }
  }
  function profileHTML() {
    const days = Math.max(1, Math.floor((Date.now() - (prefs.since || Date.now())) / 86400000) + 1);
    const pad = (n) => String(n).padStart(6, "0");
    return `<section class="mlh-card mlh-profile"><div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="heart">Welcome!</h2></div>
      <div class="mlh-pfbody"><div class="mlh-pftext">hi, friend ♡<br><span>welcome back to your little corner of the internet~</span></div></div>
      <div class="mlh-pfstats"><div><b>hit count</b><span class="mlh-counter">${pad(prefs.hits || 1)}</span></div><div><b>together</b><span class="mlh-counter">D+${days}</span></div></div>
      <button type="button" class="mlh-clap" data-act="clap">♡ clap for my site! <b>${prefs.claps || 0}</b></button></section>`;
  }
  function cardHTML(id) {
    if (id === "profile") return profileHTML();
    if (id === "hello") return HELLO();
    if (id === "chats") return `<section class="mlh-card" data-deco="ribbon"><div class="mlh-card-head"><h2 class="mlh-card-title" data-ico="chat">Messenger</h2><button type="button" class="mlh-link" data-act="refresh">Refresh</button></div>${chatsHTML()}</section>`;
    if (id === "acts") return `<section class="mlh-card" data-deco="star">${actsHTML()}</section>`;
    if (id === "conns") return `<section class="mlh-card" data-deco="heart">${connHTML()}</section>`;
    if (id === "memo") return `<section class="mlh-card mlh-memocard">${memoHTML()}</section>`;
    if (id === "play") return playAt() === "card" ? playCardHTML() : "";
    if (id === "shorts") return `<section class="mlh-card" data-deco="carrot">${shortsHTML()}</section>`;
    const w = widById(id); return w ? widHTML(w) : "";
  }
  const CARD_NAME = { profile: "Welcome", hello: "Homepage", chats: "Messenger", acts: "Recent Activity", conns: "My LLMs", memo: "Memo", shorts: "Shortcuts", play: "Play" };
  function slotHTML(id, col, i, n) {
    const w = widById(id), name = CARD_NAME[id] || ({ photo: "Photo", cal: "Calendar", music: "Player", weather: "Weather", rcpt: "API Receipt", credit: "Credit" })[w?.kind] || "Widget";
    const tools = arranging ? `<div class="mlh-grip" data-grip="${esc(id)}"><span class="mlh-grip-h">⠿ ${esc(name)}</span>
        <button type="button" data-mv="${esc(id)}" data-dir="left" ${col === "L" ? "disabled" : ""} aria-label="왼쪽 줄로">◀</button><button type="button" data-mv="${esc(id)}" data-dir="up" ${i === 0 ? "disabled" : ""} aria-label="위로">▲</button><button type="button" data-mv="${esc(id)}" data-dir="down" ${i === n - 1 ? "disabled" : ""} aria-label="아래로">▼</button><button type="button" data-mv="${esc(id)}" data-dir="right" ${col === "R" ? "disabled" : ""} aria-label="오른쪽 줄로">▶</button></div>` : "";
    return `<div class="mlh-slot" data-card="${esc(id)}">${tools}${cardHTML(id)}</div>`;
  }
  function colsHTML() {
    const lay = layNorm();
    return ["L", "C", "R"].map((c, ci) => `<div class="mlh-col3" data-col="${c}">${lay[c].map((id, i) => {
      const g = i ? `<div class="mlh-gapstk" aria-hidden="true">${(GAPSTK[(i * 3 + ci * 5) % GAPSTK.length]).map((k, j) => `<i data-s="${k}" style="left:${[12, 78, 46][(i + j + ci) % 3]}%;--d:${(i + j) * 0.6}s"></i>`).join("")}</div>` : "";
      return g + slotHTML(id, c, i, lay[c].length);
    }).join("")}<div class="mlh-fill" aria-hidden="true"></div></div>`).join("");
  }
  const ORBIT = `<svg class="mlh-bn-orbit" viewBox="0 0 520 240" preserveAspectRatio="xMaxYMid meet" aria-hidden="true">
      <g fill="none" stroke="currentColor">
        <ellipse cx="300" cy="118" rx="232" ry="58" transform="rotate(-12 300 118)" stroke-width=".8" opacity=".55"/>
        <ellipse cx="300" cy="118" rx="168" ry="40" transform="rotate(-12 300 118)" stroke-width=".6" opacity=".4" stroke-dasharray="2 4"/>
        <ellipse cx="300" cy="118" rx="290" ry="86" transform="rotate(-12 300 118)" stroke-width=".5" opacity=".28"/>
        <path d="M60 196 L520 30" stroke-width=".5" opacity=".22"/>
      </g>
      <g fill="currentColor">
        <circle cx="120" cy="150" r="2.4"/><circle cx="452" cy="64" r="1.8"/><circle cx="214" cy="68" r="1.2" opacity=".7"/>
        <circle cx="160" cy="44" r="1" opacity=".6"/><circle cx="246" cy="196" r="1" opacity=".6"/>
      </g>
      <g stroke="currentColor" stroke-width=".6" opacity=".55" fill="none"><path d="M214 68 L246 40 L292 52 L330 30"/><path d="M120 150 L158 136"/></g>
      <circle class="mlh-bn-planet" cx="158" cy="136" r="9"/>
    </svg>`;
  const SKY = `<svg class="mlh-bn-stars" viewBox="0 0 1000 220" preserveAspectRatio="none" aria-hidden="true"><g fill="currentColor">${
    [[38,30,1.1],[92,170,.8],[150,62,.7],[212,196,1],[268,24,.8],[318,118,.6],[352,184,.9],[402,40,.7],[436,206,.6],[478,96,.5],[540,30,.8],[596,190,.7],[640,70,.6],[690,206,.9],[720,22,.6],[768,150,.7],[812,40,.9],[858,196,.6],[902,112,.8],[948,28,.7],[976,170,.9],[24,108,.6],[180,128,.5],[560,140,.5],[740,96,.5],[880,70,.5]]
      .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join("")}</g></svg>`;
  const SPARK = (x, y, k, sz) => `<i class="mlh-spark" data-k="${k}" style="left:${x}%;top:${y}%;--sz:${sz}px"></i>`;
  function headerHTML() {
    const song = (() => { const m = wid().find((x) => x.kind === "music"); const l = m ? songsOf(m) : []; return l.length ? l[((m.cur | 0) % l.length + l.length) % l.length].split(/\s+-\s+/)[0] : ""; })();
    const est = new Date(prefs.since || Date.now()).getFullYear();
    const no = String(prefs.hits || 1).padStart(4, "0");
    return `<div class="mlh-topline"><span>✦ MALLANG HOME · PERSONAL SPACE / EST. ${est}</span><span class="mlh-tl-c" aria-hidden="true"></span><span class="mlh-tl-r">NO. ${no} &nbsp;✦&nbsp; ${data.feed.length} CHATS${song ? ` &nbsp;♫&nbsp; ${esc(song)}` : ""}</span></div>
      <header class="mlh-banner">
        ${SKY}
        <div class="mlh-bn-moon" aria-hidden="true"></div>
        ${ORBIT}
        <div class="mlh-bn-moon2" aria-hidden="true"></div>
        ${SPARK(9, 74, 4, 16)}${SPARK(49.6, 9, 4, 18)}${SPARK(27, 24, 8, 9)}${SPARK(71, 70, 4, 10)}${SPARK(93, 86, 8, 12)}${SPARK(62, 18, 8, 7)}
        <div class="mlh-bn-side mlh-bn-l"><span>WELCOME ABOARD<br>THE LITTLE UNIVERSE<br>OF OUR OWN</span><em>✦ &nbsp;EST. ${est}</em></div>
        <div class="mlh-bn-title"><h1>말랑 홈</h1><p>작은 이야기들이 머무는 나만의 우주</p><em>MALLANG HOME</em></div>
        <div class="mlh-bn-side mlh-bn-r"><span>SPACE<br>JOURNAL</span><i></i><em>MOON<br>STARS<br>STORIES<br>AND<br>YOU</em></div>
      </header>
      <nav class="mlh-tabs3" aria-label="메뉴">${NAV.map(([k, l]) => `<button type="button" ${k === "home" ? 'class="is-on" data-act="refresh"' : `data-rail="${k}"`}><i class="mlh-railico" data-ri="${k === "chats" ? "characters" : k === "home" ? "settings" : k}" data-ti="${k}"></i>${l}</button>`).join("")}${playNavHTML()}</nav>${playDropHTML()}`;
  }
  function footHTML() {
    return `<footer class="mlh-sitefoot"><div class="mlh-badges"><span class="mlh-badge88">I ♡ RP</span><span class="mlh-badge88">MALANG<br>WEB RING</span><span class="mlh-badge88">BEST VIEW<br>ANY SIZE ♡</span><span class="mlh-badge88">MADE WITH<br>♡ &amp; PIXELS</span></div>
      <div class="mlh-copy">© ${new Date().getFullYear()} MALANG HOME ♡ made with too much love</div></footer>`;
  }
  /* ── 끌어서 옮기기 (✥ Arrange) ── */
  function arrDown(e) {
    const g = e.target instanceof Element ? e.target.closest(".mlh-grip-h") : null;
    if (!g || !arranging || !root?.contains(g)) return;
    const slot = g.closest(".mlh-slot"); if (!slot) return;
    e.preventDefault();
    const r = slot.getBoundingClientRect(), z = parseFloat(root.style.zoom) || 1;
    const wrap = document.createElement("div"); wrap.className = "mlh-root mlh-ghostwrap";
    Object.assign(wrap.style, { position: "fixed", left: "0", top: "0", width: r.width / z + "px", transformOrigin: "0 0", pointerEvents: "none", zIndex: 9999, padding: "0", maxWidth: "none" });
    const ghost = slot.cloneNode(true); ghost.classList.add("mlh-ghost"); wrap.appendChild(ghost); document.body.appendChild(wrap);
    const ph = document.createElement("div"); ph.className = "mlh-ph"; ph.style.height = Math.min(r.height / z, 160) + "px";
    slot.after(ph); slot.style.display = "none";
    adrag = { id: slot.dataset.card, slot, ghost: wrap, ph, dx: e.clientX - r.left, dy: e.clientY - r.top, z };
    const place = (x, y) => { wrap.style.transform = `translate(${x - adrag.dx}px, ${y - adrag.dy}px) scale(${z})`; };
    adrag.place = place; place(e.clientX, e.clientY);
    try { g.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
  }
  function arrMove(e) {
    if (!adrag) return;
    e.preventDefault();
    adrag.place(e.clientX, e.clientY);
    const cols = [...root.querySelectorAll(".mlh-col3")];
    const col = cols.find((c) => { const r = c.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right; })
      || cols.reduce((a, c) => (Math.abs((c.getBoundingClientRect().left + c.getBoundingClientRect().right) / 2 - e.clientX) < Math.abs((a.getBoundingClientRect().left + a.getBoundingClientRect().right) / 2 - e.clientX) ? c : a));
    const slots = [...col.querySelectorAll(":scope > .mlh-slot")].filter((s) => s !== adrag.slot);
    const before = slots.find((s) => { const r = s.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    if (before) { const g = before.previousElementSibling?.classList.contains("mlh-gapstk") ? before.previousElementSibling : before; if (g.previousElementSibling !== adrag.ph) g.before(adrag.ph); }
    else { const cl = col.querySelector(":scope > .mlh-fill"); if (cl) { if (cl.previousElementSibling !== adrag.ph) cl.before(adrag.ph); } else if (col.lastElementChild !== adrag.ph) col.appendChild(adrag.ph); }
    const sc = scrollBox(); if (sc) { if (e.clientY < 60) sc.scrollTop -= 14; else if (e.clientY > innerHeight - 60) sc.scrollTop += 14; }
  }
  function arrUp() {
    if (!adrag) return;
    const { id, ph, ghost } = adrag; adrag = null;
    const col = ph.closest(".mlh-col3")?.dataset.col || "C";
    let idx = 0; for (let el = ph.previousElementSibling; el; el = el.previousElementSibling) if (el.classList.contains("mlh-slot") && el.dataset.card !== id) idx++;
    ghost.remove();
    const lay = layNorm(); for (const c of ["L", "C", "R"]) lay[c] = lay[c].filter((x) => x !== id);
    lay[col].splice(idx, 0, id); savePrefs(); render();
  }
  /* ── 폰: 세로 한 줄 대신 PC 화면을 그대로 줄여서 ── */
  const MINI_W = 860;
  function fitMini() {
    if (!root) return;
    const w = Math.min(root.parentElement?.clientWidth || innerWidth, innerWidth);
    const stack = w < 1080 && prefs.phone !== "mini";   // 1.21: 3단이 찌그러지기 전에 한 줄로(기본), 설정에서 Mini PC 선택 가능
    const mini = w < 1080 && !stack;
    root.classList.toggle("is-mini", mini);
    root.classList.toggle("is-stack", stack);
    root.style.zoom = mini ? String(Math.max(0.3, w / MINI_W)) : "";
  }

  function render() {
    if (!root || drag || adrag) return;   // 끄는 중엔 다시 그리지 않음
    const ae = document.activeElement;
    const fk = root.contains(ae) ? ae?.dataset?.fk : null;
    const sel = fk ? [ae.selectionStart, ae.selectionEnd] : null;
    // 다시 그려도 화면이 맨 위로 튀지 않게: 스크롤 위치와 방금 누른 버튼을 기억해 두었다가 되돌림
    const scr = [];
    for (let el = root.parentElement; el; el = el.parentElement) if (el.scrollTop > 0) scr.push([el, el.scrollTop]);
    const wY = window.scrollY;
    const btnKey = !fk && root.contains(ae) && ae instanceof HTMLElement && ae.matches("button[data-wa],button[data-cday],button[data-cnav],button[data-mus],button[data-wb],button[data-wxa]")
      ? ["wa", "wid", "v", "cday", "cnav", "mus", "wb", "wxa"].filter((k) => ae.dataset[k] != null).map((k) => `[data-${k}="${CSS.escape(ae.dataset[k])}"]`).join("") : "";
    const cards = wid().filter(w => w.kind === "rcpt" || w.kind === "credit");
    root.innerHTML = `<div class="mlh-receipt-heading"><strong>API 영수증 · 크레딧</strong><div>${cards.some(w => w.kind === "rcpt") ? "" : '<button type="button" data-wa="addrcpt">영수증 추가</button>'}${cards.filter(w => w.kind === "credit").length < CR_MAX ? '<button type="button" data-wa="addcredit">+ 크레딧 추가</button>' : ""}</div></div><div class="mlh-receipt-grid">${cards.map(w => `<div class="mlh-slot" data-card="${esc(w.id)}">${widHTML(w)}</div>`).join("")}</div>`;
    fillStk();
    root.querySelectorAll(".mlh-pcap").forEach(fitCap);
    if (fk) {
      const t = root.querySelector(`[data-fk="${fk}"]`);
      if (t) { t.focus({ preventScroll: true }); try { t.setSelectionRange(sel[0], sel[1]); } catch { /* 무시 */ } }
    } else if (btnKey) {
      root.querySelector(btnKey)?.focus({ preventScroll: true });
    }
    const keep = () => {
      for (const [el, top] of scr) if (el.isConnected && Math.abs(el.scrollTop - top) > 2) el.scrollTop = top;
      if (Math.abs(window.scrollY - wY) > 2) window.scrollTo(window.scrollX, wY);
    };
    keep();
    if (scr.length || wY) {   // 폰(특히 iOS)은 한 박자 늦게 튀기도 해서 다음 두 프레임까지 한 번 더
      let n = 0, touched = false;
      const stop = () => { touched = true; };
      window.addEventListener("touchstart", stop, { once: true, passive: true });
      window.addEventListener("wheel", stop, { once: true, passive: true });
      const again = () => { if (!touched) keep(); if (++n < 3) requestAnimationFrame(again); else { window.removeEventListener("touchstart", stop); window.removeEventListener("wheel", stop); } };
      requestAnimationFrame(again);
    }
  }

  /* ── 이벤트 (위임) ── */
  function onClick(e) {
    const t = e.target instanceof Element ? e.target : null;
    if (t && playOpen && !root?.contains(t)) { playOpen = false; render(); }
    if (!t || !root?.contains(t)) return;
    const chat = t.closest(".mlh-chat");
    if (chat) { const i = Number(chat.dataset.i); const item = data.feed[i]; if (item) openChat(item.chat, i); return; }
    const rail = t.closest("[data-rail]");
    if (rail) { openPanel(rail.dataset.rail); return; }
    const sr = t.closest("[data-sr]");
    if (sr) {
      const x = searchResults()[Number(sr.dataset.sr)];
      if (x) { if (x.k === "chat") openChatById(x.id, x.name); else openPanelSearch(x.k, x.name); }
      return;
    }
    if (startOpen && !t.closest(".mlh-startwrap")) { startOpen = false; render(); }
    if (playOpen && !t.closest(".mlh-playwrap")) { playOpen = false; if (!t.closest("[data-act],[data-wa],[data-btab],[data-bmk],[data-rail]")) render(); }
    const bk = t.closest("[data-bmk]");
    if (bk) { const x = bookmarks()[Number(bk.dataset.bmk)]; playOpen = false; startOpen = false; if (x) x.el.click(); return; }
    const lmv = t.closest("[data-mv]");
    if (lmv) { layMove(lmv.dataset.mv, lmv.dataset.dir); render(); return; }
    if (widClick(t)) return;
    const nw = t.closest("[data-new]");
    if (nw) { newChat(nw.dataset.new); return; }
    const tab = t.closest("[data-tab]");
    if (tab) { prefs.actTab = tab.dataset.tab; savePrefs(); render(); return; }
    const mt = t.closest("[data-mtab]");
    if (mt) { memoAct("tab", mt.dataset.mtab); return; }
    const mr = t.closest("[data-mrestore]");
    if (mr) { memoAct("restore", mr.dataset.mrestore); return; }
    const md = t.closest("[data-mdel]");
    if (md) { memoAct("delete", md.dataset.mdel); return; }
    const bt = t.closest("[data-btab]");
    if (bt) { playOpen = false; startOpen = false; openBrowserTab(bt.dataset.btab); return; }
    const ln = t.closest("[data-launch]");
    if (ln) { launch(ln.dataset.launch); return; }
    if (t.closest("a[href]")) return;         // 링크는 그대로 열기
    const mv = t.closest("[data-cmove]");
    if (mv) { moveConn(mv.dataset.cmove, Number(mv.dataset.dir)); savePrefs(); render(); return; }
    const cn = t.closest("[data-conn]");
    if (cn) { openConn = openConn === cn.dataset.conn ? null : cn.dataset.conn; render(); return; }
    const act = t.closest("[data-act]")?.dataset.act;
    if (act === "refresh") loadData(true);
    else if (act === "act-fold" || act === "act-unfold") { prefs.actFold = act === "act-fold"; savePrefs(); render(); }
    else if (act === "shorts-edit") { editingShorts = true; render(); }
    else if (act === "shorts-done") { editingShorts = false; savePrefs(); render(); }
    else if (act === "conns-edit") { editingConns = true; openConn = null; render(); }
    else if (act === "conns-done") { editingConns = false; savePrefs(); render(); loadAsl(false); loadIgx(false); }
    else if (act === "asl-now") { savePrefs(); loadAsl(true); }
    else if (act && act.startsWith("memo-")) memoAct(act);
    else if (act === "clap") { prefs.claps = (prefs.claps || 0) + 1; savePrefs(); const cb = t.closest(".mlh-clap"); const n = cb?.querySelector("b"); if (n) n.textContent = String(prefs.claps); cb?.classList.remove("is-pop"); void cb?.offsetWidth; cb?.classList.add("is-pop"); }
    else if (act === "arrange") { arranging = !arranging; startOpen = false; render(); }
    else if (act === "arrange-done") { arranging = false; savePrefs(); render(); }
    else if (act === "phone") { prefs.phone = prefs.phone === "mini" ? "stack" : "mini"; startOpen = false; savePrefs(); render(); }
    else if (act === "play-toggle") { playOpen = !playOpen; render(); }
    else if (act === "playat") { prefs.playAt = playAt() === "card" ? "nav" : "card"; playOpen = false; startOpen = false; savePrefs(); render(); }
    else if (act === "native") { nativeView = true; startOpen = false; sync(); }
  }
  function onChange(e) {
    const t = e.target;
    if (!(t instanceof Element) || !root?.contains(t)) return;
    if (t instanceof HTMLInputElement && t.dataset.cshow) {
      const id = t.dataset.cshow;
      const h = new Set(prefs.connHidden || []);
      if (t.checked) h.delete(id); else h.add(id);
      prefs.connHidden = [...h];
      const ids = orderedConns().map((c) => c.id);
      prefs.connOrder = [...ids.filter((x) => !h.has(x)), ...ids.filter((x) => h.has(x))];
      savePrefs(); render();
      return;
    }
    if (apChange(t)) return;
    if (t instanceof HTMLSelectElement && "cgalsel" in t.dataset) { loadChatGallery(t.value); return; }
    if (t instanceof HTMLSelectElement && "wxfix" in t.dataset) { wxp().fix = t.value; wx.idx = 0; savePrefs(); render(); return; }
    if (t instanceof HTMLSelectElement && "wxconn" in t.dataset) { wxp().conn = t.value; wx.retryAt = 0; savePrefs(); render(); wxAuto(); return; }
    if (t instanceof HTMLSelectElement && "ssrc" in t.dataset) {
      prefs.scoreSrc = ["igx", "asl", "both"].includes(t.value) ? t.value : "igx";
      savePrefs(); render(); loadIgx(true); loadAsl(false); return;
    }
    if ((t instanceof HTMLSelectElement || t instanceof HTMLInputElement) && t.dataset.cigx) {
      prefs.connIgx = { ...(prefs.connIgx || {}) };
      const v = t.value.trim();
      if (v) prefs.connIgx[t.dataset.cigx] = v; else delete prefs.connIgx[t.dataset.cigx];
      if (prefs.igx) prefs.igx.at = 0;       // 새 짝은 다음 갱신 때 바로 받아 오기
      savePrefs(); return;
    }
    if (t instanceof HTMLSelectElement && t.dataset.casl) {
      prefs.connAsl = { ...(prefs.connAsl || {}) };
      if (t.value) prefs.connAsl[t.dataset.casl] = t.value; else delete prefs.connAsl[t.dataset.casl];
      savePrefs(); return;
    }
    if (t instanceof HTMLSelectElement && "aslhours" in t.dataset) { prefs.aslHours = Number(t.value) || 3; savePrefs(); return; }
    if (!(t instanceof HTMLInputElement) || !t.dataset.pick) return;
    const n = t.dataset.pick;
    prefs.shortcuts = t.checked ? [...new Set([...prefs.shortcuts, n])] : prefs.shortcuts.filter((x) => x !== n);
  }
  function onInput(e) {
    const t = e.target;
    if (t instanceof Element && root?.contains(t) && widInput(t)) return;
    if (t instanceof HTMLInputElement && t.classList.contains("mlh-sinput") && root?.contains(t)) { searchQ = t.value; updateSearch(); return; }
    if (t instanceof HTMLInputElement && "wxq" in t.dataset && root?.contains(t)) { wx.q = t.value; return; }
    if (t instanceof HTMLInputElement && t.dataset.cigx && root?.contains(t)) {
      prefs.connIgx = { ...(prefs.connIgx || {}) };
      const v = t.value.trim();
      if (v) prefs.connIgx[t.dataset.cigx] = v; else delete prefs.connIgx[t.dataset.cigx];
      return;
    }
    if (t instanceof HTMLInputElement && "igxurl" in t.dataset && root?.contains(t)) {
      prefs.igxUrl = t.value.trim(); igx.err = ""; igx.retryAt = 0; if (prefs.igx) prefs.igx.at = 0; savePrefs(); return;
    }
    if (t instanceof HTMLInputElement && "aslkey" in t.dataset && root?.contains(t)) {
      prefs.aslKey = t.value.trim(); asl.err = ""; asl.retryAt = 0; savePrefs(); return;
    }
    if (!(t instanceof HTMLTextAreaElement) || !t.classList.contains("mlh-memo")) return;
    ensureMemos();
    const cur = curMemo();
    cur.text = t.value; cur.at = Date.now();
    const tab = root.querySelector(".mlh-mtab.is-cur"); if (tab) tab.textContent = memoTitle(cur.text);
    const s = root.querySelector(".mlh-saved"); if (s) s.textContent = "saving…";
    savePrefs(true);
  }

  /* ── 끌어서 순서 바꾸기 (마우스·터치 공통, 손잡이 ⠿) ── */
  let drag = null;
  function scrollBox() {
    return root?.closest('[data-component="HomeBrowserHub.Content"]') || document.scrollingElement;
  }
  function onPointerDown(e) {
    const h = e.target instanceof Element ? e.target.closest(".mlh-cedit-handle") : null;
    if (!h || !root?.contains(h) || (e.pointerType === "mouse" && e.button !== 0)) return;
    const row = h.closest(".mlh-cedit-row");
    if (!row) return;
    e.preventDefault();
    drag = { row, list: row.parentElement, pointerId: e.pointerId, y: e.clientY, raf: 0 };
    row.classList.add("is-drag");
    try { h.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
  }
  function placeRow() {
    if (!drag) return;
    const { row, list, y } = drag;
    let before = null;
    for (const r of list.querySelectorAll(".mlh-cedit-row")) {
      if (r === row) continue;
      const b = r.getBoundingClientRect();
      if (y < b.top + b.height / 2) { before = r; break; }
    }
    if (before) { if (row.nextElementSibling !== before) list.insertBefore(row, before); }
    else if (list.lastElementChild !== row) list.appendChild(row);
    // 화면 끝 가까이 가면 자동 스크롤
    const box = scrollBox(), edge = 48;
    const top = box === document.scrollingElement ? 0 : box.getBoundingClientRect().top;
    const bottom = box === document.scrollingElement ? innerHeight : box.getBoundingClientRect().bottom;
    if (y < top + edge) box.scrollTop -= 10; else if (y > bottom - edge) box.scrollTop += 10;
  }
  function onPointerMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    e.preventDefault();
    drag.y = e.clientY;
    if (!drag.raf) drag.raf = requestAnimationFrame(() => { if (drag) { drag.raf = 0; placeRow(); } });
  }
  function onPointerUp(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const ids = Array.from(drag.list.querySelectorAll(".mlh-cedit-row")).map((r) => r.dataset.cid);
    drag.row.classList.remove("is-drag");
    if (drag.raf) cancelAnimationFrame(drag.raf);
    drag = null;
    const hidden = new Set(prefs.connHidden || []);
    prefs.connOrder = [...ids.filter((x) => !hidden.has(x)), ...ids.filter((x) => hidden.has(x))];
    savePrefs(); render();
  }

  /* ── 다운로드한 인터페이스(누들·슬럽 등)가 못 뜰 때 원인 한 줄 진단 ──
   * 모듈을 실행하지 않고 내려받기만 확인하므로 앱 상태를 바꾸지 않는다. */
  const diagnosed = new WeakSet();
  async function diagnose(box) {
    diagnosed.add(box);
    const id = box.getAttribute("data-capability-package-id") || "";
    const line = document.createElement("div");
    line.className = "mlh-diag";
    line.textContent = "🐰 말랑 홈 진단 중…";
    (box.children[1] || box).appendChild(line);
    try {
      const inst = await api("/capability-packages/installed");
      const list = Array.isArray(inst) ? inst : inst?.packages || inst?.data || [];
      const item = list.find((x) => x?.id === id);
      const v = item?.version || "";
      const r = await fetch(`/api/capability-packages/${encodeURIComponent(id)}/client?v=${encodeURIComponent(v)}&mlhdiag=${Date.now()}`, {
        credentials: "same-origin", cache: "no-store", headers: headers(),
      });
      const body = await r.text();
      const reg = !!customElements.get("marinara-capability-" + id);
      line.textContent = `진단 · 설치 ${item ? "v" + v + (item.status ? " (" + item.status + ")" : "") : "목록에 없음"} · 모듈 응답 ${r.status} · ${(r.headers.get("content-type") || "-").split(";")[0]} · ${(body.length / 1024).toFixed(1)}KB · 등록 ${reg ? "됨" : "안 됨"} · 화면 ${location.protocol}`;
    } catch (e) {
      line.textContent = "진단 실패 · " + (e?.message || e);
    }
  }
  function scanFailures() {
    for (const box of document.querySelectorAll('[data-capability-client-state="error"][data-capability-package-id][role="alert"]')) {
      if (!diagnosed.has(box)) diagnose(box);
    }
  }

  /* ── FRAME 추가: 답장마다 영수증 버튼 + 이 대화에 쓴 금액 ──
   * 대화의 메시지를 읽어(다시 생성한 답장 포함) 답장마다 토큰과 금액을 셈한다. 단가·환율·표시 통화는 API 영수증 설정을 그대로 쓴다. */
  const cc = new Map();   // chatId → { at, busy, msgs: Map(메시지 id → { main, tries, sc }), all: [...] }
  const CC_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6M9 12h6"/></svg>';
  const CC_BTN_CLASS = "inline-flex h-[1.7em] w-[1.7em] shrink-0 items-center justify-center rounded-md p-0 text-[0.8125rem] leading-none transition-all active:scale-90 text-foreground/40 hover:bg-foreground/10 hover:text-foreground/70";
  const ccGen = (ex) => { const g = parseX(ex).generationInfo; return g && typeof g === "object" ? g : null; };
  function ccItem(g) {
    if (!g) return null;
    const th = Number(g.tokensReasoning) || 0, gg = /google|gemini|vertex/i.test(String(g.provider || ""));
    const p = Number(g.tokensPrompt) || 0, o = (Number(g.tokensCompletion) || 0) + (gg ? th : 0);
    if (!p && !o) return null;
    return { m: `${g.provider || "?"}${SEP}${g.model || "unknown"}`, model: String(g.model || "unknown"), p, o, th, cache: Number(g.tokensCachedPrompt) || 0, n: Math.max(1, Number(g.requestCount) || 1) };
  }
  function ccSum(list) {
    const t = { cost: 0, unpriced: 0, p: 0, o: 0, n: 0 };
    for (const x of list) { const c = apCost(x.m, x.p, x.o, x.n); t.p += x.p; t.o += x.o; t.n += x.n; if (c == null) t.unpriced += x.n; else t.cost += c; }
    return t;
  }
  const ccKey = (C) => `${C?.at || 0}|${C?.err || ""}|${C?.busy ? 1 : 0}`;
  const ccDisp = () => (apw().disp === "USD" ? "USD" : "KRW");
  const ccShow = (vUSD) => fmtCur(fromUSD(vUSD, ccDisp()), ccDisp());
  const ccSub = (vUSD) => (ccDisp() === "KRW" ? usd(vUSD) : won(vUSD, usdKrw()));
  const ccChatId = (el) => el?.closest?.("[data-chat-id]")?.dataset.chatId || document.querySelector("textarea[data-chat-id]")?.dataset.chatId || "";
  function ccScan(chatId) {
    const C = cc.get(chatId) || { at: 0, busy: null, msgs: new Map(), all: [] };
    cc.set(chatId, C);
    if (C.busy) return C.busy;
    C.busy = (async () => {
      if (!(data.conns || []).length) { try { const conns = await api("/connections"); data.conns = Array.isArray(conns) ? conns : []; } catch { /* 단가는 기본값으로 */ } }
      fxLoad(false);
      const msgs = new Map(), all = [];
      let before = "", pages = 0;
      while (pages++ < 100) {
        const rows = await api(`/chats/${encodeURIComponent(chatId)}/messages?limit=${AP_PAGE}${before ? "&before=" + encodeURIComponent(before) : ""}`);
        if (!Array.isArray(rows) || !rows.length) break;
        for (const msg of rows) {
          if (msg.role === "user") continue;
          const id = String(msg.id), main = ccItem(ccGen(msg.extra)), sc = Number(msg.swipeCount) || 0;
          let tries = main ? [main] : [];
          if (sc > 1) {
            const old = C.msgs.get(id);   // 다시 생성 기록은 개수가 그대로면 지난번 것을 쓴다
            if (old && old.sc === sc && old.tries.length) tries = old.tries;
            else {
              const sw = await api(`/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(msg.id)}/swipes`).catch(() => null);
              if (Array.isArray(sw) && sw.length) tries = sw.map((x) => ccItem(ccGen(x.extra))).filter(Boolean);
            }
          }
          if (main || tries.length) msgs.set(id, { main, tries, sc });
          all.push(...tries);
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (rows.length < AP_PAGE) break;
        const first = rows[0];
        before = `${first.createdAt}|${encodeURIComponent(first.id)}`;
      }
      C.msgs = msgs; C.all = all; C.at = Date.now(); C.err = "";
    })().catch((e) => { C.err = String(e?.message || e); }).finally(() => { C.busy = null; ccPaint(chatId); });
    return C.busy;
  }

  // 대화 화면: 답장 메뉴에 영수증 버튼, 롤플레이 머리띠에 「이 대화」 금액
  let ccCount = "", ccTimer = 0;
  function ccSync() {
    const msgs = document.querySelectorAll('[data-message-role="assistant"][data-message-id]');
    for (const message of msgs) {
      const actions = message.querySelector(".mari-message-actions");
      const sample = actions ? null : [...message.querySelectorAll(".mari-chat-message-action")].find((b) => b.closest("[data-message-id]") === message);
      const row = actions || sample?.parentElement;
      if (!row || row.querySelector(":scope > .mf-rcv-msgbtn")) continue;
      const like = sample || [...row.children].find((el) => el instanceof HTMLButtonElement) || null;
      const b = document.createElement("button");
      b.type = "button";
      b.className = `${like ? like.className.replace(/\bmari-[\w-]*thinking[\w-]*\b/g, "").trim() : CC_BTN_CLASS} mf-rcv-msgbtn`;
      b.title = "이 답장의 API 영수증"; b.setAttribute("aria-label", b.title);
      b.dataset.ccMsg = message.getAttribute("data-message-id") || "";
      b.innerHTML = CC_ICON;
      b.tabIndex = row.getAttribute("aria-hidden") === "true" ? -1 : 0;
      if (actions) actions.insertBefore(b, actions.lastElementChild || null); else row.append(b);
    }
    const head = document.querySelector(".mf-chat-head");
    const chatId = msgs.length ? ccChatId(msgs[0]) : document.querySelector("textarea[data-chat-id]")?.dataset.chatId || "";
    if (head && chatId && !head.querySelector(".mf-rcv-chip")) {
      const chip = document.createElement("button");
      chip.type = "button"; chip.className = "mf-rcv-chip"; chip.dataset.ccChat = "";
      chip.title = "이 대화에 쓴 API 금액"; chip.innerHTML = `${CC_ICON}<span>이 대화</span><b>…</b>`;
      head.append(chip);
    }
    // 답장 수가 바뀌면(새 답장·다시 생성·다른 대화) 조금 기다렸다가 다시 센다
    const key = chatId ? `${chatId}:${msgs.length}:${msgs[msgs.length - 1]?.getAttribute("data-message-id") || ""}` : "";
    if (key && key !== ccCount) {
      ccCount = key; clearTimeout(ccTimer);
      const C = cc.get(chatId);
      ccTimer = setTimeout(() => { if (!C || Date.now() - C.at > 15000) ccScan(chatId); }, C ? 4000 : 600);
    }
    if (chatId) ccPaint(chatId);
  }
  cleanups.push(() => clearTimeout(ccTimer));
  function ccPaint(chatId) {
    const C = cc.get(chatId);
    const chip = document.querySelector(".mf-chat-head .mf-rcv-chip");
    if (chip && ccChatId(chip) === chatId) {
      const b = chip.querySelector("b");
      const txt = !C || (!C.at && C.busy) ? "…" : C.err && !C.at ? "—" : (() => { const t = ccSum(C.all); return t.n ? ccShow(t.cost) + (t.unpriced ? "+" : "") : "—"; })();
      if (b && b.textContent !== txt) b.textContent = txt;
    }
    if (ccPop && ccPop.dataset.chat === chatId && !C?.at && ccPop.dataset.at !== ccKey(C)) ccFill();
    if (!C?.at) return;
    for (const btn of document.querySelectorAll(".mf-rcv-msgbtn")) {
      const x = C.msgs.get(btn.dataset.ccMsg);
      const c = x?.main ? apCost(x.main.m, x.main.p, x.main.o, x.main.n) : null;
      const tip = c != null ? `API 영수증 · ${ccShow(c)}` : "이 답장의 API 영수증";
      if (btn.title !== tip) { btn.title = tip; btn.setAttribute("aria-label", tip); }
    }
    // 쪽지는 새로 센 결과가 나왔을 때만 다시 그린다 (그리면 DOM이 바뀌어 감시자가 또 부르므로)
    if (ccPop && ccPop.dataset.chat === chatId && ccPop.dataset.at !== ccKey(C)) ccFill();
  }

  // 영수증 쪽지 (답장 버튼이나 머리띠 금액을 누르면)
  let ccPop = null, ccAnchor = null;
  function ccClose() { ccPop?.remove(); ccPop = null; ccAnchor = null; }
  cleanups.push(() => { ccClose(); document.querySelectorAll(".mf-rcv-msgbtn, .mf-rcv-chip").forEach((el) => el.remove()); });
  function ccOpen(anchor, chatId, msgId) {
    if (ccPop && ccAnchor === anchor) { ccClose(); return; }
    ccClose();
    ccAnchor = anchor;
    ccPop = document.createElement("div");
    ccPop.className = "mf-ui mf-rcv mf-rcv-pop";
    ccPop.setAttribute("role", "dialog"); ccPop.setAttribute("aria-label", "API 영수증");
    ccPop.dataset.chat = chatId; ccPop.dataset.msg = msgId || "";
    document.body.append(ccPop);
    ccFill();
    const C = cc.get(chatId);
    if (!C || Date.now() - C.at > 15000 || (msgId && !C.msgs.has(msgId))) ccScan(chatId);
  }
  function ccPlace() {
    if (!ccPop || !ccAnchor?.isConnected) return;
    const r = ccAnchor.getBoundingClientRect(), w = ccPop.offsetWidth, hgt = ccPop.offsetHeight;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
    let top = r.bottom + 8;   // 아래에 안 들어가면 위로, 위에도 안 들어가면 화면 안쪽 끝에 붙인다
    if (top + hgt > innerHeight - 8) top = r.top - hgt - 8 >= 8 ? r.top - hgt - 8 : Math.max(8, innerHeight - hgt - 8);
    ccPop.style.left = `${Math.round(left)}px`;
    ccPop.style.top = `${Math.round(top)}px`;
  }
  function ccFill() {
    if (!ccPop) return;
    const chatId = ccPop.dataset.chat, msgId = ccPop.dataset.msg, C = cc.get(chatId);
    const line = (a, b, c = "") => `<div class="mlh-rc-line"><span>${a}</span><i></i><b>${b}</b>${c ? `<em>${c}</em>` : ""}</div>`;
    const money = (v) => (v == null ? "?" : ccShow(v));
    let body = "";
    if (!C?.at) body = `<div class="mlh-empty">${C?.err ? "대화 기록을 읽지 못했어요: " + esc(C.err) : "대화 기록을 읽는 중…"}</div>`;
    else {
      const x = msgId ? C.msgs.get(msgId) : null;
      if (msgId) {
        if (!x?.main) body += `<div class="mlh-empty">${C.busy ? "읽는 중…" : "이 답장에는 토큰 기록이 없어요 (마리나라가 사용량을 받지 못한 답장)"}</div>`;
        else {
          const m = x.main, c = apCost(m.m, m.p, m.o, m.n);
          body += `<div class="mlh-rc-big"><span>이 답장</span><b>${money(c)}</b><em>${c != null ? ccSub(c) : "단가가 없어요"}</em></div>`;
          body += `<div class="mlh-rc-items">${line("모델", esc(m.model))}${line("입력", kTok(m.p) + " 토큰", m.cache ? "캐시 " + kTok(m.cache) : "")}${line("출력", kTok(m.o) + " 토큰", m.th ? "생각 " + kTok(m.th) : "")}${m.n > 1 ? line("요청", m.n + "회") : ""}</div>`;
          if (x.tries.length > 1) { const t = ccSum(x.tries); body += `<div class="mlh-rc-items">${line(`다시 생성 포함 ${x.tries.length}번`, money(t.cost) + (t.unpriced ? "+" : ""))}</div>`; }
        }
        body += `<div class="mlh-rc-cut"></div>`;
      }
      const t = ccSum(C.all), by = {};
      for (const it of C.all) { const k = it.model, c = apCost(it.m, it.p, it.o, it.n); const r = by[k] || (by[k] = { n: 0, cost: 0, priced: true }); r.n += it.n; if (c == null) r.priced = false; else r.cost += c; }
      const top = Object.entries(by).sort((a, b) => b[1].cost - a[1].cost || b[1].n - a[1].n).slice(0, 4);
      body += `<div class="mlh-rc-sub">이 대화 합계</div>`;
      body += `<div class="mlh-rc-items">${line("금액", t.n ? money(t.cost) + (t.unpriced ? "+" : "") : "—", t.n ? ccSub(t.cost) : "")}${line("답장", t.n + "회", "다시 생성 포함")}${line("토큰", `${kTok(t.p)}↑ ${kTok(t.o)}↓`)}</div>`;
      if (top.length > 1) body += `<div class="mlh-rc-items">${top.map(([k, r]) => line(`<small>└</small> ${esc(k)}`, r.priced ? money(r.cost) : "?", r.n + "회")).join("")}</div>`;
      if (t.unpriced) body += `<div class="mlh-rc-note">✎ 단가 없는 답장 ${t.unpriced}개는 빠졌어요 · API 영수증 › 편집에서 적어 주세요</div>`;
    }
    ccPop.dataset.at = ccKey(C);
    ccPop.innerHTML = `<div class="mlh-root"><div class="mf-rcv-pop__head"><b>API 영수증</b><button type="button" class="mlh-wxre" data-cc-x title="닫기" aria-label="닫기">×</button></div>${body}
      <div class="mlh-rc-foot"><span>${C?.busy ? "다시 세는 중…" : C?.at ? "확인 " + esc(tm(C.at)) : ""}</span><button type="button" class="mlh-link" data-cc-all>API 영수증 열기</button></div>
      <div class="mlh-rc-thx">어림값이에요 · 실제 청구액과 다를 수 있어요</div></div>`;
    ccPlace();
  }
  listen(document, "click", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const btn = t.closest(".mf-rcv-msgbtn");
    if (btn) { e.preventDefault(); e.stopPropagation(); ccOpen(btn, ccChatId(btn), btn.dataset.ccMsg); return; }
    const chip = t.closest(".mf-rcv-chip");
    if (chip) { e.preventDefault(); e.stopPropagation(); ccOpen(chip, ccChatId(chip), ""); return; }
    if (!ccPop) return;
    if (t.closest("[data-cc-x]")) { ccClose(); return; }
    if (t.closest("[data-cc-all]")) { ccClose(); document.dispatchEvent(new CustomEvent("mf:open-receipt")); return; }
    if (!ccPop.contains(t)) ccClose();
  }, true);
  listen(document, "keydown", (e) => { if (e.key === "Escape" && ccPop) { e.stopPropagation(); ccClose(); } }, true);
  listen(window, "resize", () => ccPlace());

  /* ── 붙이기 / 떼기 ── */
  function sync() {
    const h = home();
    if (!h) { root?.remove(); root = null; return; }
    if (!root || !root.isConnected || root.parentElement !== h) {
      root?.remove(); root = document.createElement("section");
      root.className = "mlh-root mlh-receipt-only";
      h.appendChild(root); render(); loadData(true);
    }
  }

  listen(document, "click", onClick, true);
  listen(document, "change", onChange, true);
  listen(document, "input", onInput, true);
  listen(document, "pointerdown", onPointerDown, true);
  listen(document, "pointerdown", arrDown, true);
  listen(document, "pointermove", arrMove, { capture: true, passive: false });
  listen(document, "pointerup", arrUp, true);
  listen(document, "pointercancel", arrUp, true);
  listen(document, "pointermove", onPointerMove, { capture: true, passive: false });
  listen(document, "pointerup", onPointerUp, true);
  listen(document, "pointercancel", onPointerUp, true);
  listen(document, "keydown", (e) => {
    const t = e.target;
    if ((e.key === "Enter" || e.key === " ") && t instanceof HTMLElement && t.matches(".mlh-root [data-conn]")) { e.preventDefault(); t.click(); }
    if (e.key === "Enter" && t instanceof HTMLInputElement && t.classList.contains("mlh-sinput")) {
      e.preventDefault(); root?.querySelector(".mlh-sitem")?.click();
    }
    if (e.key === "Enter" && !e.isComposing && t instanceof HTMLInputElement && t.classList.contains("mlh-evtext") && root?.contains(t)) { e.preventDefault(); addEv(); }
    if (e.key === "Enter" && !e.isComposing && t instanceof HTMLInputElement && "wxq" in t.dataset && root?.contains(t)) { e.preventDefault(); wxSearch(); }
    if (e.key === "Escape" && t instanceof HTMLInputElement && t.classList.contains("mlh-sinput")) { searchQ = ""; t.value = ""; updateSearch(); }
  }, true);

  let raf = 0;
  const mo = new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; sync(); ccSync(); }); });
  mo.observe(document.body, { childList: true, subtree: true });
  listen(document, "mf:receipt-view", () => sync());
  cleanups.push(() => mo.disconnect());

  const tick = setInterval(() => {
    const clock = root?.querySelector("[data-clock]");
    if (clock) clock.textContent = dateLine();
    const tc = root?.querySelector("[data-tclock]"); if (tc) tc.textContent = tclock();
    if (root?.isConnected && root.offsetParent && document.visibilityState === "visible") { loadData(false); crAuto(); }
  }, 30000);
  cleanups.push(() => clearInterval(tick));


  loadPrefs().then(() => { for (const x of wid()) delete x.busy; if (!wid().some(w => w.kind === "rcpt")) { wid().push({id: newWid(), kind: "rcpt", col: 1, slot: 9}); savePrefs(); } sync(); });

  if (typeof marinara !== "undefined" && marinara.onCleanup) {
    marinara.onCleanup(() => {
      fillRO?.disconnect();
      if (raf) cancelAnimationFrame(raf);
      for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* 무시 */ } }
      
      root?.remove(); backBtn?.remove();
      root = backBtn = null;
    });
  }
})();
