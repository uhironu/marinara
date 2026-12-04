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
// the four preset sliders (books.js), and status / one-line note (plat.js).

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
          .map((item) => `${item.sourceURL || item.invoker || "?"}${item.sourceFunctionName ? ` ${item.sourceFunctionName}()` : ""} ${Math.round(item.duration)}ms`)
          .slice(0, 5);
        const record = { at: new Date().toLocaleTimeString("ko-KR"), ms: Math.round(entry.duration), layoutMs: Math.round(entry.forcedStyleAndLayoutDuration || 0), scripts };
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
  for (const key of ["mf", "mfScreen", "mfPalette"]) delete root.dataset[key];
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
  { id: "tools", label: "도구", slip: () => ["TOOLS · 도구", [...TOOLS.map(stockItem), "-", { label: "유저 노트", run: () => openNotes() }, { label: "API 가계부", run: () => doc.dispatchEvent(new CustomEvent("mf:open-ledger")) }, { label: "테마 꾸미기", run: () => openThemeSlip(tabButtons.tools) }]] },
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
    { label: "API 가계부", run: () => doc.dispatchEvent(new CustomEvent("mf:open-ledger")) },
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

function mountChatHead() {
  const area = doc.querySelector('[data-component="ChatArea.Roleplay"]');
  const id = readOpenChatId();
  if (!area || !id) {
    chatHead.remove();
    return;
  }
  if (chatHead.parentElement !== area) area.prepend(chatHead);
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

function currentScreen() {
  if (shown(doc.querySelector('[data-component="HomeBrowserHub"]'))) return "home";
  if ([...doc.querySelectorAll('[data-component^="ChatArea"]')].some(shown)) return "chat";
  return "other";
}

function activeTab(screen) {
  const panel = openPanel() ?? lastPanel;
  if (panel && LIBRARY.includes(panel)) return "library";
  if (panel && TOOLS.includes(panel)) return "tools";
  if (panel === "settings") return "settings";
  if (screen === "chat" || (screen === "home" && root.dataset.mfView === "chats")) return "chat";
  if (screen === "home" && ["notes", "connections"].includes(root.dataset.mfView)) return "tools";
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

cleanups.push(
  bodyHub.subscribe(
    (records) => {
      let onlyText = false;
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
async function renderMe() {
  const state = readUI();
  const status = statusOf(state.userStatusManual);
  const activity = state.userActivity ?? "";
  const list = personas.length ? personas : await loadPersonas();
  const lastUsed = recentChats().find((chat) => chat.personaId)?.personaId;
  mePersona = list.find((item) => item.isActive) ?? list.find((item) => item.id === lastUsed) ?? mePersona;
  const name = mePersona?.name || "";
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

// ── Chat settings window: first a grouped list of sections (like a settings
// page), then one section at a time with a way back. Marinara's own sections
// are opened and closed with their own toggles; nothing inside them changes.
// A 유저 노트 page lists the shared notes to switch on for this chat. ──

const CS_GROUPS = [
  ["기본", ["__profile", "chat-name", "connection", "prompt-preset", "prompt", "persona", "characters"]],
  ["세계와 연출", ["lorebooks", "__notes", "author-notes", "notes", "chat-variables", "background", "gallery", "card-theming"]],
  ["기억", ["chat-summary", "automatic-summarization", "memory-recall", "active-context"]],
  ["도우미", ["agents", "agent-activity", "autonomous-messaging", "function-calling", "translation", "impersonate"]],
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
}

function closeCsPage() {
  const win = csWindow();
  if (!win) return;
  for (const section of csSections(win)) if (csOpenState(section)) csToggle(section)?.click();
  setCsPage(win, "");
}

function renderNotesSection() {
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

function enhanceChatSettings() {
  const win = csWindow();
  if (!win) {
    if (cs.win && !cs.win.isConnected) releaseCs();
    else if (cs.win) {
      // Closed: start from the list next time it opens.
      cs.page = "";
      delete cs.win.dataset.mfCsPage;
      cs.win.dataset.mfCsFresh = "";
    }
    return;
  }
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
  csTitle.textContent = chat ? [charLabel(chat), chatName(chat)].filter(Boolean).join(" · ") : "";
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

let csQueued = false;
observe(
  doc.body,
  (records) => {
    if (csQueued) return;
    // 화면 어디서나 style이 바뀌는데(애니메이션·스크롤 위치 등), 채팅 설정창과 상관없는 변화는 건너뛴다.
    // 창이 없을 때는 새로 생기는 경우(childList)만, 있을 때는 창과 열기 버튼 안의 변화만 본다.
    const hasWin = !!cs.win?.isConnected || !!doc.querySelector('[data-window="chat-settings"]');
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (target?.closest(".mf-cs, .mf-home, #mf-root")) continue;
      if (record.type === "attributes") {
        if (!hasWin || !target?.closest('[data-window="chat-settings"], [data-chat-settings-button]')) continue;
      } else if (!hasWin) {
        let appears = false;
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches('[data-window="chat-settings"]') || node.querySelector('[data-window="chat-settings"]'))) appears = true;
        }
        if (!appears) continue;
      }
      csQueued = true;
      marinara.setTimeout(() => {
        csQueued = false;
        enhanceChatSettings();
      }, 120);
      return;
    }
  },
  { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "data-open", "style", "hidden"] },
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
      row("API 가계부", "사용량 · 잔액", () => { closePhonePage(); doc.dispatchEvent(new CustomEvent("mf:open-ledger")); }),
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
    "#root", "#mf-root", ".mf-ui", ".mf-home", "[data-akb]", ".akb-overlay", ".akb-rc-wrap", ".akb-sheet-wrap", ".akb-toast", ".akb-hover", "script", "style", "link", "template",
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
  function ownerExtIdForTokens(tokens) {
    if (!tokens || !tokens.length) return "";
    for (const sheet of document.styleSheets) {
      const m = (sheet.href || "").match(/\/api\/personal-extensions\/([^/]+)\/page-style\.css/);
      if (!m) continue;
      let rules;
      try { rules = sheet.cssRules; } catch { continue; }
      for (const rule of rules) {
        const sel = rule.selectorText || "";
        if (!sel) continue;
        for (const t of tokens) {
          if (sel.includes(t)) return decodeURIComponent(m[1]);
        }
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
      const live = findLiveRuleEl(rule.selector);
      if (proxy.live !== live) markDirty();
      proxy.live = live;
      if (live) proxy.lastLiveEl = live;
      // 소유 확장 파악: 요소가 있으면 요소 기준, 없으면 셀렉터 토큰으로 스타일시트 탐색
      // (스타일시트 훑기는 요소가 바뀌었거나 일정 시간이 지났을 때만)
      const tokens = selectorTokens(rule.selector);
      const now = Date.now();
      let sheetOwner = proxy.sheetOwner || "";
      if (live !== proxy.ownerCheckedEl || now - (proxy.ownerCheckedAt || 0) >= OWNER_MS) {
        sheetOwner = live ? ownerExtIdFor(live) : ownerExtIdForTokens(tokens);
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
        if (alarmPass) setCellAlarm(proxy, alarmCountOf(live));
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
  function scheduleScan(delay) {
    clearTimeout(scanTimer);
    scanTimer = null;
    if (document.hidden && !alwaysScan()) return; // visibilitychange에서 다시 깨운다
    scanDueAt = Date.now() + delay;
    scanTimer = setTimeout(scan, delay);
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
  function scan() {
    const t0 = debugStats ? performance.now() : 0;
    try {
      const now = Date.now();
      lastScanAt = now;
      alarmPass = panelOpen || now - lastAlarmAt >= ALARM_MS;
      if (alarmPass) lastAlarmAt = now;

      ensureAnchors();
      void refreshEnabledExts(false);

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
          if (!isAutoCandidate(el)) { pendingSince.delete(el); continue; }
          const first = pendingSince.get(el);
          if (!first) { pendingSince.set(el, now); markDirty(); continue; } // 후보가 생겼으니 활동 간격 유지
          if (now - first >= PENDING_MS) collectAuto(el);
        }
        for (const el of Array.from(pendingSince.keys())) {
          if (!el.isConnected) pendingSince.delete(el);
        }
      }

      for (const entry of entries.values()) {
        if (entry.el.isConnected) {
          // 소유 확장이 런처를 새로 그렸으면 숨길 대상을 다시 찾아 숨긴다
          if (!entry.hideEl || !entry.hideEl.isConnected) entry.hideEl = hideTargetOf(entry.el);
          setHidden(entry.hideEl, true);
          watchShadow(entry.el);
        }
        if (alarmPass) setCellAlarm(entry, alarmCountOf(entry.el));
      }
      updateBadges();
    } catch (err) {
      console.warn("[확장 서랍] scan error:", err);
    } finally {
      if (scanDirty) { quietScans = 0; scanDelay = SCAN_MS; }
      else if (++quietScans >= QUIET_STEPS) { quietScans = 0; scanDelay = Math.min(SCAN_MAX_MS, scanDelay * 2); }
      scanDirty = false;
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
  function findChatMoreButton() {
    let candidates = [];
    try { candidates = Array.from(document.querySelectorAll('button[aria-haspopup="menu"]')); } catch { return null; }
    for (const btn of candidates) {
      if (isOurs(btn) || btn.offsetParent === null) continue;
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
      const mfTaskbarVisible = !!(mfTaskbar?.isConnected && mfTaskbar.offsetParent !== null);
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
        const mobileDock = !!(mobileChevron?.isConnected && mobileChevron.offsetParent !== null);
        // 상단 바 자체가 숨겨진 경우(모바일 확장의 채팅방 전체화면): 채팅 툴바의 ⋯ 왼쪽에 둔다
        const header = document.querySelector('header[data-component="TopBar"]');
        const topbarVisible = !!header && header.offsetParent !== null;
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

  function positionFab() {
    if (!fab) return;
    const dock = dockSide();
    for (const side of ["left", "right", "top", "bottom"]) {
      fab.classList.toggle("exd-dock-" + side, dock === side);
    }
    const w = fab.offsetWidth || 46;
    const h = fab.offsetHeight || 46;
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
// API 가계부 (MARINARA FRAME 통합 모듈 · AI 응답 하단 영수증)
// ──────────────────────────────────────────────
(() => {
  "use strict";

// API 가계부 — 마리나라에서 쓴 API 비용을 계좌별로 적고 보여 주는 확장
// 답장·에이전트·다른 확장·기억서재가 쓴 토큰을 그때의 단가와 환율로 계산해 기록한다.

const AKB_VERSION = "1.0.0";
let akbDisposed = false;
const akbCleanups = [];
const onCleanup = (fn) => akbCleanups.push(fn);

/* ───────────── 작은 도구 ───────────── */

function h(tag, props, ...children) {
  const [name, ...classes] = tag.split(".");
  const node = document.createElement(name || "div");
  if (classes.length) node.className = classes.join(" ");
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "style" && typeof value === "object") Object.assign(node.style, value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === "html") node.innerHTML = value;
    else if (key === "text") node.textContent = value;
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const SVG = {
  wallet: '<path d="M19 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4m0 4v3a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6"/><path d="M21 12h-4a2 2 0 0 0 0 4h4v-4Z"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6M9 12h6"/>',
  dots: '<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12Z"/>',
  agent: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01"/>',
  art: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  track: '<path d="M4 19V5M4 19h16M8 15l4-4 3 3 5-6"/>',
  memory: '<path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2V5Z"/><path d="M8 7h6"/>',
  ext: '<path d="M9 3h6v4a2 2 0 1 0 4 0h2v6h-2a2 2 0 1 0 0 4h2v4h-6v-2a2 2 0 1 0-4 0v2H3v-6h2a2 2 0 1 0 0-4H3V3h6Z"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
};
function icon(name, size = 18) {
  const span = document.createElement("span");
  span.className = "akb-ic";
  span.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG[name] || ""}</svg>`;
  return span;
}

const pad2 = (n) => String(n).padStart(2, "0");
const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
const monthKey = (t = Date.now()) => dayKey(t).slice(0, 7);
const dayStart = (key) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
};
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const num = (n) => Math.round(Number(n) || 0).toLocaleString("ko-KR");
const won = (n) => `${num(n)}원`;
function usd(n) {
  const v = Number(n) || 0;
  if (v === 0) return "$0";
  if (Math.abs(v) < 0.01) return `$${v.toFixed(4)}`;
  if (Math.abs(v) < 1) return `$${v.toFixed(3)}`;
  return `$${v.toFixed(2)}`;
}
function cny(n) {
  const v = Number(n) || 0;
  if (v === 0) return "¥0";
  const a = Math.abs(v);
  return `${v < 0 ? "−" : ""}¥${a < 0.01 ? a.toFixed(4) : a < 1 ? a.toFixed(3) : a.toFixed(2)}`;
}
function money(amount, currency) {
  if (currency === "USD") return usd(amount);
  if (currency === "CNY") return cny(amount);
  return won(amount);
}
const curSymbol = (currency) => (currency === "USD" ? "$" : currency === "CNY" ? "¥" : "원");
const CURRENCY_CHIPS = [["KRW", "원"], ["USD", "달러"], ["CNY", "위안"]];
// 화면에 크게 보이는 돈은 「표시 통화」(기본 위안)로, 작은 줄에는 다른 쪽(₩)을 보조로 보여 준다.
// 가계부 기록은 원화(krw)로 저장되어 있어서, 보여 줄 때만 지금 환율로 바꾼다.
const showCny = () => (state.cfg?.display || "cny") === "cny";
const disp = (krw) => (showCny() ? cny((Number(krw) || 0) / (Number(state.cfg?.fx?.cny) || 194)) : won(krw));
const dispSub = (krw) => (showCny() ? won(krw) : usd((Number(krw) || 0) / (Number(state.cfg?.fx?.usd) || 1410)));
function timeText(t) {
  const d = new Date(t);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function dateText(t, withWeek = false) {
  const d = new Date(t);
  return `${d.getMonth() + 1}월 ${d.getDate()}일${withWeek ? ` ${WEEK[d.getDay()]}요일` : ""}`;
}
function agoText(t) {
  if (!t) return "확인 전";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}
function hostOf(url) {
  try {
    return new URL(url, location.href).host.toLowerCase();
  } catch {
    return "";
  }
}
// 연결 주소처럼 "https://…"로 시작하는 것만 주소로 본다(빈 주소가 이 페이지 주소로 읽히지 않게).
const absHost = (url) => (/^[a-z][a-z0-9+.-]*:\/\//i.test(String(url || "").trim()) ? hostOf(String(url).trim()) : "");
// 받침에 맞춰 조사를 붙인다(예: 대화 기록이, 캐릭터 카드가)
function josa(word, withFinal, without) {
  const ch = String(word || "").trim().slice(-1);
  const code = ch.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return `${word}${/[0-9]$/.test(ch) ? withFinal : without}`;
  return `${word}${code % 28 ? withFinal : without}`;
}
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const isPhone = () => window.matchMedia("(max-width: 639px)").matches;

function safe(name, fn) {
  return function guarded(...args) {
    try {
      return fn.apply(this, args);
    } catch (error) {
      marinara.log.warn(`[API 가계부] ${name}`, error);
      return undefined;
    }
  };
}

/* ───────────── 계좌 종류와 기본 단가 ───────────── */

// 단가는 100만 토큰당 달러. 기준일을 함께 적어 둔다.
const PRICE_DATE = "2026-12-02";
// 캐시(이미 읽은 부분 할인)를 못 받은 턴을 부르는 말
const MISS_WORD = "캐시 미스";
const TYPES = {
  vertex: {
    label: "버텍스",
    mark: "V",
    color: "#2944a8",
    auto: false,
    hosts: ["aiplatform.googleapis.com"],
    providers: ["google_vertex"],
    prices: () => [
      { id: uid(), label: "카본, 아르곤", match: ["carbon", "argon"], region: "global", in: 4, cache: 0.2, out: 20, cw: 0 },
      { id: uid(), label: "카본, 아르곤", match: ["carbon", "argon"], region: "regional", in: 4.4, cache: 0.22, out: 22, cw: 0 },
      { id: uid(), label: "네온", match: ["neon"], region: "global", in: 3, cache: 0.15, out: 15, cw: 0 },
      { id: uid(), label: "네온", match: ["neon"], region: "regional", in: 3.3, cache: 0.165, out: 16.5, cw: 0 },
    ],
  },
  deepseek: {
    label: "딥시크",
    mark: "D",
    color: "#2e8bc0",
    auto: true,
    hosts: ["api.deepseek.com"],
    providers: ["deepseek"],
    // 피크 시간(UTC 평일 01–04시, 06–10시 = 베이징 9–12시, 14–18시)에는 두 배. 그 밖에는 아래 값.
    // 위안 계정(중국 플랫폼)은 위안 가격표를, 달러 계정(해외 플랫폼)은 달러 가격표를 쓴다. (공식 가격 페이지 기준)
    prices: () => deepseekPrices("CNY"),
  },
  openrouter: {
    label: "오픈라우터",
    mark: "O",
    color: "#7a5cc7",
    auto: true,
    hosts: ["openrouter.ai"],
    providers: ["openrouter"],
    prices: () => [],
  },
  nanogpt: {
    label: "나노GPT",
    mark: "N",
    color: "#d0782f",
    auto: true,
    hosts: ["nano-gpt.com", "api.nano-gpt.com"],
    providers: ["nanogpt"],
    prices: () => [],
  },
  newapi: {
    label: "기타 사이트",
    mark: "+",
    color: "#8a94a3",
    auto: true,
    hosts: [],
    providers: [],
    prices: () => [],
  },
  copilot: {
    label: "깃허브 코파일럿",
    mark: "C",
    color: "#24292f",
    auto: true,
    hosts: [],
    providers: [],
    prices: () => [],
  },
};
function deepseekPrices(unit) {
  const [flash, pro] =
    unit === "CNY"
      ? [{ in: 1, cache: 0.02, out: 4 }, { in: 4.5, cache: 0.15, out: 13.5 }]
      : [{ in: 0.15, cache: 0.003, out: 0.6 }, { in: 0.66, cache: 0.022, out: 1.98 }];
  return [
    { id: uid(), label: "deepseek-flash", match: ["flash", "deepseek-chat"], ...flash, cw: 0, peak: 2 },
    { id: uid(), label: "deepseek-v4-pro", match: ["v4-pro", "pro", "reasoner"], ...pro, cw: 0, peak: 2 },
  ];
}

const TYPE_ORDER = ["vertex", "deepseek", "openrouter", "nanogpt", "copilot", "newapi"];

const KIND = {
  chat: { label: "답장 쓰기", icon: "chat", color: "#2944a8" },
  art: { label: "삽화", icon: "art", color: "#d0782f" },
  agent: { label: "에이전트", icon: "agent", color: "#1f9d74" },
  memory: { label: "기억서재", icon: "memory", color: "#c39a2c" },
  ext: { label: "다른 확장", icon: "ext", color: "#8a94a3" },
  gap: { label: "가계부에 안 잡힌 사용", icon: "dots", color: "#5e6876" },
};

/* ───────────── 저장되는 상태 ───────────── */

// 기록 한 줄: [시각, 계좌, 종류, 모델, 입력(캐시 포함), 캐시읽기, 캐시쓰기, 출력, 생각, 달러, 원, 키, 채팅방, 메시지, 이름, 턴, 기타]
const E = { t: 0, acct: 1, kind: 2, model: 3, inp: 4, cache: 5, cw: 6, out: 7, think: 8, usd: 9, krw: 10, key: 11, chat: 12, msg: 13, label: 14, turn: 15, x: 16 };
const KEEP_DAYS = 62; // 이보다 오래된 기록은 날짜별 합계로 줄인다
const MAX_ENTRIES = 4000;
const MAX_LOG_BYTES = 650000; // 저장소 한도(1MB) 안에 넉넉히

const state = {
  loaded: false,
  cfg: null,
  log: [],
  keys: new Set(),
  days: {}, // 날짜별 합계 { "2026-10-01": { 계좌: [원, 달러, 호출, 아낀원] } }
  fixes: [], // 잔액 수정 [{t, acct, calc, actual}]
  mem: null, // 기억서재 마지막으로 본 합계 { day, calls, input, output }
  chats: {}, // 채팅방 이름 { id: name }
  dirty: new Set(),
};

function defaultCfg() {
  return {
    v: 1,
    setup: false,
    installedAt: Date.now(),
    accounts: [],
    fx: { mode: "auto", usd: 1410, cny: 194, at: 0 },
    display: "cny", // 큰 금액을 보여 줄 통화: "cny"(위안) | "krw"(원)
    budget: { month: 0, day: 0 },
    alertPct: 20,
    alerted: {},
    menubar: true, // 메뉴줄 지갑 아이콘
    foldInput: true,
    rest: null, // 어느 계좌에도 안 맞는 연결이 갈 계좌
  };
}

function newAccount(type) {
  const base = TYPES[type] || TYPES.newapi;
  return {
    id: uid(),
    type,
    name: base.label,
    // 기타 사이트(LinkAPI 등 선불 충전 사이트)는 키에 한도가 없어 잔액을 못 읽으니 「직접 적기」가 기본이다.
    mode: base.auto && type !== "newapi" ? "auto" : "manual",
    currency: type === "vertex" ? "KRW" : type === "newapi" || type === "deepseek" ? "CNY" : "USD",
    priceUnit: type === "deepseek" ? "CNY" : undefined, // 단가표 숫자의 통화 (딥시크: 위안 | 달러)
    key: "",
    baseUrl: type === "newapi" ? "" : "",
    region: "global",
    start: 0,
    expiry: "",
    anchor: null, // { amount, at } 직접 적은 잔액
    auto: null, // { balance, currency, at, error }
    prices: base.prices(),
    copilot: type === "copilot" ? { user: "", allowance: 300 } : undefined,
    created: Date.now(),
  };
}

const acctById = (id) => state.cfg?.accounts.find((a) => a.id === id) || null;

async function loadState() {
  let raw = {};
  try {
    raw = (await marinara.storage.get()) || {};
  } catch (error) {
    marinara.log.warn("[API 가계부] 저장소를 못 읽었어요", error);
  }
  state.cfg = Object.assign(defaultCfg(), raw.cfg || {});
  state.cfg.fx = Object.assign(defaultCfg().fx, state.cfg.fx || {});
  state.cfg.budget = Object.assign(defaultCfg().budget, state.cfg.budget || {});
  state.log = Array.isArray(raw.log) ? raw.log.filter(Array.isArray) : [];
  state.keys = new Set(state.log.map((e) => e[E.key]));
  state.days = raw.days && typeof raw.days === "object" ? raw.days : {};
  state.fixes = Array.isArray(raw.fixes) ? raw.fixes : [];
  state.mem = raw.mem || null;
  state.chats = raw.chats && typeof raw.chats === "object" ? raw.chats : {};
  state.loaded = true;
}

let saveTimer = 0;
let saving = false;
let logRev = 0; // 가계부 기록이 바뀔 때마다 올라가는 번호(영수증 버튼 색인을 새로 만들 때 쓴다)
function markDirty(...keys) {
  if (keys.includes("log")) logRev++;
  for (const key of keys) state.dirty.add(key);
  if (saveTimer) return;
  saveTimer = marinara.setTimeout(() => {
    saveTimer = 0;
    saveNow();
  }, 2500);
}

async function saveNow(force = false) {
  if (saving || !state.dirty.size || (akbDisposed && !force)) return;
  saving = true;
  const keys = [...state.dirty];
  state.dirty.clear();
  try {
    // 다른 기기에서 그 사이에 쌓인 기록을 잃지 않게 합쳐서 쓴다.
    if (keys.includes("log")) {
      const remote = (await marinara.storage.get()) || {};
      for (const entry of Array.isArray(remote.log) ? remote.log : []) {
        if (Array.isArray(entry) && !state.keys.has(entry[E.key])) {
          state.log.push(entry);
          state.keys.add(entry[E.key]);
        }
      }
      state.log.sort((a, b) => a[E.t] - b[E.t]);
      compactLog();
    }
    const patch = {};
    for (const key of keys) patch[key] = state[key];
    patch.v = 1;
    await marinara.storage.patch(patch);
  } catch (error) {
    for (const key of keys) state.dirty.add(key);
    marinara.log.warn("[API 가계부] 저장하지 못했어요", error);
  } finally {
    saving = false;
  }
}

// 오래된 기록은 날짜별 합계로 줄여서 저장소(1MB)를 넘지 않게 한다.
function compactLog() {
  const cutoff = Date.now() - KEEP_DAYS * 86400000;
  let removeUntil = 0;
  while (removeUntil < state.log.length && (state.log[removeUntil][E.t] < cutoff || state.log.length - removeUntil > MAX_ENTRIES)) removeUntil++;
  // 그래도 크면 오래된 것부터 15%씩 더 줄인다.
  if (JSON.stringify(state.log).length > MAX_LOG_BYTES) removeUntil = Math.max(removeUntil, Math.ceil(state.log.length * 0.15));
  if (!removeUntil) return;
  for (const entry of state.log.slice(0, removeUntil)) {
    const day = dayKey(entry[E.t]);
    const bucket = (state.days[day] ||= {});
    const row = (bucket[entry[E.acct] || "-"] ||= [0, 0, 0, 0]);
    row[0] += entry[E.krw] || 0;
    row[1] += entry[E.usd] || 0;
    row[2] += 1;
    row[3] += savedKrw(entry);
    state.keys.delete(entry[E.key]);
  }
  state.log.splice(0, removeUntil);
  state.dirty.add("days");
}
/* ───────────── 마리나라 서버에 묻기 ───────────── */

const API_HEADERS = { "x-marinara-csrf": "1" };
const ownFetch = (...args) => (typeof marinara.fetch === "function" ? marinara.fetch(...args) : window.fetch(...args));

async function api(path, { method = "GET", body } = {}) {
  const init = { method, credentials: "same-origin", cache: "no-store", headers: { ...API_HEADERS } };
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const response = await ownFetch(path, init);
  if (!response.ok) throw Error(`${path} ${response.status}`);
  return response.json();
}

const cache = { connections: null, connAt: 0, agents: null, agentAt: 0, chatConn: new Map(), orModels: null, orAt: 0, orLoading: null, sitePricing: new Map(), groups: null, groupAt: 0 };

async function connections(force = false) {
  if (!force && cache.connections && Date.now() - cache.connAt < 5 * 60000) return cache.connections;
  try {
    const list = await api("/api/connections");
    cache.connections = Array.isArray(list) ? list : [];
    cache.connAt = Date.now();
  } catch (error) {
    marinara.log.warn("[API 가계부] 연결 목록을 못 읽었어요", error);
    cache.connections ||= [];
  }
  return cache.connections;
}

async function agentConfigs() {
  if (cache.agents && Date.now() - cache.agentAt < 5 * 60000) return cache.agents;
  try {
    const list = await api("/api/agents");
    cache.agents = Array.isArray(list) ? list : Array.isArray(list?.agents) ? list.agents : [];
    cache.agentAt = Date.now();
  } catch {
    cache.agents ||= [];
  }
  return cache.agents;
}

async function chatInfo(chatId, fresh = false) {
  if (!chatId) return null;
  const hit = cache.chatConn.get(chatId);
  if (hit && !fresh && Date.now() - hit.at < 60000) return hit;
  try {
    const chat = await api(`/api/chats/${encodeURIComponent(chatId)}`);
    let meta = chat?.metadata || {};
    if (typeof meta === "string") {
      try {
        meta = JSON.parse(meta);
      } catch {
        meta = {};
      }
    }
    const pick = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
    const info = {
      at: Date.now(),
      connectionId: chat?.connectionId || null,
      name: chat?.name || "",
      // 채팅방 일러스트레이터 설정에서 고른 연결 (마리나라는 이걸 에이전트 설정보다 먼저 씀)
      illustratorConn: pick(meta.illustratorPromptConnectionId),
      // 채팅방 생성 설정에 Service Tier 가 있으면(비어 있음 포함) 연결 설정보다 먼저 쓴다
      tier: "serviceTier" in storedParams(meta.chatParameters) ? storedParams(meta.chatParameters).serviceTier ?? null : undefined,
    };
    cache.chatConn.set(chatId, info);
    if (info.name && state.chats[chatId] !== info.name) {
      state.chats[chatId] = info.name;
      markDirty("chats");
    }
    return info;
  } catch {
    return null;
  }
}

async function connectionById(id) {
  const list = await connections();
  return list.find((c) => c.id === id) || list.find((c) => c.name === id) || null;
}
async function agentDefaultConnection() {
  const list = await connections();
  return list.find((c) => c.defaultForAgents) || null;
}
const LOCAL_CONN = /^__(local|utility)_sidecar__$/;
async function defaultConnection() {
  const list = await connections();
  return list.find((c) => c.isDefault && c.provider !== "image_generation") || null;
}

/* ───────────── 계좌 고르기 ───────────── */

function accountHosts(account) {
  const hosts = [...(TYPES[account.type]?.hosts || [])];
  const own = absHost(account.baseUrl || "");
  if (own) hosts.push(own);
  return hosts;
}

/* ───────────── 마리나라 연결 묶음(같은 키를 쓰는 모델 묶음) ───────────── */

async function marinaraGroups(force = false) {
  if (!force && cache.groups && Date.now() - cache.groupAt < 60000) return cache.groups;
  try {
    const list = await api("/api/connection-accounts");
    cache.groups = Array.isArray(list) ? list : Array.isArray(list?.accounts) ? list.accounts : [];
    cache.groupAt = Date.now();
  } catch {
    cache.groups ||= [];
  }
  return cache.groups;
}

const groupOwner = (groupId) => (state.cfg?.accounts || []).find((a) => (a.groups || []).includes(groupId)) || null;

function groupFitsAccount(account, group) {
  const host = absHost(group.baseUrl || "");
  if (host && accountHosts(account).some((x) => host === x || host.endsWith(`.${x}`))) return true;
  return (TYPES[account.type]?.providers || []).includes(group.provider);
}

// 계좌마다 처음 한 번, 주소·종류가 맞는 마리나라 묶음을 자동으로 묶는다(설정에서 바꿀 수 있음).
async function autoBindGroups() {
  if (!state.cfg?.setup) return;
  const pending = state.cfg.accounts.filter((a) => a.type !== "copilot" && !Array.isArray(a.groups));
  if (!pending.length) return;
  const groups = await marinaraGroups(true);
  if (!groups.length && !cache.groupAt) return; // 목록을 못 받았으면 다음에
  for (const account of pending) account.groups = groups.filter((g) => !groupOwner(g.id) && groupFitsAccount(account, g)).map((g) => g.id);
  markDirty("cfg");
  notifyChange();
}

function setGroupOwner(groupId, acctId, on) {
  for (const account of state.cfg.accounts) {
    const list = (account.groups || []).filter((id) => id !== groupId);
    if (on && account.id === acctId) list.push(groupId);
    if (Array.isArray(account.groups) || list.length) account.groups = list;
  }
  markDirty("cfg");
  notifyChange();
}

// 연결 하나가 어느 계좌의 돈을 쓰는지: 먼저 마리나라 묶음, 그다음 연결 주소(또는 종류), 안 맞으면 "나머지 연결" 계좌.
function accountForConnection(conn) {
  const accounts = (state.cfg?.accounts || []).filter((a) => a.type !== "copilot");
  if (conn?.accountId) {
    const owner = groupOwner(conn.accountId);
    if (owner) return owner.id;
  }
  if (conn) {
    const host = absHost(conn.baseUrl || "");
    const byHost = host && accounts.find((a) => accountHosts(a).some((x) => host === x || host.endsWith(`.${x}`)));
    if (byHost) return byHost.id;
    const byProvider = accounts.find((a) => (TYPES[a.type]?.providers || []).includes(conn.provider));
    if (byProvider) return byProvider.id;
  }
  const rest = acctById(state.cfg?.rest);
  return rest && rest.type !== "copilot" ? rest.id : null;
}

function accountForHost(url) {
  const host = absHost(url);
  if (!host) return null;
  const hit = (state.cfg?.accounts || []).find((a) => accountHosts(a).some((x) => host === x || host.endsWith(`.${x}`)));
  return hit?.id || null;
}

/* ───────────── 속도·가격 등급 (Service Tier: Flex / Priority) ───────────── */

function storedParams(v) {
  if (!v) return {};
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof v === "object" ? v : {};
}
const TIER_TYPES = new Set(["openrouter", "nanogpt"]);
const tierSupported = (account) => !!account && TIER_TYPES.has(account.type);

// 이 호출이 어느 등급으로 갔는지. 마리나라와 같은 순서: 채팅방 설정 → 연결 설정 → 기본.
function tierFor(account, conn, chat) {
  if (!tierSupported(account)) return null;
  const mode = account.tier?.mode || "auto";
  let tier = null;
  if (mode === "flex" || mode === "priority") tier = mode;
  else if (mode === "auto") tier = chat && chat.tier !== undefined ? chat.tier : (storedParams(conn?.defaultParameters).serviceTier ?? null);
  return tier === "flex" || tier === "priority" ? tier : null;
}
function tierMult(account, tier) {
  if (tier === "flex") return clamp(Number(account?.tier?.flex ?? 50) || 0, 0, 1000) / 100;
  if (tier === "priority") {
    const p = Number(account?.tier?.priority);
    return Number.isFinite(p) && p > 0 ? p / 100 : 1;
  }
  return 1;
}
const TIER_LABEL = { flex: "Flex", priority: "Priority" };
const tierNote = (e) => (e?.[E.x]?.tier ? ` · ${TIER_LABEL[e[E.x].tier]} ${Math.round((e[E.x].tm || 1) * 100)}%` : "");

/* ───────────── 단가와 환율 ───────────── */

function isDeepseekPeak(t) {
  const d = new Date(t);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const hour = d.getUTCHours();
  return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10);
}

const normModel = (model) => String(model || "").trim().toLowerCase().replace(/^models\//, "");
const hasBracketPrefix = (s) => /^\[[^\]]+\]/.test(String(s || "").trim());
const round4 = (v) => Math.round((Number(v) || 0) * 10000) / 10000;

/* ───────────── 사이트 자체 가격표 (LinkAPI / New API /api/pricing) ───────────── */

const LINKAPI_ORIGIN = "https://linkapi.ai";
const LINKAPI_DEFAULT_GROUPS = {
  default: 1, all: 1, once: 1,
  Azure: 1.9, ClaudeEB: 2.4, ClaudeLite: 1.1, ClaudeMax: 1.6, ClaudeMix: 1.6, ClaudePro: 1.4,
  CodexPro: 0.3, Deepseek: 0.2, Grok: 0.8, GrokBuild: 0.05, GrokHeavy: 0.25,
  OpenaiCustom: 0.8, OpenaiEA: 3.2, Temp: 0.4,
  azureopenai: 0.5, claudecheap: 0.5, claudecode: 2.3, claudecodecheap: 0.8, codex: 0.2,
  gemini: 2.4, geminicheap: 0.5, geminipro: 2.4,
};

function originOfUrl(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    return u.origin.toLowerCase();
  } catch {
    return "";
  }
}

function canonicalSiteOrigin(url) {
  const origin = originOfUrl(url);
  if (!origin) return "";
  const host = hostOf(origin);
  if (host === "linkapi.ai" || host.endsWith(".linkapi.ai")) return LINKAPI_ORIGIN;
  return origin;
}

function siteOriginFor(account) {
  if (!account) return "";
  const urls = [];
  if (account.baseUrl) urls.push(account.baseUrl);
  for (const g of cache.groups || []) if ((account.groups || []).includes(g.id) && g.baseUrl) urls.push(g.baseUrl);
  for (const c of cache.connections || []) if (c.baseUrl && accountForConnection(c) === account.id) urls.push(c.baseUrl);
  for (const u of urls) {
    const o = canonicalSiteOrigin(u);
    if (o) return o;
  }
  if (account.type === "newapi" || account.priceSource === "site") return LINKAPI_ORIGIN;
  return "";
}

function usesSitePricing(account) {
  if (!account || account.type === "copilot") return false;
  if (account.priceSource === "openrouter") return false;
  if (account.priceSource === "site") return true;
  if (account.type === "newapi") return true;
  const origin = siteOriginFor(account);
  return origin === LINKAPI_ORIGIN;
}

function siteDisplayName(origin) {
  if (!origin || origin === LINKAPI_ORIGIN) return "LinkAPI";
  return hostOf(origin) || origin;
}

function unpackSiteCatalog(raw, origin) {
  if (!raw || !Array.isArray(raw.models)) return null;
  const models = raw.models.map((row) =>
    Array.isArray(row)
      ? {
          name: String(row[0] || ""),
          quotaType: Number(row[1]) || 0,
          modelRatio: Number(row[2]) || 0,
          completionRatio: Number(row[3]) || 1,
          modelPrice: Number(row[4]) || 0,
          cacheRatio: row[5] != null && Number(row[5]) > 0 ? Number(row[5]) : null,
          createCacheRatio: row[6] != null && Number(row[6]) > 0 ? Number(row[6]) : null,
          groups: Array.isArray(row[7]) ? row[7] : [],
          expr: row[8] && typeof row[8] === "object" ? row[8] : null,
          groupApplied: row[9] === 1,
        }
      : row,
  ).filter((x) => x.name);
  const byNorm = new Map();
  for (const item of models) {
    const k = normModel(item.name);
    if (k && !byNorm.has(k)) byNorm.set(k, item);
  }
  const groupRatio = { ...(origin === LINKAPI_ORIGIN ? LINKAPI_DEFAULT_GROUPS : { default: 1 }), ...(raw.groupRatio || {}) };
  return { origin, at: Number(raw.at) || 0, ver: Number(raw.ver) || 1, display: raw.display || null, models, byNorm, groupRatio, error: raw.error || null };
}

function packSiteCatalog(catalog) {
  return {
    at: catalog.at || Date.now(),
    ver: SITE_CATALOG_VER,
    display: catalog.display || null,
    groupRatio: catalog.groupRatio || {},
    models: (catalog.models || []).map((x) => [
      x.name,
      x.quotaType ? 1 : 0,
      round4(x.modelRatio),
      round4(x.completionRatio || 1),
      round4(x.modelPrice),
      x.cacheRatio != null ? round4(x.cacheRatio) : null,
      x.createCacheRatio != null ? round4(x.createCacheRatio) : null,
      Array.isArray(x.groups) ? x.groups.slice(0, 16) : [],
      x.expr || null,
      x.groupApplied ? 1 : 0,
    ]),
  };
}

// 가격표 저장 형식 버전: 2 = billing_expr·표시 통화 포함. 이전 버전으로 저장된 가격표는 다시 받는다.
const SITE_CATALOG_VER = 2;

function getSiteCatalog(origin) {
  if (!origin) return null;
  const hit = cache.sitePricing.get(origin);
  if (hit?.models?.length) return hit;
  const saved = state.cfg?.siteCatalogs?.[origin];
  if (saved) {
    const unpacked = unpackSiteCatalog(saved, origin);
    if (unpacked) {
      cache.sitePricing.set(origin, unpacked);
      return unpacked;
    }
  }
  return hit || null;
}

// New API 신형 과금식(billing_mode "tiered_expr")의 billing_expr을 읽는다. 옛 model_ratio는 이 모델들에서 자리표시용 큰 숫자(예: 37.5)라
// 그걸로 계산하면 실제보다 수십 배 부풀려진다. 계수는 모두 「100만 토큰당 크레딧」이고 그룹 배율은 그 위에 곱해진다.
//   tier("base", p * 4 + c * 20 + cr * 0.2 + cc * 5 + cc1h * 8)    p 입력 · c 출력 · cr 캐시 읽기 · cc 캐시 쓰기
//   tier("request", fixed(0.2))                                      요청 1회당 고정 크레딧
//   len <= 272000 ? tier("standard", …) : tier("long_context", …)    입력 길이에 따라 구간이 갈림
function parseBillingExpr(text) {
  const source = String(text || "").trim();
  if (!source) return null;
  const tierOf = (body) => {
    const fixed = /fixed\(\s*(-?[\d.]+)\s*\)/.exec(body);
    if (fixed) return { fixed: Number(fixed[1]) };
    const terms = {};
    for (const match of body.matchAll(/\b([a-z][a-z0-9_]*)\s*\*\s*(-?[\d.]+)/gi)) terms[match[1].toLowerCase()] = Number(match[2]);
    if (!Number.isFinite(terms.p) && !Number.isFinite(terms.c)) return null;
    return { p: terms.p ?? 0, c: terms.c ?? 0, cr: Number.isFinite(terms.cr) ? terms.cr : null, cc: Number.isFinite(terms.cc) ? terms.cc : null };
  };
  const tiers = [...source.matchAll(/tier\(\s*"[^"]*"\s*,\s*((?:[^()]|\([^()]*\))*)\)/g)].map((match) => tierOf(match[1]));
  if (!tiers.length || tiers.some((tier) => !tier)) return null;
  if (tiers[0].fixed !== undefined) return Number.isFinite(tiers[0].fixed) ? { fixed: tiers[0].fixed, tiers: [] } : null;
  const split = /len\s*<=?\s*(\d+)\s*\?/.exec(source);
  return { fixed: null, tiers: tiers.slice(0, 2).map((tier, i) => ({ ...tier, upTo: i === 0 && tiers.length > 1 && split ? Number(split[1]) : null })) };
}

function parseSitePricingPayload(json, origin) {
  const root = json && typeof json === "object" ? json : null;
  if (!root) throw new Error("JSON 형식이 아니에요");
  const rawList = Array.isArray(root)
    ? root
    : Array.isArray(root.data)
      ? root.data
      : Array.isArray(root.data?.data)
        ? root.data.data
        : Array.isArray(root.models)
          ? root.models
          : null;
  const groupRatio = {
    ...(origin === LINKAPI_ORIGIN ? LINKAPI_DEFAULT_GROUPS : { default: 1 }),
    ...(root.group_ratio && typeof root.group_ratio === "object" ? root.group_ratio : {}),
    ...(root.data?.group_ratio && typeof root.data.group_ratio === "object" ? root.data.group_ratio : {}),
  };
  const models = [];
  if (rawList) {
    for (const item of rawList) {
      if (!item || typeof item !== "object") continue;
      const name = String(item.model_name || item.name || item.id || "").trim();
      if (!name) continue;
      const modelRatio = Number(item.model_ratio ?? item.modelRatio ?? 0) || 0;
      const modelPrice = Number(item.model_price ?? item.modelPrice ?? 0) || 0;
      const rawQt = item.quota_type ?? item.quotaType;
      const quotaType = Number(rawQt) === 1 || (rawQt == null && modelRatio <= 0 && modelPrice > 0) ? 1 : 0;
      const completionRatio = Number(item.completion_ratio ?? item.completionRatio ?? 1) || 1;
      const rawCache = item.cache_ratio ?? item.cached_ratio ?? item.cacheRatio ?? item.prompt_cache_ratio ?? null;
      const rawCw = item.create_cache_ratio ?? item.cache_creation_ratio ?? item.createCacheRatio ?? null;
      const cacheRatio = rawCache != null && Number.isFinite(Number(rawCache)) && Number(rawCache) > 0 ? Number(rawCache) : null;
      const createCacheRatio = rawCw != null && Number.isFinite(Number(rawCw)) && Number(rawCw) > 0 ? Number(rawCw) : null;
      const groups = Array.isArray(item.enable_groups) ? item.enable_groups.map(String) : [];
      const expr = item.billing_mode === "tiered_expr" || item.billing_expr ? parseBillingExpr(item.billing_expr) : null;
      models.push({ name, quotaType, modelRatio, completionRatio, modelPrice, cacheRatio, createCacheRatio, groups, expr });
    }
  } else {
    // 구형 One API 객체 형식 (model_ratio / completion_ratio 맵)
    const mr = root.data?.model_ratio || root.model_ratio;
    const cr = root.data?.completion_ratio || root.completion_ratio || {};
    const mp = root.data?.model_price || root.model_price || {};
    if (!mr || typeof mr !== "object") throw new Error("/api/pricing 형식의 모델 목록을 찾지 못했어요");
    const names = new Set([...Object.keys(mr), ...Object.keys(mp)]);
    for (const name of names) {
      const modelRatio = Number(mr[name]) || 0;
      const modelPrice = Number(mp[name]) || 0;
      const quotaType = modelPrice > 0 && modelRatio <= 0 ? 1 : 0;
      const completionRatio = Number(cr[name]) || 1;
      models.push({ name, quotaType, modelRatio, completionRatio, modelPrice, cacheRatio: null, createCacheRatio: null, groups: [] });
    }
  }
  if (!models.length) throw new Error("가격표에 모델이 하나도 없어요");
  const catalog = unpackSiteCatalog({ at: Date.now(), ver: SITE_CATALOG_VER, groupRatio, models }, origin);
  cache.sitePricing.set(origin, catalog);
  state.cfg.siteCatalogs = { ...(state.cfg.siteCatalogs || {}), [origin]: packSiteCatalog(catalog) };
  markDirty("cfg");
  return catalog;
}

const siteLoading = new Map();
// 브라우저는 LinkAPI의 /api/pricing를 직접 못 받는다(응답에 CORS 허용 헤더가 없음). 마리나라 서버는 이미 그 가격을 읽어 두고
// 연결의 모델 목록(GET /api/connections/:id/models)에 단가(pricing: 100만 토큰당, 사이트 표시 통화)로 실어 주므로 그걸 가져온다.
// 마리나라 설정의 「Prices, plan badges and balances」가 켜져 있어야 가격이 들어 있다. 그룹을 모르면 beforeGroupDiscount(그룹 배율 전 가격)이다.
async function loadSitePricingViaMarinara(origin, account) {
  const list = (await connections().catch(() => null)) || [];
  const mine = list
    .filter((conn) => {
      if (account && accountForConnection(conn) === account.id) return true;
      const host = hostOf(conn.baseUrl || "");
      return !!host && canonicalSiteOrigin(conn.baseUrl) === origin;
    })
    .slice(0, 3);
  const rows = new Map();
  let currency = "";
  const previous = cache.sitePricing.get(origin) || (state.cfg?.siteCatalogs?.[origin] ? unpackSiteCatalog(state.cfg.siteCatalogs[origin], origin) : null);
  const oldGroups = new Map((previous?.models || []).map((item) => [normModel(item.name), item.groups || []]));
  for (const conn of mine) {
    let answer;
    try {
      answer = await api(`/api/connections/${encodeURIComponent(conn.id)}/models`);
    } catch {
      continue;
    }
    for (const model of Array.isArray(answer?.models) ? answer.models : []) {
      const p = model?.pricing;
      const id = String(model?.id || "").trim();
      if (!id || !p || (p.prompt === undefined && p.perCall === undefined) || rows.has(id)) continue;
      currency ||= String(p.currency || "USD").toUpperCase();
      const perCall = p.prompt === undefined && p.perCall !== undefined;
      const expr = perCall
        ? { fixed: Number(p.perCall) || 0, tiers: [] }
        : { fixed: null, tiers: [{ p: Number(p.prompt) || 0, c: Number(p.completion) || 0, cr: p.cacheRead != null ? Number(p.cacheRead) : null, cc: p.cacheWrite != null ? Number(p.cacheWrite) : null, upTo: null }] };
      rows.set(id, { name: id, quotaType: perCall ? 1 : 0, modelRatio: 0, completionRatio: 1, modelPrice: perCall ? expr.fixed : 0, cacheRatio: null, createCacheRatio: null, groups: oldGroups.get(normModel(id)) || [], expr, groupApplied: !p.beforeGroupDiscount });
    }
  }
  if (!rows.size) return null;
  const catalog = unpackSiteCatalog({ at: Date.now(), ver: SITE_CATALOG_VER, display: { type: currency || "USD", rate: 1 }, groupRatio: previous?.groupRatio || {}, models: [...rows.values()] }, origin);
  catalog.via = "marinara";
  cache.sitePricing.set(origin, catalog);
  state.cfg.siteCatalogs = { ...(state.cfg.siteCatalogs || {}), [origin]: packSiteCatalog(catalog) };
  markDirty("cfg");
  return catalog;
}

// 사이트가 금액을 어느 통화로 보여 주는지(/api/status의 quota_display_type, usd_exchange_rate). LinkAPI는 CNY, 환율 1 → 크레딧 1 = ¥1.
async function loadSiteDisplay(catalog, base) {
  try {
    const response = await ownFetch(`${base}/api/status`);
    if (!response.ok) return;
    const data = (await response.json())?.data;
    const type = String(data?.quota_display_type || "").toUpperCase();
    if (!type) return;
    const rate = Number(data?.usd_exchange_rate);
    catalog.display = { type, rate: Number.isFinite(rate) && rate > 0 ? rate : 1 };
    state.cfg.siteCatalogs = { ...(state.cfg.siteCatalogs || {}), [catalog.origin]: packSiteCatalog(catalog) };
    markDirty("cfg");
  } catch {
    /* 모르면 예전 판단(LinkAPI = 위안)을 쓴다 */
  }
}

async function loadSitePricing(origin, account = null, force = false) {
  if (!origin) return null;
  const existing = getSiteCatalog(origin);
  if (!force && existing?.models?.length && existing.ver === SITE_CATALOG_VER && Date.now() - (existing.at || 0) < 12 * 3600000) return existing;
  if (siteLoading.has(origin)) return siteLoading.get(origin);
  const task = (async () => {
    const urls = [];
    const rawOrigin = originOfUrl(account?.baseUrl || "");
    if (origin === LINKAPI_ORIGIN) {
      urls.push("https://linkapi.ai/api/pricing", "https://api.linkapi.ai/api/pricing");
      if (rawOrigin && !urls.includes(`${rawOrigin}/api/pricing`)) urls.unshift(`${rawOrigin}/api/pricing`);
    } else {
      urls.push(`${origin}/api/pricing`);
    }
    let lastErr = "";
    for (const url of urls) {
      try {
        let response = await ownFetch(url);
        if ((response.status === 401 || response.status === 403) && account?.key) {
          response = await ownFetch(url, { headers: { Authorization: `Bearer ${String(account.key).trim()}` } });
        }
        if (!response.ok) {
          lastErr = `HTTP ${response.status}`;
          continue;
        }
        const json = await response.json();
        const parsed = parseSitePricingPayload(json, origin);
        await loadSiteDisplay(parsed, url.replace(/\/api\/pricing.*$/, ""));
        return parsed;
      } catch (error) {
        const msg = String(error?.message || error);
        lastErr = /Failed to fetch|NetworkError|Load failed/i.test(msg) ? "브라우저 CORS 제한 (아래 JSON 붙여넣기를 써 주세요)" : msg;
      }
    }
    // 브라우저가 직접 못 받으면(CORS) 마리나라 서버가 읽어 둔 가격을 쓴다.
    try {
      const via = await loadSitePricingViaMarinara(origin, account);
      if (via) return via;
    } catch {
      /* 아래 오류 안내로 */
    }
    const fallback = getSiteCatalog(origin) || { origin, at: 0, models: [], byNorm: new Map(), groupRatio: origin === LINKAPI_ORIGIN ? { ...LINKAPI_DEFAULT_GROUPS } : { default: 1 } };
    fallback.error = lastErr || "가격표를 받지 못했어요";
    cache.sitePricing.set(origin, fallback);
    return null;
  })();
  siteLoading.set(origin, task);
  try {
    return await task;
  } finally {
    siteLoading.delete(origin);
  }
}

function siteGroupMultiplier(account, item, catalog) {
  if (item?.groupApplied) return 1; // 마리나라가 준 단가는 이미 그룹 배율이 곱해진 값
  const ratios = catalog?.groupRatio || (siteOriginFor(account) === LINKAPI_ORIGIN ? LINKAPI_DEFAULT_GROUPS : {});
  const picked = account?.siteGroup || "auto";
  const groups = Array.isArray(item?.groups) ? item.groups : [];
  // 고른 그룹이 이 모델을 못 쓰는 그룹이면(예: 클로드 그룹을 골랐는데 제미나이 모델) 그 모델은 자기 그룹 기준으로 계산한다.
  if (picked !== "auto" && Number.isFinite(Number(ratios[picked])) && (!groups.length || groups.includes(picked))) return Number(ratios[picked]);
  for (const preferred of ["default", "all", "once"]) {
    if (groups.includes(preferred) && Number.isFinite(Number(ratios[preferred]))) return Number(ratios[preferred]);
  }
  for (const g of groups) if (Number.isFinite(Number(ratios[g]))) return Number(ratios[g]);
  return Number.isFinite(Number(ratios.default)) ? Number(ratios.default) : 1;
}

// LinkAPI는 잔액·단가를 위안으로 보여 주고 $1 크레딧 = ¥1(/api/status: quota_display_type=CNY, usd_exchange_rate=1)이라서,
// 따로 고르지 않았으면 「$1 = ¥1」로 본다. 다른 사이트는 예전처럼 「$ 그대로」.
function siteRateModeOf(account) {
  if (account?.siteRateMode) return account.siteRateMode;
  const origin = siteOriginFor(account);
  if (getSiteCatalog(origin)?.display?.type === "CNY") return "cny";
  return origin === LINKAPI_ORIGIN ? "cny" : "usd";
}

// 사이트가 알려 주는 잔액(크레딧 숫자)을 진짜 돈 단위로 바꾼다. 「$1 = ¥1」이면 그 숫자가 곧 위안이다.
function normalizeSiteBalance(account, result) {
  if (!result || !usesSitePricing(account) || result.currency !== "USD") return result;
  const mode = siteRateModeOf(account);
  if (mode === "cny") return { ...result, currency: "CNY" };
  if (mode === "custom") {
    const mult = siteRateMultiplier(account);
    return { ...result, balance: result.balance * mult, granted: result.granted ? result.granted * mult : result.granted };
  }
  return result;
}

function siteRateMultiplier(account) {
  if (siteRateModeOf(account) === "cny") {
    const usdRate = Number(state.cfg?.fx?.usd) || 1410;
    const cnyRate = Number(state.cfg?.fx?.cny) || 194;
    // 사이트가 알려 주는 「크레딧 1당 ¥」(LinkAPI는 1)을 곱한다.
    const perCredit = Number(getSiteCatalog(siteOriginFor(account))?.display?.rate) || 1;
    return (cnyRate * perCredit) / usdRate;
  }
  if (siteRateModeOf(account) === "custom") return Math.max(0.0001, Number(account.siteRateMult) || 1);
  return 1;
}

function siteItemToPrice(account, item, catalog) {
  const factor = siteGroupMultiplier(account, item, catalog) * siteRateMultiplier(account);
  if (item.expr) {
    const r6 = (v) => Math.round((Number(v) || 0) * 1e6) / 1e6;
    if (item.expr.fixed !== null && item.expr.fixed !== undefined) return { in: 0, cache: 0, cw: 0, out: 0, perCall: r6(item.expr.fixed * factor), quotaType: 1, long: null };
    const toPrice = (tier) => ({
      in: r6(tier.p * factor),
      out: r6(tier.c * factor),
      cache: r6((tier.cr ?? tier.p) * factor),
      cw: r6((tier.cc ?? tier.p) * factor), // 식에 캐시 쓰기 요금이 없으면 일반 입력으로 센다
    });
    const [first, second] = item.expr.tiers;
    return { ...toPrice(first), perCall: 0, quotaType: 0, long: second && first.upTo ? { over: first.upTo, ...toPrice(second) } : null };
  }
  if (item.quotaType === 1) {
    return { in: 0, cache: 0, cw: 0, out: 0, perCall: round4(item.modelPrice * factor), quotaType: 1 };
  }
  const inPrice = round4(item.modelRatio * 2 * factor);
  const outPrice = round4(item.modelRatio * 2 * (item.completionRatio || 1) * factor);
  let cachePrice = inPrice;
  if (item.cacheRatio != null && item.cacheRatio > 0) {
    cachePrice = round4(inPrice * item.cacheRatio);
  } else {
    const orHit = catalogLookup(item.name, account?.type);
    if (orHit?.pricing) {
      const orP = pricesFromCatalog(orHit.pricing);
      if (orP.in > 0 && orP.cache > 0 && orP.cache < orP.in) cachePrice = round4(inPrice * (orP.cache / orP.in));
    }
  }
  const cwPrice = item.createCacheRatio != null && item.createCacheRatio > 0 ? round4(inPrice * item.createCacheRatio) : 0;
  return { in: inPrice, cache: cachePrice, cw: cwPrice, out: outPrice, perCall: 0, quotaType: 0 };
}

function siteCatalogItem(account, model) {
  if (!usesSitePricing(account)) return null;
  const origin = siteOriginFor(account);
  const catalog = getSiteCatalog(origin);
  if (!catalog?.byNorm?.size) return null;
  const m = normModel(model);
  const exact = catalog.byNorm.get(m);
  if (exact) return { item: exact, catalog, origin };
  if (!hasBracketPrefix(m)) {
    const stripped = baseId(m);
    const hit = catalog.byNorm.get(stripped);
    if (hit) return { item: hit, catalog, origin };
  }
  return null;
}

function sitePriceFor(account, model) {
  const found = siteCatalogItem(account, model);
  if (!found) return null;
  const p = siteItemToPrice(account, found.item, found.catalog);
  return { ...p, label: found.item.name, auto: true, fromSite: found.origin };
}

// 이 모델 값으로 쓰일 단가 줄(정확히 같은 이름 → 사이트 가격표 → 이름 일부가 가장 길게 맞는 줄).
function matchRow(account, model) {
  if (!account) return null;
  const m = normModel(model);
  const exact = (account.prices || []).find((r) => !r.draft && r.region !== "regional" && (r.match || []).some((w) => normModel(w) === m));
  if (exact) return exact;
  if (usesSitePricing(account)) {
    const siteHit = sitePriceFor(account, m);
    if (siteHit) return siteHit;
  }
  const mPref = hasBracketPrefix(m);
  let best = 0;
  let rows = [];
  for (const row of account.prices || []) {
    if (row.draft || row.region === "regional") continue;
    const len = Math.max(
      0,
      ...(row.match || []).map((w) => {
        const nw = normModel(w);
        if (!nw || hasBracketPrefix(nw) !== mPref) return 0;
        return m.includes(nw) ? nw.length : 0;
      }),
    );
    if (!len) continue;
    if (len > best) (best = len), (rows = [row]);
    else if (len === best) rows.push(row);
  }
  return rows.find((r) => r.exact || r.auto) || rows[0] || null;
}

// 위안으로 적은 단가표(딥시크 중국 플랫폼)를 계산에 쓰는 달러 기준으로 바꾸는 배율. 사이트 단가표는 이미 환산돼 있어서 1.
function priceUnitMult(account) {
  if (account?.priceUnit !== "CNY" || usesSitePricing(account)) return 1;
  return (Number(state.cfg?.fx?.cny) || 194) / (Number(state.cfg?.fx?.usd) || 1410);
}

// 영수증 「단가」 칸에 보여 줄 통화와 나눌 값 (실제 결제 통화로 보여 준다)
function priceShown(account) {
  if (account?.priceUnit === "CNY" && !usesSitePricing(account)) return { sym: "¥", div: priceUnitMult(account) };
  if (usesSitePricing(account) && siteRateModeOf(account) === "cny") return { sym: "¥", div: siteRateMultiplier(account) };
  return { sym: "$", div: 1 };
}

function priceFor(account, model, t) {
  if (!account) return null;
  const m = normModel(model);
  let row = matchRow(account, m);
  if (!row && account.type === "openrouter") row = openRouterPrice(m);
  if (!row) return null;
  let mult = row.peak && isDeepseekPeak(t) ? row.peak : 1;
  if (account.type === "vertex" && account.region === "regional") mult *= 1.1;
  mult *= priceUnitMult(account); // 위안 단가표는 달러 환산으로 바꿔서 나머지 계산이 그대로 맞게 한다
  return {
    in: (Number(row.in) || 0) * mult,
    cache: (Number(row.cache) || 0) * mult,
    out: (Number(row.out) || 0) * mult,
    cw: (Number(row.cw) || 0) * mult,
    perCall: (Number(row.perCall) || 0) * mult,
    long: row.long
      ? { over: Number(row.long.over) || 0, in: (Number(row.long.in) || 0) * mult, cache: (Number(row.long.cache) || 0) * mult, out: (Number(row.long.out) || 0) * mult, cw: (Number(row.long.cw) || 0) * mult }
      : null,
    label: row.label,
    region: row.region,
    auto: !!row.auto,
    fromSite: row.fromSite || null,
  };
}

function openRouterPrice(model) {
  const list = cache.orModels;
  if (!list) return null;
  const hit = list.find((x) => x.id.toLowerCase() === model) || list.find((x) => model.endsWith(x.id.toLowerCase()));
  if (!hit?.pricing) return null;
  const per = (v) => (Number(v) || 0) * 1e6;
  return { label: hit.id, in: per(hit.pricing.prompt), cache: per(hit.pricing.input_cache_read ?? hit.pricing.prompt), out: per(hit.pricing.completion), cw: per(hit.pricing.input_cache_write), perCall: 0 };
}

// 오픈라우터 공개 가격표(키 없이 받을 수 있음). 하루에 한 번 새로 받는다.
async function loadOpenRouterModels(force = false) {
  if (!force && cache.orModels && Date.now() - cache.orAt < 20 * 3600000) return false;
  if (cache.orLoading) return cache.orLoading;
  cache.orLoading = (async () => {
    try {
      const response = await ownFetch("https://openrouter.ai/api/v1/models");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json = await response.json();
      const list = Array.isArray(json?.data) ? json.data.map((x) => ({ id: String(x.id || ""), pricing: x.pricing })).filter((x) => x.id && x.pricing) : [];
      if (!list.length) throw new Error("빈 가격표");
      cache.orModels = list;
      cache.orAt = Date.now();
      state.cfg.priceSrc = { at: cache.orAt, error: null };
      markDirty("cfg");
      return true;
    } catch (error) {
      state.cfg.priceSrc = { ...(state.cfg.priceSrc || {}), error: String(error?.message || error) };
      return false;
    } finally {
      cache.orLoading = null;
    }
  })();
  return cache.orLoading;
}

/* ───────────── 단가 자동 찾기 ───────────── */

const PROVIDER_HINT = { vertex: "google/", deepseek: "deepseek/" };
const baseId = (id) => (id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id);

// 모델 이름으로 가격표에서 찾는다. 날짜·preview 같은 꼬리는 떼어 보며 찾는다.
function catalogLookup(model, type) {
  const list = (cache.orModels || []).filter((x) => !x.id.includes(":"));
  if (!list.length) return null;
  const m = normModel(model);
  const exact = list.find((x) => x.id.toLowerCase() === m);
  if (exact) return exact;
  const hint = PROVIDER_HINT[type] || "";
  let name = baseId(m);
  for (let i = 0; i < 4 && name; i++) {
    const hits = list.filter((x) => baseId(x.id.toLowerCase()) === name);
    if (hits.length) return hits.find((x) => hint && x.id.toLowerCase().startsWith(hint)) || hits[0];
    const next = name.replace(/-(preview|exp|experimental|latest|\d{2,}[\d-]*)$/, "");
    if (next === name) break;
    name = next;
  }
  return null;
}

function pricesFromCatalog(pricing) {
  const per = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1e6 * 10000) / 10000 : 0;
  };
  const input = per(pricing.prompt);
  return { in: input, cache: pricing.input_cache_read != null ? per(pricing.input_cache_read) : input, out: per(pricing.completion), cw: per(pricing.input_cache_write), perCall: 0 };
}

const autoTried = new Map();
async function ensurePrice(account, model) {
  if (!account || account.type === "copilot" || !model || !state.cfg?.setup) return false;
  if (priceFor(account, model, Date.now())) return "have";
  const m = normModel(model);
  const key = `${account.id}|${m}`;
  if (Date.now() - (autoTried.get(key) || 0) < 3 * 3600000) return false;
  autoTried.set(key, Date.now());
  if (usesSitePricing(account)) {
    const origin = siteOriginFor(account);
    await loadSitePricing(origin, account, false);
    const found = siteCatalogItem(account, m);
    if (found) {
      const next = siteItemToPrice(account, found.item, found.catalog);
      account.prices ||= [];
      const existing = exactRowOf(account, normModel(found.item.name));
      if (!existing) {
        account.prices.push({ id: uid(), label: found.item.name, match: [normModel(found.item.name)], exact: true, auto: true, fromSite: found.origin, src: found.item.name, at: Date.now(), ...next });
      } else if (!existing.manual) {
        Object.assign(existing, next, { label: found.item.name, auto: true, fromSite: found.origin, src: found.item.name, at: Date.now() });
        delete existing.draft;
      }
      account.missing = (account.missing || []).filter((x) => x !== m);
      markDirty("cfg");
      repriceMissing(account.id);
      return "added";
    }
  }
  if (account.priceUnit === "CNY") {
    // 위안 단가표에 오픈라우터(달러) 가격을 섞으면 단위가 틀어지므로 「단가 없음」으로 두고 직접 적게 한다.
    account.missing = [m, ...(account.missing || []).filter((x) => x !== m)].slice(0, 12);
    markDirty("cfg");
    notifyChange();
    return false;
  }
  await loadOpenRouterModels();
  if (priceFor(account, model, Date.now())) return "have";
  const hit = catalogLookup(m, account.type);
  if (!hit) {
    account.missing = [m, ...(account.missing || []).filter((x) => x !== m)].slice(0, 12);
    markDirty("cfg");
    notifyChange();
    return false;
  }
  account.prices ||= [];
  account.prices.push({ id: uid(), label: m, match: [m], exact: true, auto: true, src: hit.id, at: Date.now(), ...pricesFromCatalog(hit.pricing) });
  account.missing = (account.missing || []).filter((x) => x !== m);
  markDirty("cfg");
  repriceMissing(account.id);
  return "added";
}

// 사이트 가격표의 전체 모델(예: LinkAPI 149개)을 정확히 같은 이름으로 계좌 단가표에 일괄 반영한다.
function importAllSiteModels(account, { repriceAll = true } = {}) {
  const origin = siteOriginFor(account);
  const catalog = getSiteCatalog(origin);
  if (!catalog?.models?.length) return 0;
  account.prices ||= [];
  let count = 0;
  for (const item of catalog.models) {
    const m = normModel(item.name);
    if (!m) continue;
    const next = siteItemToPrice(account, item, catalog);
    const existing = exactRowOf(account, m);
    if (!existing) {
      account.prices.push({ id: uid(), label: item.name, match: [m], exact: true, auto: true, fromSite: origin, src: item.name, at: Date.now(), ...next });
      count++;
    } else if (!existing.manual) {
      Object.assign(existing, next, { label: item.name, exact: true, auto: true, fromSite: origin, src: item.name, at: Date.now() });
      delete existing.draft;
      count++;
    }
  }
  account.missing = (account.missing || []).filter((m) => !catalog.byNorm.has(m));
  markDirty("cfg");
  if (repriceAll) repriceAccount(account.id, true);
  else repriceMissing(account.id);
  notifyChange();
  return count;
}

// 단가가 없어서 금액을 못 낸 기록(또는 all=true면 계좌 전체 기록)을 지금 단가로 다시 계산한다.
function repriceAccount(acctId, all = false) {
  let changed = 0;
  const account = acctById(acctId);
  if (!account) return 0;
  for (const entry of state.log) {
    if (entry[E.acct] !== acctId) continue;
    if (!all && entry[E.usd] >= 0) continue;
    if (entry[E.kind] === "gap") continue;
    const dollars = costOf({ account, model: entry[E.model], inp: entry[E.inp], cache: entry[E.cache], cw: entry[E.cw], out: entry[E.out], t: entry[E.t], mult: entry[E.x]?.tm || 1 });
    if (dollars === null) continue;
    const rate = entry[E.usd] > 0 && entry[E.krw] > 0 ? entry[E.krw] / entry[E.usd] : state.cfg.fx.usd;
    const nextUsd = Math.round(dollars * 1e6) / 1e6;
    const nextKrw = Math.round(dollars * rate * 100) / 100;
    if (entry[E.usd] !== nextUsd || entry[E.krw] !== nextKrw) {
      entry[E.usd] = nextUsd;
      entry[E.krw] = nextKrw;
      changed++;
    }
  }
  if (changed) {
    markDirty("log");
    notifyChange();
  }
  return changed;
}
const repriceMissing = (acctId) => repriceAccount(acctId, false);

// 자동으로 만든 줄은 가격표가 바뀌면 따라 바꾼다 (직접 고친 줄은 그대로).
function refreshAutoPrices(targetAccount = null) {
  let changed = false;
  const list = targetAccount ? [targetAccount] : state.cfg.accounts || [];
  for (const account of list) {
    const useSite = usesSitePricing(account);
    const origin = useSite ? siteOriginFor(account) : "";
    const catalog = origin ? getSiteCatalog(origin) : null;
    for (const row of account.prices || []) {
      if (!row.auto || row.manual) continue;
      if (useSite && catalog?.byNorm?.size) {
        const hit = catalog.byNorm.get(normModel(row.match?.[0] || row.label));
        if (hit) {
          const next = siteItemToPrice(account, hit, catalog);
          if (["in", "cache", "out", "cw", "perCall"].some((k) => (row[k] || 0) !== (next[k] || 0)) || JSON.stringify(row.long || null) !== JSON.stringify(next.long || null) || row.fromSite !== origin || row.label !== hit.name) {
            Object.assign(row, next, { label: hit.name, fromSite: origin, src: hit.name, at: Date.now() });
            changed = true;
          }
          continue;
        }
      }
      if (!useSite && cache.orModels) {
        const hit = cache.orModels.find((x) => x.id === row.src) || catalogLookup(row.label, account.type);
        if (!hit) continue;
        const next = pricesFromCatalog(hit.pricing);
        if (["in", "cache", "out", "cw", "perCall"].some((k) => (row[k] || 0) !== (next[k] || 0)) || row.fromSite) {
          Object.assign(row, next, { fromSite: null, src: hit.id, at: Date.now() });
          changed = true;
        }
      }
    }
  }
  if (changed) markDirty("cfg");
  return changed;
}

// 예전 가계부는 LinkAPI도 「$ 그대로」·달러 통화로 계산해서 위안 사이트의 잔액·금액이 7배쯤 어긋났다.
// 환산을 한 번도 고르지 않은 LinkAPI 계좌만 「$1 = ¥1」·위안 통화로 맞추고, 지난 기록을 다시 계산한 뒤 알려 준다. (딱 한 번)
function migrateLinkapiYuan(accounts) {
  const fixed = [];
  for (const account of accounts) {
    const origin = siteOriginFor(account);
    const yuanSite = origin === LINKAPI_ORIGIN || getSiteCatalog(origin)?.display?.type === "CNY";
    if (!yuanSite) continue;
    // 선택한 적 없는 계좌, 또는 「$ 그대로」를 골라 둔 계좌(위안으로 과금하는 사이트에서는 금액이 약 7배로 부풀려진다)를 한 번만 바로잡는다.
    if (account.siteRateMode && !(account.siteRateMode === "usd" && !account.siteRateFixed)) continue;
    account.siteRateFixed = true;
    account.siteRateMode = "cny";
    if (account.mode === "manual" && account.currency === "USD") account.currency = "CNY"; // 적어 둔 잔액 숫자는 그대로 위안으로
    fixed.push(account);
  }
  if (!fixed.length) return;
  for (const account of fixed) {
    refreshAutoPrices(account);
    repriceAccount(account.id, true);
  }
  saveCfg();
  showToast("LinkAPI를 위안(¥) 기준으로 맞췄어요", `${fixed.map((a) => a.name).join(", ")}: 환산 「$1 = ¥1」, 지난 기록도 다시 계산했어요. 설정에서 바꿀 수 있어요.`);
}

// 단가표를 새 과금식(billing_expr) 기준으로 받아 온 뒤 처음 한 번, 사이트 계좌의 지난 기록을 새 단가로 다시 계산하고 알려 준다.
let staleNoticeShown = false;
function migrateSiteExprPricing(accounts) {
  if (state.cfg.siteExprAt) return;
  const ready = accounts.filter((account) => getSiteCatalog(siteOriginFor(account))?.ver === SITE_CATALOG_VER);
  if (!ready.length) {
    // 새 가격표를 못 받았다(브라우저 CORS + 마리나라 가격 읽기 꺼짐 등). 한 번만 방법을 알려 준다.
    if (accounts.length && !staleNoticeShown) {
      staleNoticeShown = true;
      showToast(
        "LinkAPI 새 가격표를 자동으로 못 받았어요",
        "설정 → 단가 → 「JSON 불러오기」에 https://linkapi.ai/api/pricing 의 전체 내용을 붙여 넣으면 지난 기록까지 바로잡아요. (마리나라 연결 설정의 「Prices, plan badges and balances」를 켜면 자동으로 받아져요.)",
      );
    }
    return;
  }
  for (const account of ready) {
    refreshAutoPrices(account);
    repriceAccount(account.id, true);
  }
  state.cfg.siteExprAt = Date.now();
  saveCfg();
  showToast("사이트 단가를 새 과금식으로 다시 계산했어요", "LinkAPI의 실제 과금식(입력·출력 단가와 그룹 배율)으로 지난 기록 금액도 바로잡았어요.");
}

async function autoPriceAll(force = false) {
  if (!state.cfg?.setup) return;
  if (force) autoTried.clear();
  const siteAccounts = (state.cfg.accounts || []).filter(usesSitePricing);
  const origins = [...new Set(siteAccounts.map(siteOriginFor).filter(Boolean))];
  await Promise.all(origins.map((o) => loadSitePricing(o, siteAccounts.find((a) => siteOriginFor(a) === o), force)));
  const fresh = await loadOpenRouterModels(force);
  migrateLinkapiYuan(siteAccounts);
  if (fresh || origins.length) refreshAutoPrices();
  migrateSiteExprPricing(siteAccounts);
  for (const account of siteAccounts) repriceMissing(account.id);
  const seen = new Set();
  for (const entry of state.log) {
    if (entry[E.usd] >= 0 || !entry[E.model]) continue;
    const key = `${entry[E.acct]}|${normModel(entry[E.model])}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await ensurePrice(acctById(entry[E.acct]), entry[E.model]);
  }
}

const rateFor = (currency) => (currency === "USD" ? state.cfg.fx.usd : currency === "CNY" ? state.cfg.fx.cny : 1);
const krwToAccount = (krw, account) => (account?.currency && account.currency !== "KRW" ? krw / rateFor(account.currency) : krw);

// 자동 환율: 키 없는 공개 환율(Frankfurter). 받아 온 값 어디에 있든 KRW·CNY 숫자를 찾아낸다.
function findRate(json, code) {
  let found = null;
  const walk = (value, depth) => {
    if (found !== null || depth > 6 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item && typeof item === "object") {
          const q = String(item.quote || item.currency || item.symbol || "").toUpperCase();
          if (q === code && Number.isFinite(Number(item.rate ?? item.value))) {
            found = Number(item.rate ?? item.value);
            return;
          }
        }
        walk(item, depth + 1);
      }
      return;
    }
    for (const [key, v] of Object.entries(value)) {
      if (key.toUpperCase() === code && Number.isFinite(Number(v)) && typeof v !== "object") {
        found = Number(v);
        return;
      }
    }
    for (const v of Object.values(value)) walk(v, depth + 1);
  };
  walk(json, 0);
  return found;
}

async function refreshFx(force = false) {
  const fx = state.cfg.fx;
  if (fx.mode !== "auto") return false;
  if (!force && Date.now() - (fx.at || 0) < 6 * 3600000) return false;
  const urls = [
    "https://api.frankfurter.dev/v1/latest?base=USD&symbols=KRW,CNY",
    "https://api.frankfurter.dev/v2/rates?base=usd&quotes=krw,cny",
    "https://api.frankfurter.app/latest?from=USD&to=KRW,CNY",
  ];
  for (const url of urls) {
    try {
      const response = await ownFetch(url);
      if (!response.ok) continue;
      const json = await response.json();
      const krw = findRate(json, "KRW");
      const cny = findRate(json, "CNY");
      if (krw > 100) {
        fx.usd = Math.round(krw * 100) / 100;
        if (cny > 0) fx.cny = Math.round((krw / cny) * 100) / 100;
        fx.at = Date.now();
        fx.error = "";
        markDirty("cfg");
        return true;
      }
    } catch {
      /* 다음 주소로 */
    }
  }
  fx.error = "환율을 받아오지 못했어요";
  return false;
}

/* ───────────── 기록 남기기 ───────────── */

function costOf({ account, model, inp, cache: cached, cw, out, t, mult = 1 }) {
  const price = priceFor(account, model, t);
  if (!price) return null;
  if (price.perCall > 0) return price.perCall * mult;
  const fresh = Math.max(0, inp - cached - cw);
  // 입력이 길면 더 비싼 구간(예: 27만 토큰 초과)으로 계산하는 모델
  const p = price.long && inp > price.long.over ? price.long : price;
  return ((fresh * p.in + cached * p.cache + cw * p.cw + out * p.out) / 1e6) * mult;
}

function savedKrw(entry) {
  const account = acctById(entry[E.acct]);
  const price = priceFor(account, entry[E.model], entry[E.t]);
  if (!price || price.perCall > 0 || !entry[E.cache]) return 0;
  const rate = entry[E.usd] > 0 && entry[E.krw] > 0 ? entry[E.krw] / entry[E.usd] : state.cfg.fx.usd;
  return ((entry[E.cache] * (price.in - price.cache)) / 1e6) * rate;
}

const listeners = new Set();
let notifyTimer = 0;
function notifyChange() {
  if (notifyTimer) return;
  notifyTimer = requestAnimationFrame(() => {
    notifyTimer = 0;
    for (const fn of listeners) safe("화면 새로 그리기", fn)();
  });
}

function record(e) {
  if (!state.loaded || !e.key || state.keys.has(e.key)) return null;
  const account = acctById(e.acct);
  const t = e.t || Date.now();
  const inp = Math.max(0, Math.round(e.inp || 0));
  const cached = Math.max(0, Math.round(e.cache || 0));
  const cw = Math.max(0, Math.round(e.cw || 0));
  const out = Math.max(0, Math.round(e.out || 0));
  const tier = e.tier === "flex" || e.tier === "priority" ? e.tier : null;
  const mult = tier ? tierMult(account, tier) : 1;
  if (tier) e.x = { ...(e.x || {}), tier, tm: mult };
  const dollars = costOf({ account, model: e.model, inp, cache: cached, cw, out, t, mult });
  const entry = [
    t,
    e.acct || null,
    e.kind || "chat",
    String(e.model || ""),
    inp,
    cached,
    cw,
    out,
    Math.max(0, Math.round(e.think || 0)),
    dollars === null ? -1 : Math.round(dollars * 1e6) / 1e6,
    dollars === null ? 0 : Math.round(dollars * state.cfg.fx.usd * 100) / 100,
    e.key,
    e.chat || null,
    e.msg || null,
    e.label || "",
    e.turn || null,
    e.x || null,
  ];
  state.log.push(entry);
  state.keys.add(e.key);
  markDirty("log");
  notifyChange();
  checkAlerts(e.acct);
  if (dollars === null && account) ensurePrice(account, e.model).catch(() => {});
  return entry;
}

function outTokens(info) {
  const total = Number(info.tokensCompletion) || 0;
  const visible = Number(info.tokensVisibleCompletion);
  const reasoning = Number(info.tokensReasoning) || 0;
  if (Number.isFinite(visible) && visible > 0 && visible + reasoning > total) return visible + reasoning;
  return total;
}

// 마리나라는 메시지의 extra 를 글(JSON 문자열)로 보낼 때가 있다. 둘 다 읽는다.
function extraOf(message) {
  const x = message?.extra;
  if (!x) return {};
  if (typeof x === "string") {
    try {
      const parsed = JSON.parse(x);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof x === "object" && !Array.isArray(x) ? x : {};
}

// 실시간으로 못 잡은 답장을 나중에 채울 때, 그 무렵 같은 채팅에서 돈 에이전트·기억서재 묶음에 붙인다.
function guessTurn(chatId, created) {
  if (!chatId || !created) return null;
  const taken = new Set(state.log.filter((e) => e[E.kind] === "chat" && e[E.turn]).map((e) => e[E.turn]));
  let best = null;
  let bestGap = 5 * 60000;
  for (const e of state.log) {
    const turn = e[E.turn];
    if (!turn || taken.has(turn) || (e[E.chat] && e[E.chat] !== chatId)) continue;
    const gap = Math.abs(e[E.t] - created);
    if (gap < bestGap) (best = turn), (bestGap = gap);
  }
  return best;
}

async function recordChatMessage(message, ctx = {}) {
  const info = extraOf(message).generationInfo;
  if (!info || typeof info !== "object" || message.role !== "assistant") return;
  const key = `m:${message.id}:${message.activeSwipeIndex ?? 0}`;
  activeSwipe.set(message.id, message.activeSwipeIndex ?? 0);
  if (state.keys.has(key)) return;
  const chatId = message.chatId || ctx.chatId || null;
  // 실시간 답장은 채팅방 정보를 새로 받는다(방금 연결을 바꿨을 수 있어서)
  const chat = chatId ? await chatInfo(chatId, !!ctx.live && (cache.chatConn.get(chatId)?.at || 0) < (ctx.at || 0)) : null;
  let conn = null;
  if (ctx.connectionId) conn = await connectionById(ctx.connectionId);
  if (!conn && chat?.connectionId) conn = await connectionById(chat.connectionId);
  if (!conn) conn = await defaultConnection();
  const acct = accountForConnection(conn);
  const reasoning = Number(info.tokensReasoning) || 0;
  const created = Date.parse(message.createdAt || "") || Date.now();
  if (!ctx.live && created < Date.now() - KEEP_DAYS * 86400000) return;
  record({
    key,
    t: ctx.live ? Date.now() : created,
    acct,
    tier: tierFor(acctById(acct), conn, chat),
    kind: "chat",
    model: info.model || conn?.model || "",
    inp: Number(info.tokensPrompt) || 0,
    cache: Number(info.tokensCachedPrompt) || 0,
    cw: Number(info.tokensCacheWritePrompt) || 0,
    out: outTokens(info),
    think: reasoning,
    chat: chatId,
    msg: message.id,
    label: "",
    turn: ctx.turn || (ctx.live ? null : guessTurn(chatId, created)),
    x: { s: message.activeSwipeIndex ?? 0, d: info.durationMs ?? null, f: info.finishReason ?? null, r: info.requestCount ?? null, c: info.tokensContext ?? null, b: !ctx.live },
  });
}

function agentKind(agents) {
  const text = agents.map((a) => `${a.type || ""} ${a.name || ""}`).join(" ").toLowerCase();
  if (/illustr|image|삽화|그림|scene.?art|picture/.test(text)) return "art";
  return "agent";
}

async function recordAgentProgress(event, ctx) {
  if (!event || event.stage !== "received") return;
  const inp = Number(event.promptTokens) || 0;
  const out = Number(event.completionTokens) || 0;
  if (!inp && !out) return;
  const key = `a:${event.callId || `${ctx.turn || ctx.id}:${event.elapsedMs}`}`;
  if (state.keys.has(key)) return;
  const agents = Array.isArray(event.agents) ? event.agents : [];
  // 마리나라가 에이전트 연결을 고르는 순서를 그대로 따른다.
  //  삽화가: 채팅방 일러스트레이터 설정 → 에이전트 설정 → (에이전트 설정이 있을 때만) 에이전트 기본 연결 → 답장 연결
  //  그 밖: 에이전트 설정 → 에이전트 기본 연결 → 답장 연결
  const chat = ctx.chatId ? await chatInfo(ctx.chatId) : null;
  const configs = await agentConfigs();
  let conn = null;
  let local = false;
  for (const agent of agents) {
    const config = configs.find((c) => c.id === agent.id) || configs.find((c) => c.type === agent.type);
    const own = config?.connectionId || null;
    const wanted = agent.type === "illustrator" ? chat?.illustratorConn || own : own;
    if (wanted && LOCAL_CONN.test(wanted)) {
      local = true;
      break;
    }
    if (wanted) conn = await connectionById(wanted);
    if (!conn && (agent.type !== "illustrator" || (own && !chat?.illustratorConn))) conn = await agentDefaultConnection();
    if (conn) break;
  }
  if (local) return; // 내 컴퓨터 모델은 돈이 안 나간다.
  if (!conn && ctx.connectionId) conn = await connectionById(ctx.connectionId);
  if (!conn && chat?.connectionId) conn = await connectionById(chat.connectionId);
  if (!conn) conn = await defaultConnection();
  record({
    key,
    acct: accountForConnection(conn),
    tier: tierFor(acctById(accountForConnection(conn)), conn, chat),
    kind: agentKind(agents),
    model: conn?.model || "",
    inp,
    out,
    chat: ctx.chatId || null,
    label: agents.map((a) => a.name || a.type).filter(Boolean).join(", ") || "에이전트",
    turn: ctx.turn || null,
  });
}

/* ───────────── 오가는 통신 살펴보기 ───────────── */

const OWN_PATHS = /\/api\/(connections|agents|chats\/[^/]+(\/messages|\/peek-prompt)?|memory-module\/status|personal-extensions)(\?|$|\/)/;
const turns = new Map(); // 진행 중인 답장 요청
let lastTurn = null;

function parseBody(init) {
  try {
    if (typeof init?.body === "string" && init.body.length < 400000) return JSON.parse(init.body);
  } catch {
    /* 무시 */
  }
  return null;
}

function usageOf(json) {
  if (!json || typeof json !== "object") return null;
  const u = json.usage || json.usageMetadata || json.data?.usage;
  if (!u || typeof u !== "object") return null;
  const inp = Number(u.prompt_tokens ?? u.input_tokens ?? u.promptTokens ?? u.promptTokenCount ?? NaN);
  const out = Number(u.completion_tokens ?? u.output_tokens ?? u.completionTokens ?? u.candidatesTokenCount ?? NaN);
  if (!Number.isFinite(inp) && !Number.isFinite(out)) return null;
  const cached = Number(u.prompt_tokens_details?.cached_tokens ?? u.cache_read_input_tokens ?? u.cachedContentTokenCount ?? u.cachedTokens ?? 0);
  const think = Number(u.completion_tokens_details?.reasoning_tokens ?? u.thoughtsTokenCount ?? 0);
  return { inp: inp || 0, out: (out || 0) + (u.thoughtsTokenCount ? think : 0), cache: cached || 0, think: think || 0, model: json.model || json.modelVersion || "" };
}

async function readSse(response, onEvent) {
  const reader = response.body?.getReader?.();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut).replace(/^\r?\n\r?\n/, "");
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n");
      if (!data || data === "[DONE]") continue;
      try {
        await onEvent(JSON.parse(data));
      } catch {
        /* 다른 모양의 이벤트는 넘긴다 */
      }
    }
  }
}

// 답장마다 지금 화면에 보이는 리롤 번호. 마리나라가 주고받는 메시지 정보에서 알아 둔다.
const activeSwipe = new Map();
function noteSwipes(json, chatId = null) {
  const list = Array.isArray(json) ? json : Array.isArray(json?.messages) ? json.messages : json && typeof json === "object" ? [json] : [];
  let changed = false;
  for (const message of list) {
    // 마리나라가 화면에 띄우려고 받아 온 답장 정보로, 가계부에 없는 답장을 채운다(설치 전 답장 포함).
    if (message?.role === "assistant" && state.cfg?.setup) recordChatMessage({ ...message, chatId: message.chatId || chatId }, { chatId: message.chatId || chatId }).catch(() => {});
    if (!message?.id || !Number.isInteger(message.activeSwipeIndex)) continue;
    if (activeSwipe.get(message.id) !== message.activeSwipeIndex) {
      activeSwipe.set(message.id, message.activeSwipeIndex);
      changed = true;
    }
  }
  if (changed) notifyChange();
}

function watchResponse(url, init, response) {
  const method = String(init?.method || "GET").toUpperCase();
  const sameOrigin = hostOf(url) === location.host;
  const path = sameOrigin ? new URL(url, location.href).pathname : "";
  const type = response.headers.get("content-type") || "";
  if (sameOrigin && type.includes("json") && /^\/api\/chats\/[^/]+\/messages(\/[^/]+\/(active-swipe|swipes)(\/.*)?)?$/.test(path)) {
    // 긴 대화방의 메시지 목록은 수 MB일 수 있어서, 복사본을 파싱하는 일은 큰 응답이면 건너뛴다(리롤 번호는 다른 경로로도 알게 된다).
    if (!(Number(response.headers.get("content-length")) > 1500000)) {
      try {
        response
          .clone()
          .json()
          .then((json) => safe("리롤 번호", noteSwipes)(json, decodeURIComponent(path.split("/")[3] || "") || null))
          .catch(() => {});
      } catch {
        /* 무시 */
      }
    }
    if (method === "GET") return;
  }
  if (sameOrigin && OWN_PATHS.test(path) && method === "GET") return;
  // 요청 본문은 답장 생성(스트림) 때만 필요하다. 이미지가 든 큰 요청까지 매번 JSON.parse하면 화면이 멈춘다.
  const body = type.includes("text/event-stream") ? parseBody(init) : null;

  if (type.includes("text/event-stream")) {
    const turn = { id: `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, at: Date.now(), chatId: body?.chatId || currentChatId(), connectionId: body?.connectionId || null, path };
    turns.set(turn.id, turn);
    lastTurn = turn;
    let copy;
    try {
      copy = response.clone();
    } catch {
      return;
    }
    readSse(copy, async (event) => {
      if (!event || typeof event !== "object") return;
      if (event.type === "agent_progress") await recordAgentProgress(event.data, { ...turn, turn: turn.id });
      else if (event.type === "message_saved" && event.data?.role === "assistant") {
        if (typeof event.remainingContent === "string") return; // 장면에서 나뉜 앞부분은 비용 정보가 없다
        await recordChatMessage(event.data, { ...turn, turn: turn.id, live: true });
      } else if (!event.type) {
        const usage = usageOf(event);
        if (usage && !sameOrigin) {
          record({ key: `x:${turn.id}:${usage.inp}:${usage.out}`, acct: accountForHost(url), kind: "ext", model: usage.model, inp: usage.inp, cache: usage.cache, out: usage.out, think: usage.think, label: hostOf(url), turn: turn.id });
        }
      }
    })
      .catch(() => {})
      .finally(() => {
        turn.doneAt = Date.now();
        memoryAfter(turn);
        balanceSoon();
      });
    return;
  }

  if (method !== "POST" || !type.includes("json")) return;
  if (sameOrigin && OWN_PATHS.test(path)) return;
  // 이미지 생성처럼 응답이 큰 JSON은 복사해서 다시 파싱하지 않는다(토큰 사용량은 작은 응답에만 들어 있다).
  if (Number(response.headers.get("content-length")) > 300000) return;
  let copy;
  try {
    copy = response.clone();
  } catch {
    return;
  }
  copy
    .json()
    .then((json) => {
      const usage = usageOf(json);
      if (!usage) return;
      const acct = sameOrigin ? null : accountForHost(url);
      record({
        key: `x:${path || hostOf(url)}:${Date.now()}:${usage.inp}:${usage.out}`,
        acct: acct || (sameOrigin ? accountForConnection(null) : null),
        kind: "ext",
        model: usage.model,
        inp: usage.inp,
        cache: usage.cache,
        out: usage.out,
        think: usage.think,
        label: sameOrigin ? path.replace(/^\/api\//, "") : hostOf(url),
        chat: currentChatId(),
        turn: lastTurn && Date.now() - (lastTurn.doneAt || lastTurn.at) < 120000 ? lastTurn.id : null,
      });
    })
    .catch(() => {});
}

let realFetch = null;
function installFetchWatch() {
  if (realFetch) return;
  realFetch = window.fetch;
  const watched = function watchedFetch(input, init) {
    try {
      const method = String(init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
      const href = typeof input === "string" ? input : input?.url || "";
      if (method === "POST" && /\/api\/generate(\/|\?|$)/.test(href) && state.cfg?.setup) memoryBeforeSend();
    } catch {
      /* 무시 */
    }
    const promise = realFetch.call(this, input, init);
    try {
      const url = typeof input === "string" ? input : input?.url || String(input);
      const merged = init || (input instanceof Request ? { method: input.method } : undefined);
      promise.then((response) => safe("통신 살펴보기", watchResponse)(url, merged, response)).catch(() => {});
    } catch {
      /* 살펴보기 실패는 원래 요청에 영향을 주지 않는다 */
    }
    return promise;
  };
  window.fetch = watched;
  onCleanup(() => {
    if (window.fetch === watched) window.fetch = realFetch;
    realFetch = null;
  });
}

/* ───────────── 지난 답장 채우기 ───────────── */

// 이 기기에서 놓친 답장(다른 기기에서 보낸 답장, 연결이 끊긴 답장)을 채팅방을 열 때 채운다.
const backfilled = new Map();
async function backfillChat(chatId) {
  if (!chatId || !state.cfg?.setup) return;
  if (Date.now() - (backfilled.get(chatId) || 0) < 90000) return;
  backfilled.set(chatId, Date.now());
  try {
    const messages = await api(`/api/chats/${encodeURIComponent(chatId)}/messages?limit=40`);
    const since = Date.now() - KEEP_DAYS * 86400000;
    const list = Array.isArray(messages) ? messages : Array.isArray(messages?.messages) ? messages.messages : [];
    for (const message of list) {
      const created = Date.parse(message?.createdAt || "") || 0;
      if (created < since) continue;
      await recordChatMessage({ ...message, chatId }, { chatId });
    }
  } catch {
    /* 다음에 다시 */
  }
}

/* ───────────── 턴 묶기 ───────────── */

// 한 턴 = 답장 한 번(리롤 하나)과 그때 같이 돈 에이전트·삽화·기억서재·다른 확장.
const groupKeyOf = (e) => e[E.turn] || (e[E.msg] ? `m:${e[E.msg]}:${e[E.x]?.s ?? 0}` : null);

function turnGroups(entries) {
  const groups = new Map();
  const loose = [];
  for (const e of entries) {
    const key = groupKeyOf(e);
    if (!key) {
      loose.push(e);
      continue;
    }
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, entries: [], main: null, t: 0, krw: 0, unpriced: 0, chat: null }));
    g.entries.push(e);
    if (e[E.kind] === "chat" && (!g.main || e[E.t] > g.main[E.t])) g.main = e;
    g.t = Math.max(g.t, e[E.t]);
    g.chat ||= e[E.chat];
    if (e[E.usd] < 0) g.unpriced++;
    else g.krw += e[E.krw];
  }
  // 답장 기록이 없는 묶음(예: 답장 전에 끊긴 요청)은 따로 모은다.
  const out = [];
  for (const g of groups.values()) {
    if (g.main) out.push(g);
    else loose.push(...g.entries);
  }
  return { groups: out, loose };
}

// 이 채팅의 평소 턴 금액(최근 30턴의 가운데 값)과 견줘 본다.
const baseMemo = { len: -1, map: new Map() };
function chatBaseline(chatId) {
  if (!chatId) return 0;
  if (baseMemo.len !== state.log.length) (baseMemo.len = state.log.length), baseMemo.map.clear();
  if (baseMemo.map.has(chatId)) return baseMemo.map.get(chatId);
  const turnIds = new Set(state.log.filter((e) => e[E.chat] === chatId && e[E.turn]).map((e) => e[E.turn]));
  const { groups } = turnGroups(state.log.filter((e) => e[E.chat] === chatId || (e[E.turn] && turnIds.has(e[E.turn]))));
  const totals = groups
    .filter((g) => g.chat === chatId && !g.unpriced && g.krw > 0)
    .sort((a, b) => b.t - a.t)
    .slice(0, 30)
    .map((g) => g.krw)
    .sort((a, b) => a - b);
  const mid = totals.length >= 3 ? totals[Math.floor(totals.length / 2)] : 0;
  baseMemo.map.set(chatId, mid);
  return mid;
}

// lo(평소보다 쌈) · mid(비슷) · hi(비쌈). 비교할 턴이 모자라면 mid.
function turnLevel(g) {
  const base = chatBaseline(g.chat);
  const ratio = base > 0 && g.krw > 0 ? g.krw / base : 1;
  const missCache = !!g.main && !g.main[E.cache] && g.main[E.inp] > 2000;
  if (g.unpriced) return { level: "mid", ratio: 1, missCache, partial: true };
  return { level: ratio >= 1.3 ? "hi" : ratio <= 0.75 ? "lo" : "mid", ratio, missCache };
}
const LEVEL_COLOR = { lo: "#1d9a6c", mid: "#9aa0ad", hi: "#d9772b" };

// 화면에 보이는 답장(지금 리롤)의 턴 묶음
// 영수증 버튼은 화면이 바뀔 때마다 보이는 메시지 전부에 대해 이 함수를 부른다. 예전에는 그때마다 가계부 기록(최대 4000건)을
// 두 번씩 처음부터 걸러서 채팅이 길수록 느려졌다. 이제 기록이 바뀔 때만 색인을 다시 만들고, 메시지별 결과도 기억해 둔다.
// (돌려주는 값은 읽기만 한다. 고치면 안 된다.)
let turnIdx = { key: "", byMsg: new Map(), byGroup: new Map(), cache: new Map() };
function ensureTurnIndex() {
  const last = state.log[state.log.length - 1];
  const key = `${logRev}:${state.log.length}:${last ? last[E.key] : ""}`;
  if (turnIdx.key === key) return turnIdx;
  const byMsg = new Map();
  const byGroup = new Map();
  for (const e of state.log) {
    if (e[E.msg] && e[E.kind] === "chat") {
      const list = byMsg.get(e[E.msg]);
      if (list) list.push(e);
      else byMsg.set(e[E.msg], [e]);
    }
    const gk = groupKeyOf(e);
    if (gk) {
      const list = byGroup.get(gk);
      if (list) list.push(e);
      else byGroup.set(gk, [e]);
    }
  }
  return (turnIdx = { key, byMsg, byGroup, cache: new Map() });
}
function turnForMessage(msgId) {
  const idx = ensureTurnIndex();
  const swipe = activeSwipe.get(msgId);
  const cacheKey = `${msgId}|${swipe ?? ""}`;
  if (idx.cache.has(cacheKey)) return idx.cache.get(cacheKey);
  let result = null;
  const chats = idx.byMsg.get(msgId);
  if (chats?.length) {
    const main = (swipe != null && chats.filter((e) => (e[E.x]?.s ?? 0) === swipe).pop()) || chats.reduce((a, b) => (b[E.t] > a[E.t] ? b : a));
    result = turnGroups(idx.byGroup.get(groupKeyOf(main)) || []).groups[0] || null;
  }
  idx.cache.set(cacheKey, result);
  return result;
}

/* ───────────── 기억서재 ───────────── */

const mem = { available: null, before: null, conn: undefined, connAt: 0, syncing: false };

async function memoryStatus() {
  if (mem.available === false && Date.now() - (mem.checkedAt || 0) < 10 * 60000) return null;
  try {
    const status = await api("/api/memory-module/status");
    mem.available = true;
    mem.checkedAt = Date.now();
    return status;
  } catch {
    mem.available = false;
    mem.checkedAt = Date.now();
    return null;
  }
}

function memoryToday(status) {
  const days = status?.usage?.days || {};
  const keys = Object.keys(days).sort();
  const day = keys[keys.length - 1] || null;
  return { day, days, totals: day ? days[day] : { calls: 0, input: 0, output: 0, estimated: 0 } };
}

async function memoryConnection(status) {
  const wanted = status?.settings?.connection;
  if (!wanted) return null;
  return connectionById(wanted);
}

// 기억서재가 오늘 쓴 합계가 늘어난 만큼을 한 줄로 기록한다. 하루가 바뀌면 전날 남은 몫도 마저 적는다.
async function syncMemory(turn = null) {
  if (mem.syncing || !state.cfg?.setup) return;
  mem.syncing = true;
  try {
    const status = await memoryStatus();
    if (!status) return;
    const { days } = memoryToday(status);
    const conn = await memoryConnection(status);
    const acct = accountForConnection(conn);
    const model = conn?.model || "";
    const seen = state.mem || null;
    const next = {};
    for (const [day, totals] of Object.entries(days)) next[day] = { calls: totals.calls || 0, input: totals.input || 0, output: totals.output || 0, estimated: totals.estimated || 0 };
    if (!seen) {
      state.mem = next; // 처음엔 지금까지 쓴 양을 기준으로만 잡는다
      markDirty("mem");
      return;
    }
    for (const [day, now] of Object.entries(next)) {
      const before = seen[day] || { calls: 0, input: 0, output: 0, estimated: 0 };
      const calls = now.calls - before.calls;
      const inp = now.input - before.input;
      const out = now.output - before.output;
      if (calls <= 0 && inp <= 0 && out <= 0) continue;
      record({
        key: `k:${day}:${now.calls}:${now.input}`,
        acct,
        tier: tierFor(acctById(acct), conn, null),
        kind: "memory",
        model,
        inp: Math.max(0, inp),
        out: Math.max(0, out),
        chat: turn?.chatId || null,
        label: `기억서재, ${Math.max(0, calls)}번 호출`,
        turn: turn?.id || null,
        x: { calls: Math.max(0, calls), est: now.estimated - (before.estimated || 0) > 0 ? 1 : 0, day },
      });
    }
    const keep = Object.keys(next).sort().slice(-15);
    state.mem = Object.fromEntries(keep.map((k) => [k, next[k]]));
    markDirty("mem");
  } finally {
    mem.syncing = false;
  }
}

// 답장 요청을 보내기 직전: 그 전까지 늘어난 기억서재 몫은 앞 턴(3분 안에 끝났으면) 것으로 적는다.
function memoryBeforeSend() {
  const prev = lastTurn && Date.now() - (lastTurn.doneAt || lastTurn.at) < 180000 ? lastTurn : null;
  syncMemory(prev).catch(() => {});
}
function memoryAfter(turn) {
  // 답장 뒤 기억 정리는 조금 늦게 끝나기도 해서 두 번 확인한다.
  marinara.setTimeout(() => syncMemory(turn).catch(() => {}), 9000);
  marinara.setTimeout(() => syncMemory(turn).catch(() => {}), 40000);
}

/* ───────────── 잔액 자동 확인 ───────────── */

let balanceTimer = 0;
function balanceSoon() {
  if (balanceTimer) return;
  balanceTimer = marinara.setTimeout(() => {
    balanceTimer = 0;
    refreshBalances(false).catch(() => {});
  }, 20000);
}

// 마리나라가 잔액을 대신 확인해 주는 묶음(딥시크·오픈라우터·나노GPT·LinkAPI 등)이면 그걸 쓴다.
async function marinaraBalance(account, force) {
  if (!(account.groups || []).length) return null;
  const groups = await marinaraGroups();
  const group = groups.find((g) => account.groups.includes(g.id) && g.balanceSource);
  if (!group) return null;
  const answer = await api(`/api/connection-accounts/${encodeURIComponent(group.id)}/balance${force ? "?refresh=true" : ""}`);
  const b = answer?.balance;
  if (!b) throw Error("마리나라의 잔액 확인이 꺼져 있어요. 마리나라 연결(Connections) 화면에서 「Prices, plan badges and balances」를 켜 주세요");
  if (b.left === null || b.left === undefined) throw Error("이 키는 한도가 없어서 남은 금액을 알 수 없어요");
  const unit = String(b.unit || "USD").toUpperCase();
  return { balance: Number(b.left) || 0, currency: unit === "CNY" ? "CNY" : unit === "KRW" ? "KRW" : "USD", via: group.name || "마리나라", granted: Number(b.granted) || null };
}

async function fetchBalance(account, force = false) {
  const viaMarinara = await marinaraBalance(account, force).catch((error) => {
    if (account.key) return null; // 내 키가 있으면 직접 묻기로 넘어간다
    throw error;
  });
  if (viaMarinara) return viaMarinara;
  const key = String(account.key || "").trim();
  if (!key && account.type !== "copilot") throw Error("마리나라 연결 묶음이나 API 키가 있어야 잔액을 확인할 수 있어요");
  const bearer = { Authorization: `Bearer ${key}` };
  if (account.type === "deepseek") {
    const r = await ownFetch("https://api.deepseek.com/user/balance", { headers: { ...bearer, Accept: "application/json" } });
    if (!r.ok) throw Error(`딥시크 ${r.status}`);
    const j = await r.json();
    const infos = Array.isArray(j?.balance_infos) ? j.balance_infos : [];
    const info = infos.find((i) => i.currency === "USD") || infos[0];
    if (!info) throw Error("잔액 정보가 없어요");
    return { balance: Number(info.total_balance) || 0, currency: info.currency === "CNY" ? "CNY" : "USD" };
  }
  if (account.type === "openrouter") {
    const r = await ownFetch("https://openrouter.ai/api/v1/credits", { headers: bearer });
    if (!r.ok) throw Error(r.status === 401 || r.status === 403 ? "관리용 키(Management key)가 필요해요" : `오픈라우터 ${r.status}`);
    const j = await r.json();
    const d = j?.data || j;
    return { balance: (Number(d.total_credits) || 0) - (Number(d.total_usage) || 0), currency: "USD" };
  }
  if (account.type === "nanogpt") {
    const r = await ownFetch("https://nano-gpt.com/api/check-balance", { method: "POST", headers: { "x-api-key": key } });
    if (!r.ok) throw Error(`나노GPT ${r.status}`);
    const j = await r.json();
    return { balance: Number(j?.usd_balance) || 0, currency: "USD" };
  }
  if (account.type === "newapi") {
    // New API 계열: 오픈AI 예전 방식의 사용량 창구를 그대로 지원한다.
    const base = String(account.baseUrl || "").replace(/\/+$/, "").replace(/\/v1$/, "");
    if (!base) throw Error("사이트 주소가 없어요");
    const sub = await ownFetch(`${base}/v1/dashboard/billing/subscription`, { headers: bearer });
    if (!sub.ok) throw Error(`잔액 창구 ${sub.status}`);
    const sj = await sub.json();
    const limit = Number(sj?.hard_limit_usd ?? sj?.system_hard_limit_usd);
    if (!Number.isFinite(limit)) throw Error("잔액 정보가 없어요");
    const end = new Date();
    const start = new Date(end.getTime() - 99 * 86400000);
    const fmt = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    let used = 0;
    try {
      const u = await ownFetch(`${base}/v1/dashboard/billing/usage?start_date=${fmt(start)}&end_date=${fmt(new Date(end.getTime() + 86400000))}`, { headers: bearer });
      if (u.ok) used = (Number((await u.json())?.total_usage) || 0) / 100;
    } catch {
      /* 사용량 없이 한도만 */
    }
    // 한도가 1억 달러처럼 크면 "무제한 키"라서 잔액이 아니다.
    if (limit > 1e7) throw Error("이 키는 한도가 없어서 잔액을 알 수 없어요");
    return { balance: Math.max(0, limit - used), currency: "USD" };
  }
  if (account.type === "copilot") return fetchCopilot(account);
  throw Error("자동 확인을 지원하지 않아요");
}

async function fetchCopilot(account) {
  const user = String(account.copilot?.user || "").trim();
  if (!user) throw Error("깃허브 아이디가 없어요");
  const now = new Date();
  const url = (extra = "") => `https://api.github.com/users/${encodeURIComponent(user)}/settings/billing/premium_request/usage?year=${now.getUTCFullYear()}&month=${now.getUTCMonth() + 1}${extra}`;
  const headers = { Authorization: `Bearer ${String(account.key || "").trim()}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  const r = await ownFetch(url(), { headers });
  if (!r.ok) throw Error(r.status === 403 || r.status === 401 ? "토큰 권한(Plan 읽기)을 확인해 주세요" : `깃허브 ${r.status}`);
  const j = await r.json();
  const items = (Array.isArray(j?.usageItems) ? j.usageItems : []).filter((i) => /copilot/i.test(`${i.product} ${i.sku}`));
  const used = items.reduce((n, i) => n + (Number(i.grossQuantity) || 0), 0);
  const models = {};
  for (const i of items) models[i.model || "기타"] = (models[i.model || "기타"] || 0) + (Number(i.grossQuantity) || 0);
  // 최근 7일 하루치는 한 번에 하나씩 묻는다(오늘만 매번 새로).
  const daily = account.copilotDays || {};
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const k = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    if (daily[k] !== undefined && i > 0) continue;
    try {
      const dr = await ownFetch(
        `https://api.github.com/users/${encodeURIComponent(user)}/settings/billing/premium_request/usage?year=${d.getUTCFullYear()}&month=${d.getUTCMonth() + 1}&day=${d.getUTCDate()}`,
        { headers },
      );
      if (dr.ok) {
        const dj = await dr.json();
        daily[k] = (dj?.usageItems || []).filter((x) => /copilot/i.test(`${x.product} ${x.sku}`)).reduce((n, x) => n + (Number(x.grossQuantity) || 0), 0);
      }
    } catch {
      /* 그날은 건너뛴다 */
    }
  }
  const keys = Object.keys(daily).sort().slice(-14);
  account.copilotDays = Object.fromEntries(keys.map((k) => [k, daily[k]]));
  return { balance: Math.max(0, (Number(account.copilot?.allowance) || 0) - used), used, models, currency: "REQ" };
}

let refreshing = false;
// 딥시크는 계정이 위안(중국 플랫폼)인지 달러(해외 플랫폼)인지에 따라 단가표 숫자가 다르다.
// 잔액이 어느 통화로 오는지 보고, 손대지 않은 기본 단가표라면 맞는 쪽으로 바꾸고 지난 기록을 다시 계산한 뒤 알려 준다.
function isDefaultDeepseekRow(row, unit) {
  return deepseekPrices(unit).find((d) => d.label === row.label && d.in === Number(row.in) && d.cache === Number(row.cache) && d.out === Number(row.out));
}
function syncDeepseekUnit(account, billed) {
  if (account.type !== "deepseek" || (billed !== "CNY" && billed !== "USD")) return;
  if (account.priceUnit === billed) return;
  const have = account.priceUnit || "USD"; // priceUnit이 없던 예전 계정은 달러 단가표
  const defaults = (account.prices || []).filter((r) => isDefaultDeepseekRow(r, have));
  const untouched = deepseekPrices(have).every((d) => defaults.some((r) => r.label === d.label));
  if (!untouched) {
    account.priceUnit ||= "USD"; // 직접 고친 단가표는 건드리지 않는다
    markDirty("cfg");
    return;
  }
  const keep = (account.prices || []).filter((r) => !isDefaultDeepseekRow(r, have) && !(r.auto && !r.fromSite)); // 직접 적은 줄은 남기고, 자동으로 받은 달러 줄은 뺀다
  account.prices = [...deepseekPrices(billed), ...keep];
  account.priceUnit = billed;
  repriceAccount(account.id, true);
  markDirty("cfg");
  showToast(`${account.name} 단가표를 ${billed === "CNY" ? "위안" : "달러"} 기준으로 맞췄어요`, `딥시크 공식 ${billed === "CNY" ? "중국(위안)" : "해외(달러)"} 가격표로 바꾸고 지난 기록도 다시 계산했어요.`);
}

// 마리나라가 읽어 오는 잔액 통화에 계좌 통화를 맞춘다(입력 칸의 $/¥/원 표시와 남은 비율 계산이 같은 단위가 되도록).
function syncAccountCurrency(account, result) {
  if (!["USD", "CNY", "KRW"].includes(result.currency)) return;
  if (account.currency !== result.currency) account.currency = result.currency;
  syncDeepseekUnit(account, result.currency);
}

// 선불 충전 사이트(LinkAPI 등)는 키에 한도가 없어서 잔액을 읽을 수 없다. 오류만 띄우지 않고
// 「직접 적은 잔액에서 쓴 만큼 빼기」로 바꿔서 잔액이 계속 보이게 한다.
function switchToWalletManual(account) {
  if (account.mode !== "auto") return;
  account.mode = "manual";
  if (usesSitePricing(account) && siteRateModeOf(account) === "cny") account.currency = "CNY";
  account.auto = null;
  markDirty("cfg");
  showToast(`${account.name} 잔액은 직접 적는 방식으로 바꿨어요`, "이 키는 한도가 없어서(선불 충전) 잔액을 읽을 수 없어요. 「잔액 수정」에 지금 남은 금액을 적으면 쓴 만큼 빼서 보여 줘요.");
}

async function refreshBalances(force) {
  if (refreshing || !state.cfg?.setup) return;
  refreshing = true;
  try {
    for (const account of state.cfg.accounts) {
      if (account.mode !== "auto" || (!account.key && !(account.groups || []).length)) continue;
      if (!force && account.auto?.at && Date.now() - account.auto.at < 2 * 60000) continue;
      try {
        const result = normalizeSiteBalance(account, await fetchBalance(account, force));
        if (result.granted && !account.start) account.start = result.granted;
        account.auto = { ...result, at: Date.now(), error: "" };
        syncAccountCurrency(account, result);
      } catch (error) {
        const message = String(error?.message || error);
        if (/한도가 없어서/.test(message) && account.type !== "copilot") {
          switchToWalletManual(account);
          continue;
        }
        account.auto = { ...(account.auto || {}), at: Date.now(), error: /Failed to fetch|NetworkError|Load failed/i.test(message) ? "사이트가 브라우저에서 잔액 묻는 걸 막아 뒀어요" : message };
      }
      checkAlerts(account.id);
    }
    markDirty("cfg");
    notifyChange();
  } finally {
    refreshing = false;
  }
}

/* ───────────── 잔액 계산 ───────────── */

function entriesFor(acctId) {
  return acctId ? state.log.filter((e) => e[E.acct] === acctId) : state.log;
}

// 직접 적는 계좌: 마지막으로 적은 잔액에서, 그 뒤에 쓴 돈을 뺀다.
function balanceOf(account) {
  if (!account) return null;
  if (account.mode === "auto") {
    if (!account.auto || account.auto.balance === undefined) return null;
    return { amount: account.auto.balance, currency: account.auto.currency || account.currency, at: account.auto.at, auto: true, error: account.auto.error };
  }
  if (isPool(account)) return poolBalance(account);
  if (!account.anchor) return null;
  let spent = 0;
  for (const e of state.log) {
    if (e[E.acct] !== account.id || e[E.t] <= account.anchor.at || e[E.usd] < 0) continue;
    spent += krwToAccount(e[E.krw], account);
  }
  return { amount: account.anchor.amount - spent, currency: account.currency, at: Date.now(), auto: false };
}

const toKrw = (amount, currency) => (currency === "USD" ? amount * state.cfg.fx.usd : currency === "CNY" ? amount * state.cfg.fx.cny : amount);

function spentKrw(acctId, from, to) {
  let sum = 0;
  for (const e of state.log) {
    if (e[E.t] < from || e[E.t] >= to || e[E.usd] < 0) continue;
    if (acctId && e[E.acct] !== acctId) continue;
    sum += e[E.krw];
  }
  // 줄여 둔 오래된 날짜도 더한다
  for (const [day, bucket] of Object.entries(state.days)) {
    const t = dayStart(day);
    if (t < from || t >= to) continue;
    for (const [id, row] of Object.entries(bucket)) if (!acctId || id === acctId) sum += row[0];
  }
  return sum;
}

// 하루 평균(최근 7일)으로 언제 바닥나는지
function burnInfo(account) {
  const bal = balanceOf(account);
  if (!bal) return null;
  const week = spentKrw(account.id, Date.now() - 7 * 86400000, Date.now() + 1);
  const perDay = week / 7;
  const balKrw = toKrw(bal.amount, bal.currency);
  const days = perDay > 0 ? balKrw / perDay : null;
  return { perDay, days, empty: days !== null ? Date.now() + days * 86400000 : null, balKrw };
}

/* ───────────── 알림 ───────────── */

function checkAlerts(acctId) {
  const account = acctById(acctId);
  if (!account || !state.cfg.alertPct || account.type === "copilot") return;
  const bal = balanceOf(account);
  const start = isPool(account) ? poolStart(account) : Number(account.start) || 0;
  if (!bal || start <= 0) return;
  const pct = (bal.amount / start) * 100;
  const stamp = `${account.id}:${state.cfg.alertPct}:${start}`;
  if (pct > state.cfg.alertPct) {
    if (state.cfg.alerted[stamp]) {
      delete state.cfg.alerted[stamp];
      markDirty("cfg");
    }
    return;
  }
  if (state.cfg.alerted[stamp]) return;
  state.cfg.alerted[stamp] = Date.now();
  markDirty("cfg");
  const burn = burnInfo(account);
  showToast(
    `${account.name} 잔액이 ${Math.max(0, Math.round(pct))}% 남았어요`,
    `${money(bal.amount, bal.currency)} 남았어요.${burn?.empty ? ` 지금 속도면 ${dateText(burn.empty)}쯤 다 써요.` : ""}`,
  );
}
/* ───────────── 화면 공통 ───────────── */

function currentChatId() {
  const node = document.querySelector("[data-chat-id]");
  return node?.dataset?.chatId || lastTurn?.chatId || null;
}

const ui = { open: false, acct: "all", tab: "ledger", month: monthKey(), day: null, pages: 1, root: null, sheet: null };

function chatName(id) {
  if (!id) return "채팅방";
  return state.chats[id] || "채팅방";
}

function kindOf(e) {
  return KIND[e[E.kind]] ? e[E.kind] : "chat";
}

function accountBadge(account, size = 38) {
  const type = TYPES[account?.type] || TYPES.newapi;
  return h("span.akb-logo", { style: { background: type.color, width: `${size}px`, height: `${size}px` } }, account?.type === "newapi" ? (account.name || "+").slice(0, 1).toUpperCase() : type.mark);
}

function showToast(title, text) {
  const node = h("div.akb-toast", { role: "status" }, h("span.akb-toast-ic", null, icon("wallet", 18)), h("span", null, h("b", null, title), h("small", null, text)));
  document.body.append(node);
  requestAnimationFrame(() => node.classList.add("is-in"));
  const close = () => {
    node.classList.remove("is-in");
    marinara.setTimeout(() => node.remove(), 300);
  };
  node.addEventListener("click", close);
  marinara.setTimeout(close, 9000);
}

function tokensText(e) {
  return `${num(e[E.inp])} → ${num(e[E.out])} 토큰`;
}

// 별명 대신 실제로 호출된 모델 이름 그대로 (앞의 "models/"만 뗀다)
function shortModel(model) {
  return String(model || "").trim().replace(/^models\//, "") || "모델 모름";
}

/* ───────────── 가계부 창 ───────────── */

function openLedger(acct) {
  if (acct) ui.acct = acct;
  if (!state.cfg.setup) ui.tab = "onboard";
  else if (ui.tab === "onboard") ui.tab = "ledger";
  ui.open = true;
  renderPanel();
  refreshFx(false).then((changed) => changed && notifyChange());
  refreshBalances(false).catch(() => {});
  loadOpenRouterModels().catch(() => {});
  syncMemory(null).catch(() => {});
}

function closeLedger() {
  ui.open = false;
  ui.root?.remove();
  ui.root = null;
  ui.sheet?.remove();
  ui.sheet = null;
}

// 뒤에서 일어난 변화(기록·가격·잔액)로 다시 그릴 때는 모아서 한 번만, 스크롤·입력 중이면 끝날 때까지 기다린다.
let softTimer = null;
function softRender(delay = 250) {
  if (!ui.open) return;
  if (softTimer) clearTimeout(softTimer);
  softTimer = setTimeout(() => {
    softTimer = null;
    if (!ui.open) return;
    const busy = Date.now() - (ui.scrollAt || 0) < 1500 || document.activeElement?.closest?.(".akb-panel input, .akb-panel textarea, .akb-panel select") || ui.sheet;
    if (busy) return softRender(800);
    renderPanel();
  }, delay);
}

function renderPanel() {
  if (!ui.open) return;
  if (softTimer) (clearTimeout(softTimer), (softTimer = null));
  // 같은 화면을 다시 그릴 때는 보던 자리 그대로
  const view = `${ui.tab}|${ui.acct}`;
  const liveBody = ui.root?.querySelector(".akb-body");
  const scroll = ui.view === view ? (liveBody ? liveBody.scrollTop : ui.scrollY || 0) : 0;
  ui.view = view;
  const panel = h("section.akb-panel", { role: "dialog", "aria-label": "API 가계부" });
  if (ui.tab === "onboard") panel.append(onboardView());
  else {
    panel.append(panelHead(), accountTabs());
    const body = h("div.akb-body");
    const account = ui.acct === "all" ? null : acctById(ui.acct);
    if (account?.type === "copilot") body.append(copilotHero(account));
    else body.append(account ? accountHero(account) : allHero());
    body.append(segTabs());
    const content = h("div.akb-content");
    if (ui.tab === "cal") content.append(account?.type === "copilot" ? copilotCalendar(account) : calendarView(account));
    else if (ui.tab === "settings") content.append(account ? accountSettings(account) : commonSettings());
    else content.append(account?.type === "copilot" ? copilotLedger(account) : ledgerView(account));
    body.append(content);
    panel.append(body);
    body.addEventListener(
      "scroll",
      () => {
        ui.scrollY = body.scrollTop;
        ui.scrollAt = Date.now();
      },
      { passive: true },
    );
  }
  const root = h("div.akb-overlay", { onClick: (event) => event.target === root && closeLedger() }, panel);
  if (ui.root) ui.root.replaceWith(root);
  else document.body.append(root);
  ui.root = root;
  const body = root.querySelector(".akb-body");
  if (body && scroll) {
    body.scrollTop = scroll; // 붙인 바로 그 자리에서 맞춘다 (한 프레임 늦게 맞추면 연달아 그릴 때 맨 위로 튄다)
    ui.scrollY = body.scrollTop;
  }
}

function panelHead() {
  return h(
    "header.akb-head",
    null,
    h("h2", null, "API 가계부"),
    h("button.akb-x", { type: "button", "aria-label": "닫기", onClick: closeLedger }, icon("x", 16)),
  );
}

function accountTabs() {
  const wrap = h("div.akb-acctabs", { role: "tablist" });
  const tab = (id, label, color) =>
    h(
      "button.akb-acctab" + (ui.acct === id ? ".is-on" : ""),
      {
        type: "button",
        role: "tab",
        "aria-selected": String(ui.acct === id),
        onClick: () => {
          ui.acct = id;
          if (ui.tab === "settings" || ui.tab === "cal" || ui.tab === "ledger") ui.pages = 1;
          renderPanel();
        },
      },
      color ? h("span.akb-dot", { style: { background: color } }) : null,
      label,
    );
  wrap.append(tab("all", "전체"));
  for (const account of state.cfg.accounts) wrap.append(tab(account.id, account.name, TYPES[account.type]?.color));
  wrap.append(
    h("button.akb-acctab.is-add", { type: "button", onClick: () => openAccountSheet(null) }, icon("plus", 14), "계좌"),
  );
  return wrap;
}

function segTabs() {
  const seg = h("div.akb-seg", { role: "tablist" });
  for (const [id, label] of [
    ["ledger", "가계부"],
    ["cal", "달력"],
    ["settings", "설정"],
  ]) {
    seg.append(
      h(
        "button" + (ui.tab === id ? ".is-on" : ""),
        {
          type: "button",
          role: "tab",
          "aria-selected": String(ui.tab === id),
          onClick: () => {
            ui.tab = id;
            renderPanel();
          },
        },
        label,
      ),
    );
  }
  return seg;
}

/* ───── 잔액 머리 ───── */

function allHero() {
  const from = dayStart(`${monthKey()}-01`);
  const month = spentKrw(null, from, Date.now() + 1);
  const hero = h("div.akb-hero");
  hero.append(h("p.akb-k", null, "이번 달 모든 계좌에서 나간 돈"), h("div.akb-amount", null, showCny() ? disp(month) : [num(month), h("span", null, "원")]), h("p.akb-sub", null, dispSub(month)));
  const list = h("div.akb-wlist");
  for (const account of state.cfg.accounts) {
    const bal = account.type === "copilot" ? null : balanceOf(account);
    let sub;
    if (account.type === "copilot") sub = account.auto?.error ? h("small.akb-bad", null, account.auto.error) : h("small", null, account.auto?.at ? `요청 횟수, ${agoText(account.auto.at)} 확인` : "확인 전");
    else if (account.mode === "auto") sub = account.auto?.error ? h("small.akb-bad", null, account.auto.error) : h("small.akb-good", null, `잔액 자동 확인, ${agoText(account.auto?.at)}`);
    else sub = h("small", null, account.anchor ? `직접 적은 잔액에서 계산, ${dateText(account.anchor.at)} 수정` : "잔액을 아직 안 적었어요");
    const monthSpent = spentKrw(account.id, from, Date.now() + 1);
    let right;
    if (account.type === "copilot") right = h("span.akb-r", null, h("b", null, account.auto ? `${num(account.auto.balance)}번` : "—"), h("small", null, "남은 요청"));
    else
      right = h(
        "span.akb-r",
        null,
        h("b", null, bal ? money(bal.amount, bal.currency) : "—"),
        h("small", null, `${bal && bal.currency !== "KRW" ? `약 ${won(toKrw(bal.amount, bal.currency))}, ` : ""}이번 달 ${disp(monthSpent)}`),
      );
    list.append(
      h("button.akb-wl", { type: "button", onClick: () => openLedger(account.id) }, accountBadge(account), h("span.akb-wl-t", null, h("b", null, account.name), sub), right),
    );
  }
  if (!state.cfg.accounts.length) list.append(h("p.akb-empty", null, "계좌가 없어요. 위의 「+ 계좌」로 추가해 주세요."));
  hero.append(list);
  return hero;
}

function accountHero(account) {
  const hero = h("div.akb-hero");
  const bal = balanceOf(account);
  const top = h("div.akb-hero-top");
  if (account.mode === "auto") {
    const a = account.auto;
    top.append(
      h("span.akb-synced" + (a?.error ? ".is-bad" : ""), null, h("i"), a?.error ? "확인 못 함" : `${agoText(a?.at)} 확인`),
      h("button.akb-linkbtn", { type: "button", onClick: () => refreshBalances(true).then(renderPanel) }, icon("refresh", 14), "다시 확인"),
    );
  } else if (isPool(account)) {
    top.append(h("span.akb-pooltag", null, `크레딧 ${account.credits.length}개 · ${SPLIT_LABEL[splitMode(account)]}${splitMode(account) === "monitor" ? "로" : "으로"} 나눔`));
  } else {
    top.append(h("button.akb-btn", { type: "button", onClick: () => openFixSheet(account) }, icon("pen", 15), "잔액 수정"));
  }
  hero.append(top);
  if (!bal) {
    hero.append(
      h("div.akb-amount.is-empty", null, "—"),
      h("p.akb-sub", null, account.mode === "auto" ? (account.auto?.error ? account.auto.error : account.key ? "아직 확인하지 못했어요" : "설정에서 API 키를 넣어 주세요") : isPool(account) ? "크레딧마다 「수정」으로 지금 남은 금액을 적어 주세요" : "「잔액 수정」으로 지금 남은 금액을 적어 주세요"),
    );
    if (isPool(account)) hero.append(creditCards(account));
    return hero;
  }
  const cur = bal.currency;
  const amountNode = cur === "KRW" ? h("div.akb-amount", null, num(bal.amount), h("span", null, "원")) : h("div.akb-amount", null, money(bal.amount, cur));
  if (isPool(account)) {
    hero.append(amountNode, h("p.akb-sub", null, poolSub(account, bal)), burnChart(account, bal), ...[gapNotice(account)].filter(Boolean), creditCards(account));
    return hero;
  }
  const start = Number(account.start) || 0;
  const parts = [];
  if (cur !== "KRW") parts.push(`약 ${won(toKrw(bal.amount, cur))}`);
  else parts.push(usd(bal.amount / state.cfg.fx.usd));
  if (start > 0) parts.push(`처음 ${money(start, cur)} 중 ${Math.max(0, Math.round((bal.amount / start) * 100))}% 남았어요`);
  if (account.mode === "auto" && account.auto?.error) parts.push(`마지막 확인 실패: ${account.auto.error}`);
  hero.append(amountNode, h("p.akb-sub", null, parts.join(", ")));
  hero.append(burnChart(account, bal));
  const gap = gapNotice(account);
  if (gap) hero.append(gap);
  return hero;
}

// 잔액이 줄어든 모습(실선)과 지금 속도로 쓰면 바닥나는 날(점선), 만료일(빨간 줄)
function burnChart(account, bal) {
  const now = Date.now();
  const poolAnchor = isPool(account) ? Math.min(...account.credits.map((c) => c.anchor?.at || Infinity)) : null;
  const startT = Math.max(now - 30 * 86400000, Math.min(...[isPool(account) ? (Number.isFinite(poolAnchor) ? poolAnchor : null) : account.anchor?.at, account.created, ...entriesFor(account.id).slice(0, 1).map((e) => e[E.t])].filter(Boolean), now - 7 * 86400000));
  const burn = burnInfo(account);
  // 크레딧이 여러 개면 마지막 크레딧이 끝나는 날
  const lastPool = isPool(account) ? Math.max(...account.credits.map((c) => (c.expiry ? expiryEnd(c) : 0))) : 0;
  const expiryT = isPool(account) ? (lastPool > 0 ? lastPool : null) : account.expiry ? new Date(`${account.expiry}T23:59:59`).getTime() : null;
  const emptyT = burn?.empty && burn.empty < now + 400 * 86400000 ? burn.empty : null;
  const endT = Math.max(now + 3 * 86400000, emptyT ? Math.min(emptyT, now + 120 * 86400000) : 0, expiryT && expiryT < now + 400 * 86400000 ? expiryT : 0);
  const steps = 24;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = startT + ((now - startT) * i) / steps;
    const later = krwToAccount(spentKrw(account.id, t, now + 1), account);
    pts.push([t, bal.amount + later]);
  }
  const top = Math.max(...pts.map((p) => p[1]), Number(account.start) || 0, 1);
  const W = 700;
  const H = 110;
  const x = (t) => ((t - startT) / (endT - startT)) * W;
  const y = (v) => H - 4 - (clamp(v, 0, top) / top) * (H - 10);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(" ");
  const area = `${line} L${x(now).toFixed(1)} ${H} L${x(startT).toFixed(1)} ${H}Z`;
  const projEnd = emptyT ? Math.min(emptyT, endT) : endT;
  const projVal = emptyT ? (projEnd >= emptyT ? 0 : bal.amount * (1 - (projEnd - now) / (emptyT - now))) : bal.amount;
  const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="akbFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--akb-pen)" stop-opacity=".14"/><stop offset="1" stop-color="var(--akb-pen)" stop-opacity="0"/></linearGradient></defs>
    <line x1="0" y1="${H - 1}" x2="${W}" y2="${H - 1}" stroke="var(--akb-hair)" vector-effect="non-scaling-stroke"/>
    <path d="${area}" fill="url(#akbFill)"/>
    <path d="${line}" fill="none" stroke="var(--akb-pen)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <path d="M${x(now).toFixed(1)} ${y(bal.amount).toFixed(1)} L${x(projEnd).toFixed(1)} ${y(projVal).toFixed(1)}" fill="none" stroke="var(--akb-pen)" stroke-width="1.6" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/>
    ${expiryT && expiryT <= endT ? `<line x1="${x(expiryT).toFixed(1)}" y1="0" x2="${x(expiryT).toFixed(1)}" y2="${H}" stroke="var(--akb-warn)" stroke-width="1.6" vector-effect="non-scaling-stroke"/>` : ""}
  </svg>`;
  const wrap = h("div.akb-burn");
  wrap.innerHTML = svg;
  wrap.append(h("i.akb-now", { style: { left: `${(x(now) / W) * 100}%`, top: `${y(bal.amount) - 5}px` } }));
  const foot = h("div.akb-burn-foot");
  const nowPct = (x(now) / W) * 100;
  if (nowPct > 24) foot.append(h("span", { style: { left: "0" } }, dateText(startT)));
  foot.append(h("span", { style: { left: `${nowPct}%`, transform: nowPct > 8 ? "translateX(-50%)" : "none" } }, "오늘"));
  if (expiryT && expiryT <= endT) foot.append(h("span", { style: { right: "0" } }, `${dateText(expiryT)} 만료`));
  wrap.append(foot);
  let note;
  if (emptyT) {
    const daysLeft = Math.max(0, Math.round((emptyT - now) / 86400000));
    note = `지금 속도면 ${dateText(emptyT)}쯤 다 써요 (${daysLeft}일).`;
    if (expiryT) {
      const gap = Math.round((expiryT - emptyT) / 86400000);
      note += gap > 0 ? ` 만료보다 ${gap}일 빨라요.` : ` 이 속도면 만료일(${dateText(expiryT)})까지 다 못 쓰고 약 ${Math.abs(gap)}일 치가 남아요.`;
    }
  } else note = "최근 7일 동안 쓴 돈이 없어서 언제 바닥날지 아직 몰라요.";
  if (expiryT && expiryT > now) note += ` 만료까지 D-${Math.ceil((expiryT - now) / 86400000)}.`;
  wrap.append(h("p.akb-burn-note", null, note));
  return wrap;
}

/* ───── 가계부 탭 ───── */

function monthRange(key = monthKey()) {
  const from = dayStart(`${key}-01`);
  const [y, m] = key.split("-").map(Number);
  return [from, new Date(y, m, 1).getTime()];
}

function statsRow(acctId) {
  const today = dayStart(dayKey());
  const [from] = monthRange();
  const todayEntries = state.log.filter((e) => e[E.t] >= today && (!acctId || e[E.acct] === acctId));
  const monthEntries = state.log.filter((e) => e[E.t] >= from && (!acctId || e[E.acct] === acctId));
  const saved = monthEntries.reduce((n, e) => n + savedKrw(e), 0);
  const todayKrw = spentKrw(acctId, today, Date.now() + 1);
  const monthKrw = spentKrw(acctId, from, Date.now() + 1);
  return h(
    "div.akb-stats",
    null,
    h("div", null, h("p", null, "오늘"), h("strong", null, disp(todayKrw)), h("small", null, `${dispSub(todayKrw)}, ${todayEntries.length}번 호출`)),
    h("div", null, h("p", null, "이번 달"), h("strong", null, disp(monthKrw)), h("small", null, dispSub(monthKrw))),
    h("div", null, h("p", null, "캐시로 아낀 돈"), h("strong.akb-green", null, disp(saved)), h("small", null, "이번 달")),
  );
}

function budgetBar(acctId) {
  const limit = Number(state.cfg.budget.month) || 0;
  if (!limit || acctId) return null;
  const [from, to] = monthRange();
  const spent = spentKrw(null, from, Date.now() + 1);
  const daysPassed = Math.max(1, (Date.now() - from) / 86400000);
  const rest = Math.max(0, (to - Date.now()) / 86400000);
  const projected = (spent / daysPassed) * rest;
  const m = new Date().getMonth() + 1;
  return h(
    "div.akb-budget",
    null,
    h("div.akb-budget-top", null, h("span", null, `${m}월 한도 ${won(limit)}`), h("span", null, h("b", null, won(spent)), spent > limit ? ` 썼어요, ${won(spent - limit)} 넘었어요` : ` 썼어요, ${won(limit - spent)} 남음`)),
    h(
      "div.akb-budget-bar" + (spent > limit ? ".is-over" : ""),
      null,
      h("i", { style: { width: `${clamp((spent / limit) * 100, 0, 100)}%` } }),
      h("u", { style: { width: `${clamp((projected / limit) * 100, 0, 100 - clamp((spent / limit) * 100, 0, 100))}%` } }),
    ),
    h("p.akb-hint", null, "빗금은 지금 속도로 이달 말까지 더 쓸 돈이에요"),
  );
}

function kindSplit(acctId) {
  const [from] = monthRange();
  const sums = {};
  let total = 0;
  for (const e of state.log) {
    if (e[E.t] < from || e[E.usd] < 0 || (acctId && e[E.acct] !== acctId)) continue;
    sums[kindOf(e)] = (sums[kindOf(e)] || 0) + e[E.krw];
    total += e[E.krw];
  }
  if (total <= 0) return null;
  const bar = h("div.akb-split-bar");
  const keys = h("div.akb-split-keys");
  for (const [kind, meta] of Object.entries(KIND)) {
    if (!sums[kind]) continue;
    const pct = (sums[kind] / total) * 100;
    bar.append(h("i", { style: { width: `${pct}%`, background: meta.color } }));
    keys.append(h("span", null, h("i", { style: { background: meta.color } }), `${kind === "chat" ? "채팅 답장" : meta.label} ${Math.round(pct)}%`));
  }
  return h("div.akb-split", null, bar, keys);
}

function chatRanking(acctId) {
  const [from] = monthRange();
  const sums = new Map();
  for (const e of state.log) {
    if (e[E.t] < from || !e[E.chat] || e[E.usd] < 0 || (acctId && e[E.acct] !== acctId)) continue;
    sums.set(e[E.chat], (sums.get(e[E.chat]) || 0) + e[E.krw]);
  }
  const rows = [...sums.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  if (!rows.length) return null;
  const max = rows[0][1] || 1;
  const box = h("div.akb-rank", null, h("p.akb-sec-h", null, h("b", null, "이번 달 채팅방 순위")));
  rows.forEach(([chat, krw], i) => {
    box.append(h("div.akb-rank-row", null, h("span.akb-rank-n", null, String(i + 1)), h("span.akb-rank-name", null, chatName(chat)), h("span.akb-rank-bar", null, h("i", { style: { width: `${(krw / max) * 100}%` } })), h("b", null, disp(krw))));
  });
  return box;
}

function entryRow(e) {
  const kind = kindOf(e);
  const meta = KIND[kind];
  const account = acctById(e[E.acct]);
  let title = e[E.label] || meta.label;
  if (kind === "chat") title = chatName(e[E.chat]);
  const sub = [];
  if (kind !== "memory" && kind !== "chat" && e[E.label]) sub.push(meta.label);
  sub.push(`${shortModel(e[E.model])} ${tokensText(e)}${tierNote(e)}`);
  const parts = [h("span", null, sub.join(", "))];
  if (kind === "chat" && e[E.inp] > 2000) {
    if (e[E.cache] > 0) parts.push(h("span.akb-hit", null, `, 캐시 ${num(e[E.cache])}`));
    else if (account && priceFor(account, e[E.model], e[E.t])?.cache !== undefined) parts.push(h("span.akb-miss", null, `, ${MISS_WORD}`));
  }
  if (!account) parts.push(h("span.akb-miss", null, ", 계좌 없음"));
  else if (e[E.usd] < 0) parts.push(h("span.akb-miss", null, ", 단가 없음"));
  const clickable = kind === "chat" && e[E.msg];
  const row = h(
    clickable ? "button.akb-row.is-click" : "div.akb-row",
    clickable ? { type: "button", onClick: () => openReceipt(e[E.msg], e[E.chat]) } : null,
    h("span.akb-rowic", { style: { color: meta.color, background: `color-mix(in srgb, ${meta.color} 12%, white)` } }, icon(meta.icon, 17)),
    h("span.akb-row-t", null, h("b", null, title), h("small", null, timeText(e[E.t]), " · ", ...parts)),
    h("span.akb-row-m", null, h("b", null, e[E.usd] < 0 ? "—" : disp(e[E.krw])), h("small", null, e[E.usd] < 0 ? "" : showCny() ? won(e[E.krw]) : usd(e[E.usd]))),
  );
  return row;
}

// 한 턴 = 한 줄. 누르면 그 답장의 영수증.
function turnTags(g) {
  const count = (kind) => g.entries.filter((e) => kindOf(e) === kind);
  const tags = [h("span.akb-tag.is-chat", null, "답장")];
  if (count("art").length) tags.push(h("span.akb-tag.is-art", null, "삽화"));
  const agents = count("agent").reduce((n, e) => n + Math.max(1, String(e[E.label] || "").split(", ").filter(Boolean).length), 0);
  if (agents) tags.push(h("span.akb-tag.is-agent", null, `에이전트 ${agents}개`));
  const mems = count("memory");
  if (mems.length) tags.push(h("span.akb-tag.is-memory", null, `기억서재 ${mems.reduce((n, e) => n + (e[E.x]?.calls || 1), 0)}번`));
  const tiered = g.entries.find((e) => e[E.x]?.tier);
  if (tiered) tags.push(h("span.akb-tag.is-tier", null, TIER_LABEL[tiered[E.x].tier]));
  const exts = count("ext");
  if (exts.length) tags.push(h("span.akb-tag.is-ext", null, `다른 확장 ${exts.length}번`));
  return tags;
}

function amountCell(g) {
  const allUnpriced = g.unpriced && g.unpriced === g.entries.length;
  if (allUnpriced) {
    const e = g.entries.find((x) => x[E.usd] < 0);
    return h(
      "span.akb-row-m",
      null,
      h("b.akb-bad", null, "단가 없음"),
      h("button.akb-mini-link", { type: "button", onClick: (event) => (event.stopPropagation(), writePrice(e[E.acct], e[E.model])) }, "단가 적기"),
    );
  }
  const { level } = turnLevel(g);
  const dollars = g.entries.reduce((n, e) => n + (e[E.usd] > 0 ? e[E.usd] : 0), 0);
  return h(
    "span.akb-row-m",
    null,
    h("b", null, h("i.akb-lv", { style: { background: LEVEL_COLOR[level] } }), disp(g.krw)),
    g.unpriced ? h("small.akb-bad", null, "일부 단가 없음") : h("small", null, usd(dollars)),
  );
}

function turnRow(g) {
  const main = g.main;
  return h(
    "button.akb-row.is-click.is-turn",
    { type: "button", onClick: () => openReceipt(main[E.msg], main[E.chat], main[E.key]) },
    h("span.akb-rowic", { style: { color: KIND.chat.color, background: `color-mix(in srgb, ${KIND.chat.color} 12%, white)` } }, icon("chat", 17)),
    h("span.akb-row-t", null, h("b", null, chatName(g.chat)), h("small", null, `${timeText(main[E.t])} · ${shortModel(main[E.model])}`), h("span.akb-tags", null, ...turnTags(g))),
    amountCell(g),
  );
}

function looseRow(dayK, entries) {
  const open = ui.looseOpen?.has(dayK);
  const krw = entries.reduce((n, e) => n + (e[E.usd] < 0 ? 0 : e[E.krw]), 0);
  const unpriced = entries.some((e) => e[E.usd] < 0);
  const head = h(
    "button.akb-row.is-click.is-loose",
    {
      type: "button",
      "aria-expanded": open ? "true" : "false",
      onClick: () => {
        ui.looseOpen ||= new Set();
        if (open) ui.looseOpen.delete(dayK);
        else ui.looseOpen.add(dayK);
        renderPanel();
      },
    },
    h("span.akb-rowic.is-loose", null, icon("dots", 17)),
    h("span.akb-row-t", null, h("b", null, "답장 밖에서 쓴 돈"), h("small", null, `어느 답장에도 안 묶인 호출 · ${entries.length}번`)),
    h("span.akb-row-m", null, h("b", null, disp(krw)), unpriced ? h("small.akb-bad", null, "일부 단가 없음") : h("small", null, open ? "접기" : "펼치기")),
  );
  if (!open) return [head];
  return [head, h("div.akb-loose", null, ...entries.sort((a, b) => b[E.t] - a[E.t]).slice(0, 60).map(entryRow))];
}

function fixRow(fix) {
  const diff = fix.actual - fix.calc;
  const account = acctById(fix.acct);
  return h(
    "div.akb-row",
    null,
    h("span.akb-rowic.is-fix", null, icon("pen", 17)),
    h("span.akb-row-t", null, h("b", null, fix.name ? `${fix.name} 잔액 수정` : "잔액 수정"), h("small", null, `${timeText(fix.t)} · 계산 ${money(fix.calc, account?.currency)}, 실제 ${money(fix.actual, account?.currency)}`)),
    h("span.akb-row-m", null, h("b.akb-muted", null, `${diff >= 0 ? "+" : "−"}${money(Math.abs(diff), account?.currency)}`), h("small", null, account?.name || "")),
  );
}

function ledgerView(account) {
  const acctId = account?.id || null;
  const box = h("div.akb-ledger");
  box.append(statsRow(acctId));
  const budget = budgetBar(acctId);
  if (budget) box.append(budget);
  const split = kindSplit(acctId);
  if (split) box.append(split);
  const rank = chatRanking(acctId);
  if (rank) box.append(rank);

  const entries = state.log.filter((e) => !acctId || e[E.acct] === acctId);
  const fixes = state.fixes.filter((f) => !acctId || f.acct === acctId);
  const days = new Map();
  const add = (k, item) => {
    if (!days.has(k)) days.set(k, []);
    days.get(k).push(item);
  };
  const { groups, loose } = turnGroups(entries);
  for (const g of groups) add(dayKey(g.t), { t: g.t, node: () => turnRow(g), krw: g.krw });
  const looseByDay = new Map();
  for (const e of loose) {
    const k = dayKey(e[E.t]);
    if (!looseByDay.has(k)) looseByDay.set(k, []);
    looseByDay.get(k).push(e);
  }
  for (const [k, list] of looseByDay) add(k, { t: Math.max(...list.map((e) => e[E.t])), node: () => looseRow(k, list), krw: list.reduce((n, e) => n + (e[E.usd] < 0 ? 0 : e[E.krw]), 0) });
  for (const f of fixes) {
    const k = dayKey(f.t);
    if (!days.has(k)) days.set(k, []);
    days.get(k).push({ t: f.t, node: () => fixRow(f), krw: 0 });
  }
  const keys = [...days.keys()].sort().reverse();
  if (!keys.length) {
    box.append(h("p.akb-empty", null, "아직 기록이 없어요. 채팅을 하면 여기에 쌓여요."));
    return box;
  }
  const shown = keys.slice(0, ui.pages * 7);
  const todayKey = dayKey();
  const yesterday = dayKey(Date.now() - 86400000);
  for (const k of shown) {
    const items = days.get(k).sort((a, b) => b.t - a.t);
    const total = items.reduce((n, i) => n + i.krw, 0);
    const label = k === todayKey ? `오늘, ${dateText(dayStart(k))}` : k === yesterday ? `어제, ${dateText(dayStart(k))}` : dateText(dayStart(k), true);
    box.append(h("div.akb-day-h", null, h("span", null, label), h("span", null, disp(total))));
    const list = h("div.akb-rows");
    for (const item of items.slice(0, 80)) list.append(...[item.node()].flat());
    if (items.length > 80) list.append(h("p.akb-hint", null, `이 날 기록 ${items.length - 80}개 더 있음`));
    box.append(list);
  }
  if (keys.length > shown.length)
    box.append(
      h(
        "button.akb-more",
        {
          type: "button",
          onClick: () => {
            ui.pages += 1;
            renderPanel();
          },
        },
        "이전 기록 더 보기",
      ),
    );
  box.append(h("p.akb-foot", null, "채팅, 에이전트, 다른 확장, 기억서재의 토큰 수에 그때의 단가와 환율을 곱해 계산해요. 브라우저를 닫아 둔 동안 서버에서만 돈 호출은 빠질 수 있으니, 가끔 잔액 수정으로 맞춰 주세요."));
  return box;
}

/* ───── 달력 탭 ───── */

function dayTotals(acctId, key) {
  const [y, m] = key.split("-").map(Number);
  const count = new Date(y, m, 0).getDate();
  const out = [];
  for (let d = 1; d <= count; d++) {
    const k = `${key}-${pad2(d)}`;
    const from = dayStart(k);
    const to = from + 86400000;
    let krw = 0;
    let inp = 0;
    let cached = 0;
    for (const e of state.log) {
      if (e[E.t] < from || e[E.t] >= to || (acctId && e[E.acct] !== acctId)) continue;
      if (e[E.usd] >= 0) krw += e[E.krw];
      if (e[E.kind] === "chat") {
        inp += e[E.inp];
        cached += e[E.cache];
      }
    }
    for (const [id, row] of Object.entries(state.days[k] || {})) if (!acctId || id === acctId) krw += row[0];
    out.push({ k, d, krw, cachePct: inp > 0 ? Math.round((cached / inp) * 100) : null });
  }
  return out;
}

function calendarView(account) {
  const acctId = account?.id || null;
  const key = ui.month;
  const [y, m] = key.split("-").map(Number);
  const days = dayTotals(acctId, key);
  const total = days.reduce((n, d) => n + d.krw, 0);
  const max = Math.max(...days.map((d) => d.krw), 1);
  const dayLimit = Number(state.cfg.budget.day) || 0;
  const shift = (delta) => {
    const d = new Date(y, m - 1 + delta, 1);
    ui.month = monthKey(d.getTime());
    ui.day = null;
    renderPanel();
  };
  const box = h("div.akb-cal");
  box.append(
    h(
      "div.akb-cal-top",
      null,
      h("h3", null, `${y}년 ${m}월`),
      h("p", null, "합계 ", h("b", null, disp(total)), `, ${dispSub(total)}`),
      h("div.akb-cal-nav", null, h("button", { type: "button", "aria-label": "이전 달", onClick: () => shift(-1) }, icon("left", 16)), h("button", { type: "button", "aria-label": "다음 달", onClick: () => shift(1) }, icon("right", 16))),
    ),
  );
  const grid = h("div.akb-grid");
  WEEK.forEach((w, i) => grid.append(h("div.akb-wk" + (i === 0 ? ".is-sun" : ""), null, w)));
  const first = new Date(y, m - 1, 1).getDay();
  for (let i = 0; i < first; i++) grid.append(h("div.akb-d.is-pad"));
  const todayK = dayKey();
  for (const d of days) {
    const level = d.krw <= 0 ? 0 : d.krw / max < 0.25 ? 1 : d.krw / max < 0.5 ? 2 : d.krw / max < 0.8 ? 3 : 4;
    const cls = [`h${level}`];
    if (d.k === todayK) cls.push("is-today");
    if (ui.day === d.k) cls.push("is-sel");
    if (dayLimit && d.krw > dayLimit) cls.push("is-over");
    grid.append(
      h(
        `button.akb-d.${cls.join(".")}`,
        {
          type: "button",
          onClick: () => {
            ui.day = ui.day === d.k ? null : d.k;
            renderPanel();
          },
        },
        h("span.akb-n", null, String(d.d)),
        d.cachePct !== null ? h("span.akb-c" + (d.cachePct < 50 ? ".is-low" : ""), null, `캐시 ${d.cachePct}%`) : null,
        h("span.akb-v", null, d.krw > 0 ? (showCny() ? h("span", null, disp(d.krw)) : h("span", null, num(d.krw), h("span.akb-u", null, "원"))) : "—"),
      ),
    );
  }
  box.append(grid);
  box.append(
    h(
      "div.akb-legend",
      null,
      dayLimit ? h("span.akb-legend-over", null, h("i"), `하루 한도(${won(dayLimit)})를 넘은 날`) : null,
      h("span.akb-legend-heat", null, "적게 ", h("i.h1"), h("i.h2"), h("i.h3"), h("i.h4"), " 많이"),
    ),
  );
  if (ui.day) box.append(dayDetail(acctId, ui.day));
  return box;
}

function dayDetail(acctId, key) {
  const from = dayStart(key);
  const to = from + 86400000;
  const entries = state.log.filter((e) => e[E.t] >= from && e[E.t] < to && (!acctId || e[E.acct] === acctId));
  const total = entries.reduce((n, e) => n + (e[E.usd] < 0 ? 0 : e[E.krw]), 0);
  const byChat = new Map();
  const byKind = {};
  let saved = 0;
  for (const e of entries) {
    const krw = e[E.usd] < 0 ? 0 : e[E.krw];
    saved += savedKrw(e);
    if (e[E.kind] === "chat") byChat.set(e[E.chat], (byChat.get(e[E.chat]) || 0) + krw);
    else byKind[kindOf(e)] = (byKind[kindOf(e)] || 0) + krw;
  }
  const box = h("div.akb-dd");
  box.append(h("div.akb-dd-top", null, h("h4", null, dateText(from, true)), h("strong", null, disp(total), h("small", null, dispSub(total)))));
  const list = h("ul");
  for (const [chat, krw] of [...byChat.entries()].sort((a, b) => b[1] - a[1])) list.append(h("li", null, h("span", null, chatName(chat)), h("b", null, disp(krw))));
  for (const [kind, krw] of Object.entries(byKind)) list.append(h("li", null, h("span", null, KIND[kind].label), h("b", null, disp(krw))));
  list.append(h("li", null, h("span", null, "캐시로 아낀 돈"), h("b.akb-green", null, disp(saved))));
  if (!entries.length) list.append(h("li", null, h("span", null, "이 날은 기록이 없어요"), h("b", null, "")));
  box.append(list);
  return box;
}

/* ───── 코파일럿 ───── */

function copilotHero(account) {
  const hero = h("div.akb-hero");
  const a = account.auto;
  hero.append(
    h(
      "div.akb-hero-top",
      null,
      h("span.akb-synced" + (a?.error ? ".is-bad" : ""), null, h("i"), a?.error ? "확인 못 함" : `${agoText(a?.at)} 확인`),
      h("button.akb-linkbtn", { type: "button", onClick: () => refreshBalances(true).then(renderPanel) }, icon("refresh", 14), "다시 확인"),
    ),
  );
  const allowance = Number(account.copilot?.allowance) || 0;
  if (!a || a.used === undefined) {
    hero.append(h("div.akb-amount.is-empty", null, "—"), h("p.akb-sub", null, a?.error || "설정에서 깃허브 아이디와 토큰을 넣어 주세요"));
    return hero;
  }
  const left = Math.max(0, allowance - a.used);
  hero.append(h("div.akb-amount", null, `${num(left)}번`, h("span", null, `/ ${num(allowance)}번`)), h("p.akb-sub", null, "이번 달 프리미엄 요청이 이만큼 남았어요"));
  const pct = allowance ? clamp((a.used / allowance) * 100, 0, 100) : 0;
  hero.append(h("div.akb-meter", null, h("i", { style: { width: `${pct}%` } })), h("div.akb-meter-k", null, h("span", null, `${num(a.used)}번 씀`), h("span", null, `${num(left)}번 남음`)));
  const now = new Date();
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const daysLeft = Math.ceil((reset.getTime() - Date.now()) / 86400000);
  hero.append(h("p.akb-burn-note", null, h("b", null, `${reset.getMonth() + 1}월 ${reset.getDate()}일 ${WEEK[reset.getDay()]}요일 ${reset.getHours() < 12 ? "오전" : "오후"} ${reset.getHours() % 12 || 12}시`), `에 다시 채워져요. ${daysLeft}일 남았어요.`));
  return hero;
}

function copilotLedger(account) {
  const box = h("div.akb-ledger");
  const daily = account.copilotDays || {};
  const keys = Object.keys(daily).sort().slice(-7);
  if (keys.length) {
    const max = Math.max(...keys.map((k) => daily[k]), 1);
    const bars = h("div.akb-weekbars");
    const today = new Date();
    const todayK = `${today.getUTCFullYear()}-${pad2(today.getUTCMonth() + 1)}-${pad2(today.getUTCDate())}`;
    for (const k of keys)
      bars.append(h("div" + (k === todayK ? ".is-today" : ""), null, h("u", null, String(daily[k])), h("i", { style: { height: `${Math.max(4, (daily[k] / max) * 100)}%` } }), h("em", null, k === todayK ? "오늘" : `${Number(k.slice(5, 7))}/${Number(k.slice(8))}`)));
    box.append(h("p.akb-sec-h", null, h("b", null, "최근 7일")), bars);
  }
  const models = account.auto?.models || {};
  const rows = Object.entries(models).sort((a, b) => b[1] - a[1]);
  if (rows.length) {
    box.append(h("p.akb-sec-h", null, h("b", null, "모델별 (이번 달)")));
    const list = h("div.akb-rows");
    for (const [model, count] of rows) list.append(h("div.akb-row", null, h("span.akb-rowic", null, icon("agent", 17)), h("span.akb-row-t", null, h("b", null, model)), h("span.akb-row-m", null, h("b", null, `${num(count)}번`))));
    box.append(list);
  }
  if (!keys.length && !rows.length) box.append(h("p.akb-empty", null, "아직 확인한 기록이 없어요."));
  box.append(h("p.akb-foot", null, "코파일럿은 돈이 아니라 요청 횟수라서, 다른 계좌의 지출 합계에는 들어가지 않아요."));
  return box;
}

function copilotCalendar(account) {
  return h("div.akb-ledger", null, h("p.akb-empty", null, "코파일럿은 깃허브가 알려 주는 최근 7일 기록만 볼 수 있어요. 「가계부」 탭에서 확인해 주세요."));
}
/* ───── 설정 탭 ───── */

function field(label, hint, control) {
  return h("div.akb-field", null, h("label", null, label, hint ? h("small", null, hint) : null), control);
}

function chips(options, value, onPick) {
  const box = h("span.akb-chips");
  for (const [id, label] of options)
    box.append(
      h(
        "button" + (value === id ? ".is-on" : ""),
        {
          type: "button",
          onClick: () => onPick(id),
        },
        label,
      ),
    );
  return box;
}

function numberInput(value, onChange, unit, { step = "any", placeholder = "" } = {}) {
  const input = h("input", { type: "number", inputmode: "decimal", step, value: value || value === 0 ? String(value) : "", placeholder });
  input.addEventListener("change", () => onChange(input.value === "" ? 0 : Number(input.value)));
  return h("span.akb-inp", null, input, unit ? h("em", null, unit) : null);
}

function textInput(value, onChange, { type = "text", placeholder = "" } = {}) {
  const input = h("input", { type, value: value || "", placeholder, autocomplete: "off", spellcheck: "false" });
  input.addEventListener("change", () => onChange(input.value.trim()));
  return h("span.akb-inp.is-left", null, input);
}

function switchBox(on, onChange) {
  return h("button.akb-switch" + (on ? ".is-on" : ""), { type: "button", role: "switch", "aria-checked": String(on), onClick: () => onChange(!on) });
}

function saveCfg() {
  markDirty("cfg");
  notifyChange();
}

function commonSettings() {
  const cfg = state.cfg;
  const box = h("div.akb-settings");
  const fx = cfg.fx;
  const rates = h(
    "div.akb-rates",
    null,
    h("div", null, h("span", null, "1달러"), fx.mode === "auto" ? h("b", null, won(fx.usd)) : numberInput(fx.usd, (v) => ((fx.usd = v || fx.usd), saveCfg()), "원")),
    h("div", null, h("span", null, "1위안"), fx.mode === "auto" ? h("b", null, won(fx.cny)) : numberInput(fx.cny, (v) => ((fx.cny = v || fx.cny), saveCfg()), "원")),
  );
  box.append(
    h(
      "section.akb-sec",
      null,
      h("h3", null, "금액 표시"),
      field("큰 금액 단위", "영수증·가계부에 크게 보일 통화예요. 작은 글씨에는 다른 쪽을 같이 보여요", chips([["cny", "위안 ¥"], ["krw", "원 ₩"]], cfg.display || "cny", (v) => ((cfg.display = v), saveCfg(), renderPanel()))),
    ),
  );
  box.append(
    h(
      "section.akb-sec",
      null,
      h("h3", null, "환율"),
      field("환율", fx.mode === "auto" ? "자동이면 하루에 몇 번 새로 받아와요" : "직접 적은 값으로 계산해요", chips([["auto", "자동"], ["manual", "직접 적기"]], fx.mode, (v) => ((fx.mode = v), saveCfg(), v === "auto" && refreshFx(true).then(renderPanel), renderPanel()))),
      rates,
      fx.mode === "auto"
        ? h(
            "div.akb-meta",
            null,
            h("span", null, fx.error ? fx.error : fx.at ? `${dateText(fx.at)} ${timeText(fx.at)}에 받아옴` : "아직 받아오지 않았어요"),
            h("button.akb-linkbtn", { type: "button", onClick: () => refreshFx(true).then(renderPanel) }, "지금 다시 받기"),
          )
        : null,
      h("p.akb-hint", null, "기록 한 줄마다 그때의 환율로 원화를 적어 둬서, 환율이 바뀌어도 지난 금액은 그대로예요. 실제 결제 환율과는 조금 다를 수 있어요."),
    ),
  );
  box.append(
    h(
      "section.akb-sec",
      null,
      h("h3", null, "예산과 알림"),
      field("한 달 한도", "가계부 위에 막대로 보여요. 0이면 안 써요", numberInput(cfg.budget.month, (v) => ((cfg.budget.month = v), saveCfg()), "원")),
      field("하루 한도", "넘은 날은 달력에 빨간 테두리가 생겨요", numberInput(cfg.budget.day, (v) => ((cfg.budget.day = v), saveCfg()), "원")),
      field("잔액이 이만큼 남으면 알려 주기", "처음 받은 크레딧을 적은 계좌만 알려요", numberInput(cfg.alertPct, (v) => ((cfg.alertPct = clamp(v, 0, 100)), saveCfg()), "%")),
    ),
  );
  box.append(
    h(
      "section.akb-sec",
      null,
      h("h3", null, "보기"),
      h("p.akb-hint", null, "AI 답장 하단의 영수증 버튼과 오른쪽 도구 › API 가계부(또는 하단 시작 메뉴)에서 언제든 열 수 있어요."),
      field(
        "나머지 연결은 이 계좌로",
        "주소로 계좌를 못 찾은 연결(프록시 등)의 비용이 이 계좌에서 빠져요",
        (() => {
          const select = h("select", null, h("option", { value: "" }, "안 넣음"), ...cfg.accounts.filter((a) => a.type !== "copilot").map((a) => h("option", { value: a.id, selected: cfg.rest === a.id }, a.name)));
          select.addEventListener("change", () => {
            cfg.rest = select.value || null;
            saveCfg();
          });
          return h("span.akb-inp.is-left", null, select);
        })(),
      ),
    ),
  );
  box.append(
    h(
      "section.akb-sec",
      null,
      h("h3", null, "기록"),
      h(
        "div.akb-textbtns",
        null,
        h("button", { type: "button", onClick: exportBackup }, "백업 파일로 저장"),
        h("button", { type: "button", onClick: importBackup }, "백업 불러오기"),
        h("button.is-danger", { type: "button", onClick: clearAll }, "기록 모두 지우기"),
      ),
      h("p.akb-hint", null, `단가 기준일 ${PRICE_DATE}. API 가계부 ${AKB_VERSION}`),
    ),
  );
  return box;
}

function matchedConnections(account) {
  const list = cache.connections || [];
  return list.filter((c) => c.provider !== "image_generation" && accountForConnection(c) === account.id);
}

/* ───── 마리나라 연결 묶음 칸 ───── */
function groupSection(account) {
  const sec = h("section.akb-sec", null, h("h3", null, "이 계좌에 묶을 마리나라 연결"), h("p.akb-hint", null, "마리나라의 연결(같은 키를 쓰는 모델 묶음)을 골라요. 고른 묶음 안의 모델은 채팅·에이전트·삽화·기억서재 어디에 쓰여도 이 계좌에서 빠져요."));
  if (!cache.groups && !groupSection.asked) (groupSection.asked = true), marinaraGroups().then(() => softRender());
  if (!cache.connections && !groupSection.askedC) (groupSection.askedC = true), connections().then(() => softRender());
  const groups = cache.groups || [];
  if (!groups.length) sec.append(h("p.akb-hint", null, cache.groups ? "마리나라에 등록된 연결 묶음이 아직 없어요." : "마리나라 연결 목록을 읽는 중…"));
  for (const g of groups) {
    const on = (account.groups || []).includes(g.id);
    const owner = groupOwner(g.id);
    const models = [...new Set((cache.connections || []).filter((c) => c.accountId === g.id).map((c) => c.model || c.name).filter(Boolean))];
    const note = on
      ? g.balanceSource
        ? "잔액은 마리나라가 확인해 줘요"
        : account.mode === "manual"
          ? "잔액은 직접 적어요"
          : ""
      : owner
        ? `지금 「${owner.name}」 계좌에 묶여 있어요`
        : "아직 어느 계좌에도 안 묶였어요";
    sec.append(
      h(
        "button.akb-grp" + (on ? ".is-on" : ""),
        { type: "button", "aria-pressed": on ? "true" : "false", onClick: () => (setGroupOwner(g.id, account.id, !on), renderPanel()) },
        h("span.akb-grp-top", null, h("i.akb-ck", null, on ? icon("check", 12) : null), h("b", null, g.name || g.provider), h("small", null, absHost(g.baseUrl || "") || g.provider || ""), g.apiKeyLast4 ? h("em.akb-key", null, `키 …${g.apiKeyLast4}`) : null),
        models.length ? h("span.akb-grp-models", null, ...models.slice(0, 12).map((m) => h("span", null, m))) : null,
        note ? h("small.akb-grp-note" + (on && g.balanceSource ? ".is-ok" : ""), null, note) : null,
      ),
    );
  }
  const loose = matchedConnections(account).filter((c) => !c.accountId || !groupOwner(c.accountId));
  if (loose.length) sec.append(h("p.akb-hint", null, "묶음 밖에서 주소로 맞춘 연결:"), h("ul.akb-conns", null, ...loose.map((c) => h("li", null, h("b", null, c.name), h("small", null, c.model || c.provider)))));
  sec.append(field("묶음도 주소도 안 맞는 연결은 이 계좌로", "프록시를 거쳐 쓰는 연결 등", switchBox(state.cfg.rest === account.id, (v) => ((state.cfg.rest = v ? account.id : null), saveCfg(), renderPanel()))));
  return sec;
}

/* ───── 속도·가격 등급 칸 (오픈라우터·나노GPT) ───── */
function tierSection(account) {
  account.tier ||= { mode: "auto", flex: 50, priority: null };
  const tier = account.tier;
  const sec = h("section.akb-sec", null, h("h3", null, "속도·가격 등급 (Service Tier)"), h("p.akb-hint", null, "마리나라 생성 설정의 「Service Tier」(기본 / Flex / Priority)를 따라 단가를 바꿔서 계산해요."));
  sec.append(
    field("어느 등급으로 계산할까요?", tier.mode === "auto" ? "마리나라 연결·채팅방 설정을 읽어서 맞춰요" : "마리나라 설정과 상관없이 이 등급으로 계산해요", chips([["auto", "자동"], ["default", "기본"], ["flex", "Flex"], ["priority", "Priority"]], tier.mode || "auto", (v) => ((tier.mode = v), saveCfg(), renderPanel()))),
    field("Flex 단가", "보통 단가에 곱하는 비율 · 사이트 가격표를 보고 맞춰 주세요", numberInput(tier.flex ?? 50, (v) => ((tier.flex = v), saveCfg()), "%")),
    field("Priority 단가", "모르면 비워 두세요 (보통 단가로 계산)", numberInput(tier.priority, (v) => ((tier.priority = v || null), saveCfg()), "%")),
  );
  if (tier.mode === "auto") {
    const flexed = matchedConnections(account).filter((c) => ["flex", "priority"].includes(storedParams(c.defaultParameters).serviceTier));
    sec.append(
      h(
        "p.akb-tiernow",
        null,
        flexed.length ? ["지금 마리나라 연결 설정: ", ...flexed.map((c, i) => [i ? ", " : "", h("b", null, `「${c.name}」 = ${TIER_LABEL[storedParams(c.defaultParameters).serviceTier]}`)]), ", 나머지는 기본. 채팅방에서 따로 정한 값이 있으면 그걸 먼저 따라요."] : "지금 마리나라 연결 설정은 모두 기본이에요. 채팅방에서 따로 정한 값이 있으면 그걸 따라요. 프리셋에서만 정한 값은 읽지 못해서, 그럴 땐 위에서 직접 골라 주세요.",
      ),
    );
  }
  return sec;
}

/* ───── 단가표: 실제 모델 이름 한 줄씩 ───── */
function openPricingJsonSheet(account) {
  const origin = siteOriginFor(account) || LINKAPI_ORIGIN;
  const pricingUrl = `${origin}/api/pricing`;
  openSheet((close) => {
    const area = h("textarea.akb-json", { rows: 8, placeholder: '{"success": true, "data": [...], "group_ratio": {...}}', spellcheck: "false" });
    const file = h("input", { type: "file", accept: ".json,application/json,text/plain" });
    file.addEventListener("change", async () => {
      const f = file.files?.[0];
      if (f) area.value = await f.text();
    });
    const msg = h("p.akb-help");
    const applyBtn = h("button.is-primary", { type: "button" }, "전체 모델 적용");
    applyBtn.addEventListener("click", () => {
      try {
        const catalog = parseSitePricingPayload(JSON.parse(area.value.trim()), origin);
        account.priceSource = "site";
        const count = importAllSiteModels(account, { repriceAll: true });
        state.cfg.siteExprAt ||= Date.now(); // 붙여 넣은 새 가격표로 이미 다시 계산했다
        saveCfg();
        close();
        renderPanel();
        showToast(`${siteDisplayName(origin)} 가격표 적용`, `총 ${catalog.models.length}개 모델(${count}개 반영)을 정확히 같은 이름으로 맞췄어요.`);
      } catch (error) {
        msg.textContent = String(error?.message || error);
        msg.className = "akb-help akb-bad";
      }
    });
    return h(
      "div",
      null,
      h("h3", null, `${siteDisplayName(origin)} 가격표 JSON 불러오기`),
      h("p.akb-help", null, "브라우저 보안 정책(CORS) 때문에 자동으로 못 받아올 때 쓰는 방법이에요. 아래 주소로 들어가 보이는 전체 내용을 복사해 붙여 넣거나 JSON 파일로 올려 주세요."),
      h(
        "div.akb-site-links",
        null,
        h("a.akb-linkbtn", { href: pricingUrl, target: "_blank", rel: "noopener noreferrer" }, `${pricingUrl} 열기 ↗`),
        h("label.akb-filebtn", null, icon("plus", 14), "JSON 파일 고르기", file),
      ),
      area,
      msg,
      h("div.akb-acts", null, h("button.is-ghost", { type: "button", onClick: close }, "닫기"), applyBtn),
    );
  });
}

function modelsForAccount(account) {
  const names = new Set();
  for (const c of cache.connections || []) if (c.model && c.provider !== "image_generation" && accountForConnection(c) === account.id) names.add(normModel(c.model));
  for (const e of state.log) if (e[E.acct] === account.id && e[E.model]) names.add(normModel(e[E.model]));
  for (const r of account.prices || []) if ((r.exact || r.auto || r.draft) && r.match?.[0]) names.add(normModel(r.match[0]));
  return [...names].sort();
}
const exactRowOf = (account, m) => (account.prices || []).find((r) => (r.exact || r.auto || r.draft) && normModel(r.match?.[0]) === m && r.region !== "regional") || null;

function priceSection(account) {
  const useSite = usesSitePricing(account);
  const origin = siteOriginFor(account) || LINKAPI_ORIGIN;
  const siteName = siteDisplayName(origin);
  const catalog = useSite ? getSiteCatalog(origin) : null;
  if (useSite && !catalog?.models?.length && !catalog?.error && !siteLoading.has(origin)) {
    loadSitePricing(origin, account, false).then((c) => c && (refreshAutoPrices(account), repriceMissing(account.id), softRender(400)));
  }

  const sec = h("section.akb-sec", null, h("h3", null, account.priceUnit === "CNY" && !useSite ? "단가 (100만 토큰당 위안 · 회당 과금)" : "단가 (100만 토큰당 달러 · 회당 과금)"));
  sec.append(
    h(
      "p.akb-hint",
      null,
      useSite
        ? `${siteName} 공식 가격표(/api/pricing)의 모델 이름과 단가·그룹 배율을 그대로 가져와 자동으로 매치해요. 토큰제 모델과 회당 과금([SP]/[次]) 모델을 모두 지원하며, 직접 고친 값은 덮어쓰지 않아요.`
        : `이 계좌로 들어오는 모델이 실제 이름 그대로 한 줄씩 나와요. 처음 보는 모델은 오픈라우터 공개 가격표에서 찾아 자동으로 채우고, 직접 고친 값은 자동으로 덮어쓰지 않아요. 생각 토큰은 출력 단가로 계산해요.${account.type === "deepseek" ? " 딥시크는 평일 피크 시간(한국 시간 10–13시, 15–19시)에 두 배로 계산해요." : ""}`,
    ),
  );
  if (account.type === "vertex")
    sec.append(
      h(
        "div.akb-region",
        null,
        h("span", null, "버텍스 주소 종류", h("small", null, " · 지역 주소는 10% 비싸요")),
        chips([["global", "global"], ["regional", "지역 (us-central1 등)"]], account.region === "regional" ? "regional" : "global", (v) => ((account.region = v), saveCfg(), renderPanel())),
      ),
    );

  // 가격 출처 선택: LinkAPI / 사이트 가격표 vs 오픈라우터
  sec.append(
    h(
      "div.akb-region",
      null,
      h("span", null, "가격표 기준", h("small", null, useSite ? ` · ${siteName} /api/pricing` : " · 오픈라우터 공개 가격표")),
      chips(
        [["site", `${siteName} 가격표`], ["openrouter", "오픈라우터"]],
        useSite ? "site" : "openrouter",
        async (v) => {
          account.priceSource = v;
          saveCfg();
          if (v === "site") {
            const loaded = await loadSitePricing(siteOriginFor(account) || LINKAPI_ORIGIN, account, false);
            if (loaded) refreshAutoPrices(account);
          } else {
            await loadOpenRouterModels(false);
            refreshAutoPrices(account);
          }
          renderPanel();
        },
      ),
    ),
  );

  if (useSite) {
    const ratios = catalog?.groupRatio || (origin === LINKAPI_ORIGIN ? LINKAPI_DEFAULT_GROUPS : { default: 1 });
    const groupEntries = Object.entries(ratios).sort(([a], [b]) => {
      const rank = (k) => (k === "default" ? 0 : k === "all" ? 1 : k === "once" ? 2 : 3);
      return rank(a) - rank(b) || a.localeCompare(b);
    });
    const groupSelect = h(
      "select",
      null,
      h("option", { value: "auto", selected: !account.siteGroup || account.siteGroup === "auto" }, "모델 기본 그룹 (자동)"),
      ...groupEntries.map(([g, r]) => h("option", { value: g, selected: account.siteGroup === g }, `${g} (×${r})`)),
    );
    groupSelect.addEventListener("change", () => {
      account.siteGroup = groupSelect.value;
      refreshAutoPrices(account);
      repriceAccount(account.id, true);
      saveCfg();
      renderPanel();
    });

    const siteBox = h("div.akb-sitebox");
    siteBox.append(
      h(
        "div.akb-psrc",
        null,
        h(
          "span",
          null,
          "가격 출처: ",
          h("b", null, `${siteName} 가격표`),
          catalog?.models?.length ? ` · ${catalog.models.length}개 모델` : " · 아직 못 받음",
          catalog?.at ? ` (${dateText(catalog.at)} ${timeText(catalog.at)})` : null,
          catalog?.error && !catalog?.models?.length ? h("em.akb-bad", null, ` — ${catalog.error}`) : null,
        ),
        h(
          "span.akb-site-acts",
          null,
          h(
            "button.akb-linkbtn",
            {
              type: "button",
              onClick: async (event) => {
                event.currentTarget.textContent = "받는 중…";
                const loaded = await loadSitePricing(origin, account, true);
                if (loaded) {
                  refreshAutoPrices(account);
                  repriceMissing(account.id);
                  showToast(`${siteName} 가격표를 새로 받았어요`, `${loaded.models.length}개 모델 단가가 준비됐어요.${loaded.via === "marinara" ? " (마리나라 서버가 읽어 둔 가격)" : ""}`);
                  migrateSiteExprPricing([account]); // 새 과금식으로 처음 받았다면 지난 기록도 한 번 다시 계산
                }
                renderPanel();
              },
            },
            "지금 다시 받기",
          ),
          h("button.akb-linkbtn", { type: "button", onClick: () => openPricingJsonSheet(account) }, "JSON 불러오기"),
          h(
            "button.akb-linkbtn",
            {
              type: "button",
              title: "지금 단가로 이 계좌의 지난 기록 금액을 모두 다시 계산해요",
              onClick: () => {
                refreshAutoPrices(account);
                const changed = repriceAccount(account.id, true);
                saveCfg();
                showToast("지난 기록을 다시 계산했어요", changed ? `${changed}건의 금액이 바뀌었어요.` : "바뀐 금액이 없어요.");
                renderPanel();
              },
            },
            "지난 기록 다시 계산",
          ),
        ),
      ),
      field("내 키의 그룹 배율", "LinkAPI 토큰에 지정된 그룹을 고르면 배율이 자동 곱해져요", h("span.akb-inp.is-left", null, groupSelect)),
      field(
        "크레딧 충전 환산",
        "달러 그대로($1=$1) 또는 중국 중계 표준 충전($1 크레딧=¥1)",
        chips(
          [["usd", "$1 그대로"], ["cny", "$1 = ¥1"], ["custom", "직접 배율"]],
          siteRateModeOf(account),
          (v) => {
            account.siteRateMode = v;
            refreshAutoPrices(account);
            repriceAccount(account.id, true);
            saveCfg();
            renderPanel();
          },
        ),
      ),
      siteRateModeOf(account) === "custom"
        ? field(
            "직접 환산 배율",
            "예: $1 크레딧을 $0.2에 충전했다면 0.2",
            numberInput(account.siteRateMult ?? 1, (v) => {
              account.siteRateMult = v > 0 ? v : 1;
              refreshAutoPrices(account);
              repriceAccount(account.id, true);
              saveCfg();
              renderPanel();
            }, "배"),
          )
        : null,
      h(
        "div.akb-site-bar",
        null,
        h(
          "button.akb-btn",
          {
            type: "button",
            onClick: async (event) => {
              const btn = event.currentTarget;
              btn.disabled = true;
              btn.textContent = "불러오는 중…";
              let cat = getSiteCatalog(origin);
              if (!cat?.models?.length) cat = await loadSitePricing(origin, account, true);
              if (!cat?.models?.length) {
                btn.disabled = false;
                renderPanel();
                openPricingJsonSheet(account);
                return;
              }
              const cnt = importAllSiteModels(account, { repriceAll: true });
              showToast(`${siteName} 전체 모델 반영 완료`, `${cat.models.length}개 모델(${cnt}개 등록/갱신)을 단가표에 채웠어요.`);
              renderPanel();
            },
          },
          icon("plus", 14),
          catalog?.models?.length ? `${siteName} 전체 ${catalog.models.length}개 모델 단가표에 채우기` : `${siteName} 전체 모델 불러와 채우기`,
        ),
        h(
          "button.akb-linkbtn",
          {
            type: "button",
            onClick: () => {
              refreshAutoPrices(account);
              const changed = repriceAccount(account.id, true);
              showToast("기록 재계산 완료", changed ? `기존 기록 ${changed}건을 ${siteName} 단가로 다시 계산했어요.` : "이미 최신 단가로 계산되어 있어요.");
              renderPanel();
            },
          },
          "기존 기록 재계산",
        ),
      ),
    );
    sec.append(siteBox);
  } else {
    const src = state.cfg.priceSrc || {};
    sec.append(
      h(
        "div.akb-psrc",
        null,
        h("span", null, "가격 출처: ", h("b", null, "오픈라우터 공개 가격표"), src.at ? ` · ${dateText(src.at)} ${timeText(src.at)} 받음` : " · 아직 못 받음", src.error && !cache.orModels ? h("em.akb-bad", null, ` (못 받았어요: ${src.error})`) : null),
        h(
          "button.akb-linkbtn",
          {
            type: "button",
            onClick: async (event) => {
              event.currentTarget.textContent = "받는 중…";
              await autoPriceAll(true);
              renderPanel();
            },
          },
          "지금 다시 받기",
        ),
      ),
    );
  }

  const models = modelsForAccount(account);
  const table = h("table.akb-price", null, h("tr", null, h("th", null, "모델"), h("th", null, "입력"), h("th", null, "캐시"), h("th", null, "캐시 쓰기"), h("th", null, "출력"), h("th")));
  if (models.length > 8) {
    const searchInput = h("input", { type: "search", placeholder: `모델 이름 찾기 (총 ${models.length}개)`, value: ui.priceQuery || "" });
    const filterRows = () => {
      const q = searchInput.value.trim().toLowerCase();
      ui.priceQuery = searchInput.value;
      for (const tr of table.querySelectorAll("tr[data-model]")) {
        tr.hidden = !!q && !tr.dataset.model.includes(q);
      }
    };
    searchInput.addEventListener("input", filterRows);
    sec.append(h("div.akb-psearch", null, h("span.akb-inp.is-left", null, searchInput)));
    queueMicrotask(filterRows);
  }
  if (!models.length) sec.append(h("p.akb-hint", null, useSite ? `아직 단가표에 올라온 모델이 없어요. 위의 「${siteName} 전체 모델 단가표에 채우기」를 누르거나 채팅을 시작하면 자동으로 채워져요.` : "아직 이 계좌로 들어온 모델이 없어요. 위에서 마리나라 연결을 묶거나 아래에서 모델을 추가해 주세요."));

  for (const m of models) {
    const exact = exactRowOf(account, m);
    const pattern = exact ? null : matchRow(account, m);
    const shown = exact || pattern;
    const empty = !shown || exact?.draft;
    if (!shown && !autoTried.has(`${account.id}|${m}`)) ensurePrice(account, m).then((r) => r === "added" && softRender(600));
    const displayName = exact?.label || pattern?.label || m;
    const isPerCall = !empty && (Number(shown?.perCall) || 0) > 0;
    const kind = empty ? "none" : exact ? (exact.manual ? "man" : exact.fromSite ? "site" : exact.auto ? "auto" : "own") : pattern?.fromSite ? "site" : "base";

    const editField = (key) => {
      const input = h("input", { type: "number", step: "any", value: empty ? "" : String(shown[key] ?? 0), placeholder: empty ? "?" : "" });
      if (exact) input.dataset.priceRow = exact.id;
      input.addEventListener("change", () => {
        let row = exactRowOf(account, m);
        if (!row) {
          const from = matchRow(account, m);
          row = {
            id: uid(),
            label: displayName,
            match: [m],
            exact: true,
            in: from?.in || 0,
            cache: from?.cache || 0,
            cw: from?.cw || 0,
            out: from?.out || 0,
            perCall: from?.perCall || 0,
            ...(from?.peak ? { peak: from.peak } : {}),
            ...(from ? { manual: true, orig: { from: "base" } } : {}),
          };
          (account.prices ||= []).push(row);
        } else if (row.auto && !row.manual) {
          row.orig = { in: row.in, cache: row.cache, out: row.out, cw: row.cw, perCall: row.perCall || 0 };
          row.manual = true;
        }
        row[key] = Number(input.value) || 0;
        if (row.draft && ["in", "out", "perCall"].some((k) => Number(row[k]) > 0)) delete row.draft;
        account.missing = (account.missing || []).filter((x) => x !== m);
        saveCfg();
        repriceAccount(account.id, false);
      });
      return input;
    };
    const cell = (key) => h("td", null, editField(key));
    const sharing = kind === "base" && pattern && (pattern.exact || pattern.auto);
    const tag = {
      none: ["is-none", "단가 없음"],
      man: ["is-man", "직접 고침"],
      site: ["is-site", siteName],
      auto: ["is-auto", "자동"],
      own: ["is-own", "직접 적음"],
      base: sharing ? ["is-base", "같이 씀"] : ["is-base", "기본값"],
    }[kind];
    const revert =
      kind === "man"
        ? h(
            "button.akb-mini-link",
            {
              type: "button",
              onClick: () => {
                const row = exactRowOf(account, m);
                if (row?.orig?.from === "base") account.prices = account.prices.filter((r) => r !== row);
                else if (row) {
                  Object.assign(row, row.orig || {});
                  delete row.manual;
                  delete row.orig;
                }
                saveCfg();
                autoPriceAll(true).then(renderPanel);
              },
            },
            "되돌리기",
          )
        : null;
    const borrowed = kind === "base" && pattern && (pattern.exact || pattern.auto) ? pattern.label : null;
    const note = {
      none: "가격표에 없어요. 적어 주세요",
      man: null,
      site: isPerCall ? `${siteName} 회당 고정 과금` : `${siteName} 가격표`,
      auto: "오픈라우터 가격표",
      own: "직접 추가한 모델",
      base: borrowed ? `「${borrowed}」 값을 같이 써요` : `기준일 ${PRICE_DATE}`,
    }[kind];
    const tr = h(
      "tr" + (exact && ui.focusPrice === exact.id ? ".is-focus" : ""),
      { "data-row": exact?.id || "", "data-model": `${m} ${displayName.toLowerCase()}` },
      h("td", null, h("span", null, displayName), h("em.akb-ptag." + tag[0], null, tag[1]), isPerCall ? h("em.akb-ptag.is-call", null, "회당") : null, h("small", null, revert || note)),
      ...(isPerCall
        ? [h("td.akb-call-cell", { colspan: "4" }, h("span", null, "회당($)"), editField("perCall"))]
        : [cell("in"), cell("cache"), cell("cw"), cell("out")]),
      h("td", null, exact && !exact.auto ? h("button.akb-del", { type: "button", "aria-label": "지우기", onClick: () => ((account.prices = account.prices.filter((p) => p !== exact)), saveCfg(), renderPanel()) }, icon("x", 13)) : null),
    );
    table.append(tr);
  }
  sec.append(table);
  const addName = h("input", { placeholder: "모델 이름 그대로 (예: [SP]claude-opus-5)" });
  sec.append(
    h(
      "div.akb-addrow",
      null,
      h("span.akb-inp.is-left", null, addName),
      h(
        "button.akb-linkbtn",
        {
          type: "button",
          onClick: () => {
            const raw = addName.value.trim();
            const m = normModel(raw);
            if (!m || exactRowOf(account, m)) return;
            (account.prices ||= []).push({ id: uid(), label: raw, match: [m], exact: true, in: 0, cache: 0, out: 0, cw: 0, perCall: 0, draft: true });
            saveCfg();
            renderPanel();
          },
        },
        icon("plus", 14),
        "모델 추가",
      ),
    ),
  );
  return sec;
}

function accountSettings(account) {
  const box = h("div.akb-settings");
  const type = TYPES[account.type];
  const set = (patch, rerender = true) => {
    Object.assign(account, patch);
    saveCfg();
    if (rerender) renderPanel();
  };
  const basic = h("section.akb-sec", null, h("h3", null, "계좌"));
  basic.append(field("계좌 이름", null, textInput(account.name, (v) => set({ name: v || type.label }))));
  if (type.auto && account.type !== "copilot")
    basic.append(field("잔액은 어떻게 알까요?", account.mode === "auto" ? "사이트에서 진짜 잔액을 받아와요" : "적어 둔 잔액에서 쓴 만큼 빼요", chips([["auto", "자동 확인"], ["manual", "직접 적기"]], account.mode, (v) => set({ mode: v }))));
  if (account.type === "newapi") basic.append(field("사이트 주소", "마리나라 연결에 적은 주소와 같으면 그 연결의 비용이 이 계좌에서 빠져요", textInput(account.baseUrl, (v) => set({ baseUrl: v }), { placeholder: "https://api.example.com" })));
  if (account.type === "copilot") {
    basic.append(field("깃허브 아이디", null, textInput(account.copilot.user, (v) => ((account.copilot.user = v), saveCfg()))));
    basic.append(field("한 달에 쓸 수 있는 요청", "쓰는 요금제의 프리미엄 요청 수", numberInput(account.copilot.allowance, (v) => ((account.copilot.allowance = v), saveCfg()), "번")));
  }
  if (account.mode === "auto") {
    basic.append(
      field(
        account.type === "copilot" ? "깃허브 토큰" : account.type === "openrouter" ? "관리용 키(Management key)" : "API 키",
        account.type === "copilot"
          ? "Plan 읽기 권한만 준 토큰이면 돼요"
          : (cache.groups || []).some((g) => (account.groups || []).includes(g.id) && g.balanceSource)
            ? "묶은 마리나라 연결로 잔액을 확인하니 비워 둬도 돼요"
            : "이 마리나라 서버에만 저장되고 잔액 확인에만 써요",
        textInput(account.key, (v) => set({ key: v, auto: null }), { type: "password", placeholder: account.key ? "저장됨" : "붙여 넣기" }),
      ),
    );
  }
  if (account.type !== "copilot") {
    if (account.mode === "manual") basic.append(field("통화", "콘솔에 보이는 단위", chips(CURRENCY_CHIPS, account.currency, (v) => set({ currency: v }))));
    if (!isPool(account)) {
      basic.append(field("처음 받은 크레딧", "남은 비율과 알림의 기준이에요", numberInput(account.start, (v) => set({ start: v }, false), curSymbol(account.currency))));
      const date = h("input", { type: "date", value: account.expiry || "" });
      date.addEventListener("change", () => set({ expiry: date.value }, false));
      basic.append(field("만료일", null, h("span.akb-inp.is-left", null, date)));
      if (account.mode === "manual")
        basic.append(
          monRow(account, account, "모니터링 뷰어용 json을 넣으면 빠진 사용을 알려 줘요 (선택)"),
          h("p.akb-hint.is-tight", null, "구글 모니터링(선택): 구글이 센 토큰과 가계부 기록을 매일 비교해서, 마리나라 화면을 닫아 둔 동안이나 같은 키를 쓰는 다른 프로그램에서 쓴 게 있으면 알려 줘요."),
        );
      if (account.mode === "manual")
        basic.append(h("button.akb-linkbtn.akb-addcredit", { type: "button", onClick: () => (addCredit(account), renderPanel(), syncMenubar()) }, icon("plus", 14), "크레딧 추가", h("span", null, "버텍스 계정 여러 개를 묶어 쓸 때")));
    }
  }
  box.append(basic);
  if (isPool(account)) box.append(creditSection(account));

  if (account.type !== "copilot") {
    box.append(groupSection(account));
    if (tierSupported(account)) box.append(tierSection(account));
    box.append(priceSection(account));
  }
  box.append(
    h(
      "section.akb-sec",
      null,
      h(
        "button.akb-danger",
        {
          type: "button",
          onClick: () => {
            if (!window.confirm(`「${account.name}」 계좌를 지울까요? 기록은 남지만 이 계좌 이름 없이 보여요.`)) return;
            state.cfg.accounts = state.cfg.accounts.filter((a) => a !== account);
            if (state.cfg.rest === account.id) state.cfg.rest = null;
            ui.acct = "all";
            saveCfg();
            renderPanel();
            syncMenubar();
          },
        },
        "이 계좌 지우기",
      ),
    ),
  );
  if (!cache.connections && !accountSettings.asked) (accountSettings.asked = true), connections().then(() => softRender());
  return box;
}

// 「단가 적기」: 그 계좌 설정의 단가표에 빈 줄을 만들고 그 자리로 데려간다.
function writePrice(acctId, model) {
  const account = acctById(acctId);
  if (!account) return;
  const m = normModel(model);
  let row = exactRowOf(account, m);
  if (!row) {
    row = { id: uid(), label: m, match: [m], exact: true, in: 0, cache: 0, out: 0, cw: 0, draft: true };
    (account.prices ||= []).push(row);
    saveCfg();
  }
  ui.focusPrice = row.id;
  openLedger(acctId);
  ui.tab = "settings";
  renderPanel();
  requestAnimationFrame(() => {
    const input = document.querySelector(`.akb-price input[data-price-row="${row.id}"]`);
    input?.closest("tr")?.scrollIntoView({ block: "center" });
    input?.focus();
  });
}

function exportBackup() {
  const data = JSON.stringify({ kind: "api-ledger-backup", v: 1, at: Date.now(), cfg: { ...state.cfg, accounts: state.cfg.accounts.map((a) => ({ ...a, key: "", ...(a.mon ? { mon: { ...a.mon, json: "" } } : {}), ...(a.credits ? { credits: a.credits.map((c) => ({ ...c, mon: c.mon ? { ...c.mon, json: "" } : null })) } : {}) })) }, log: state.log, days: state.days, fixes: state.fixes, chats: state.chats });
  const link = h("a", { href: URL.createObjectURL(new Blob([data], { type: "application/json" })), download: `API가계부-${dayKey()}.json` });
  document.body.append(link);
  link.click();
  link.remove();
}

function importBackup() {
  const input = h("input", { type: "file", accept: "application/json,.json" });
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data?.kind !== "api-ledger-backup") throw Error("API 가계부 백업 파일이 아니에요");
      for (const entry of data.log || []) {
        if (Array.isArray(entry) && !state.keys.has(entry[E.key])) {
          state.log.push(entry);
          state.keys.add(entry[E.key]);
        }
      }
      state.log.sort((a, b) => a[E.t] - b[E.t]);
      Object.assign(state.days, data.days || {});
      state.fixes.push(...(data.fixes || []).filter((f) => !state.fixes.some((x) => x.t === f.t && x.acct === f.acct)));
      Object.assign(state.chats, data.chats || {});
      if (!state.cfg.setup && data.cfg?.accounts?.length) Object.assign(state.cfg, data.cfg, { setup: true });
      markDirty("log", "days", "fixes", "chats", "cfg");
      showToast("백업을 불러왔어요", `기록 ${num((data.log || []).length)}줄을 합쳤어요. 키는 백업에 없어서 다시 넣어 주세요.`);
      renderPanel();
    } catch (error) {
      showToast("불러오지 못했어요", String(error?.message || error));
    }
  });
  input.click();
}

function clearAll() {
  if (!window.confirm("기록을 모두 지울까요? 계좌 설정은 남아요. 지운 기록은 되돌릴 수 없어요.")) return;
  state.log = [];
  state.keys = new Set();
  state.days = {};
  state.fixes = [];
  markDirty("log", "days", "fixes");
  renderPanel();
}

/* ───── 잔액 수정 ───── */

function openSheet(content) {
  ui.sheet?.remove();
  const close = () => {
    ui.sheet?.remove();
    ui.sheet = null;
  };
  const wrap = h("div.akb-sheet-wrap", { onClick: (event) => event.target === wrap && close() }, h("div.akb-sheet", null, content(close)));
  document.body.append(wrap);
  ui.sheet = wrap;
  return close;
}

function openFixSheet(account) {
  openSheet((close) => {
    const bal = balanceOf(account);
    const box = h("div");
    const input = h("input", { type: "number", inputmode: "decimal", step: "any", placeholder: bal ? String(Math.round(bal.amount)) : "" });
    const cmp = h("div.akb-cmp");
    const unit = curSymbol(account.currency);
    const update = () => {
      const v = Number(input.value);
      cmp.replaceChildren(
        ...[
          h("div", null, h("span", null, "지금까지 계산한 잔액"), h("b", null, bal ? money(bal.amount, account.currency) : "없음")),
          h("div", null, h("span", null, "콘솔 잔액"), h("b", null, input.value ? money(v, account.currency) : "—")),
          bal && input.value ? h("div.is-diff", null, h("span", null, "차이 (계산에서 빠진 호출)"), h("b", null, `${v - bal.amount >= 0 ? "+" : "−"}${money(Math.abs(v - bal.amount), account.currency)}`)) : null,
        ].filter(Boolean),
      );
    };
    input.addEventListener("input", update);
    update();
    const save = () => {
      const v = Number(input.value);
      if (!input.value || !Number.isFinite(v)) return input.focus();
      const at = Date.now();
      state.fixes.push({ t: at, acct: account.id, calc: bal ? Math.round(bal.amount * 100) / 100 : v, actual: v });
      account.anchor = { amount: v, at };
      if (!account.start) account.start = v;
      markDirty("fixes", "cfg");
      close();
      renderPanel();
      syncMenubar();
    };
    input.addEventListener("keydown", (event) => event.key === "Enter" && save());
    box.append(
      h("h3", null, "잔액 수정"),
      h("p.akb-help", null, account.type === "vertex" ? "구글 클라우드 콘솔의 결제 → 크레딧 화면에 보이는 남은 금액을 적어 주세요." : "사이트에 보이는 남은 금액을 적어 주세요."),
      h("div.akb-bigin", null, input, h("em", null, unit)),
      cmp,
      h("div.akb-acts", null, h("button.is-ghost", { type: "button", onClick: close }, "취소"), h("button.is-primary", { type: "button", onClick: save }, "이 금액으로 수정")),
    );
    requestAnimationFrame(() => input.focus());
    return box;
  });
}

/* ───── 계좌 추가 / 처음 켰을 때 ───── */

const onboard = { step: 0, picked: new Set(["vertex"]), drafts: [], index: 0 };

function onboardView() {
  const box = h("div.akb-onb");
  box.append(h("header.akb-head", null, h("h2", null, "API 가계부"), h("button.akb-x", { type: "button", "aria-label": "닫기", onClick: closeLedger }, icon("x", 16))));
  const inner = h("div.akb-onb-in");
  if (onboard.step === 0) {
    inner.append(h("span.akb-step", null, "처음 설정"), h("h3", null, "어디 크레딧을 쓰고 계세요?"), h("p.akb-help", null, "쓰는 곳마다 계좌가 하나씩 생겨요. 나중에 설정에서 더하거나 뺄 수 있어요."));
    const pick = h("div.akb-pick");
    for (const type of TYPE_ORDER) {
      const t = TYPES[type];
      const on = onboard.picked.has(type);
      pick.append(
        h(
          "button" + (on ? ".is-on" : ""),
          {
            type: "button",
            onClick: () => {
              if (on) onboard.picked.delete(type);
              else onboard.picked.add(type);
              renderPanel();
            },
          },
          accountBadge({ type }, 38),
          h("span", null, h("b", null, t.label), h("small" + (t.auto ? ".akb-good" : ""), null, type === "copilot" ? "남은 요청 횟수 확인" : type === "newapi" ? "linkapi 같은 중계 사이트" : t.auto ? "잔액 자동 확인" : "잔액을 직접 적어요")),
          h("span.akb-chk"),
        ),
      );
    }
    inner.append(
      pick,
      h(
        "div.akb-acts",
        null,
        h(
          "button.is-primary",
          {
            type: "button",
            disabled: !onboard.picked.size,
            onClick: () => {
              onboard.drafts = TYPE_ORDER.filter((t) => onboard.picked.has(t)).map(newAccount);
              onboard.index = 0;
              onboard.step = 1;
              renderPanel();
            },
          },
          "다음",
        ),
      ),
    );
  } else {
    const draft = onboard.drafts[onboard.index];
    inner.append(h("span.akb-step", null, `${onboard.index + 1} / ${onboard.drafts.length}`), accountForm(draft, true));
    inner.append(
      h(
        "div.akb-acts",
        null,
        h(
          "button.is-ghost",
          {
            type: "button",
            onClick: () => {
              if (onboard.index > 0) onboard.index -= 1;
              else onboard.step = 0;
              renderPanel();
            },
          },
          "이전",
        ),
        h(
          "button.is-primary",
          {
            type: "button",
            onClick: () => {
              if (onboard.index < onboard.drafts.length - 1) {
                onboard.index += 1;
                renderPanel();
                return;
              }
              finishOnboarding();
            },
          },
          onboard.index < onboard.drafts.length - 1 ? "다음 계좌" : "시작하기",
        ),
      ),
    );
  }
  box.append(inner);
  return box;
}

function finishOnboarding() {
  const accounts = onboard.drafts;
  state.cfg.accounts.push(...accounts);
  if (!state.cfg.rest) state.cfg.rest = (accounts.find((a) => a.type === "vertex") || accounts.find((a) => a.type !== "copilot"))?.id || null;
  state.cfg.setup = true;
  state.cfg.installedAt ||= Date.now();
  markDirty("cfg");
  ui.tab = "ledger";
  ui.acct = "all";
  onboard.step = 0;
  renderPanel();
  syncMenubar();
  autoBindGroups()
    .then(() => refreshBalances(true))
    .then(renderPanel);
  syncMemory(null).catch(() => {});
}

// 계좌 한 개의 설정 칸(처음 설정과 「+ 계좌」에서 같이 쓴다)
function accountForm(draft, compact) {
  const box = h("div.akb-form");
  const t = TYPES[draft.type];
  const rerender = () => (ui.sheet ? openAccountSheet(draft, true) : renderPanel());
  box.append(h("div.akb-form-h", null, accountBadge(draft, 34), h("h3", null, t.label)));
  if (draft.type === "newapi") {
    box.append(field("계좌 이름", null, textInput(draft.name, (v) => (draft.name = v || t.label))));
    box.append(field("사이트 주소", "마리나라 연결에 적어 둔 주소와 같으면 그 연결로 쓴 돈이 이 계좌에서 빠져요", textInput(draft.baseUrl, (v) => ((draft.baseUrl = v), (draft.groups = undefined), rerender()), { placeholder: "https://api.linkapi.ai" })));
    const conn = (cache.connections || []).find((c) => absHost(draft.baseUrl) && absHost(c.baseUrl) === absHost(draft.baseUrl));
    if (conn) box.append(h("p.akb-conn", null, `마리나라 연결 「${conn.name}」 주소가 같아요`));
  }
  // 마리나라 연결 묶음(같은 키를 쓰는 모델 묶음) 중 이 계좌와 맞는 것을 미리 묶는다
  let mine = [];
  if (draft.type !== "copilot") {
    if (!cache.groups) marinaraGroups().then(() => cache.groups?.length && rerender());
    if (cache.groups && !Array.isArray(draft.groups)) {
      const others = [...state.cfg.accounts, ...(onboard.drafts || [])].filter((a) => a !== draft);
      draft.groups = cache.groups.filter((g) => groupFitsAccount(draft, g) && !others.some((a) => (a.groups || []).includes(g.id))).map((g) => g.id);
    }
    mine = (cache.groups || []).filter((g) => (draft.groups || []).includes(g.id));
    for (const g of mine) box.append(h("p.akb-conn", null, `마리나라 연결 「${g.name}」${g.apiKeyLast4 ? ` (키 …${g.apiKeyLast4})` : ""}과 묶어요${g.balanceSource ? " · 잔액은 마리나라가 확인해 줘요" : ""}`));
  }
  if (t.auto && draft.type !== "copilot") box.append(field("잔액은 어떻게 알까요?", null, chips([["auto", "자동 확인"], ["manual", "직접 적기"]], draft.mode, (v) => ((draft.mode = v), rerender()))));
  if (draft.type === "copilot") {
    box.append(field("깃허브 아이디", null, textInput(draft.copilot.user, (v) => (draft.copilot.user = v))));
    box.append(field("한 달에 쓸 수 있는 요청", "쓰는 요금제의 프리미엄 요청 수", numberInput(draft.copilot.allowance, (v) => (draft.copilot.allowance = v), "번")));
  }
  if (draft.mode === "auto") {
    const result = h("div.akb-check-slot");
    const keyField = textInput(draft.key, (v) => (draft.key = v), { type: "password", placeholder: "붙여 넣기" });
    box.append(field(draft.type === "copilot" ? "깃허브 토큰 (Plan 읽기 권한)" : draft.type === "openrouter" ? "관리용 키(Management key)" : "API 키", mine.some((g) => g.balanceSource) ? "마리나라가 잔액을 확인해 주니 비워 둬도 돼요" : null, keyField));
    box.append(
      h(
        "button.akb-linkbtn",
        {
          type: "button",
          onClick: async () => {
            draft.key = keyField.querySelector("input").value.trim();
            result.replaceChildren(h("p.akb-hint", null, "확인하는 중…"));
            try {
              const r = await fetchBalance(draft);
              draft.auto = { ...r, at: Date.now(), error: "" };
              result.replaceChildren(h("div.akb-check", null, h("i"), h("span", null, "잔액을 받아왔어요: ", h("b", null, r.currency === "REQ" ? `${num(r.balance)}번 남음` : money(r.balance, r.currency)))));
            } catch (error) {
              const message = String(error?.message || error);
              result.replaceChildren(h("div.akb-check.is-bad", null, h("i"), h("span", null, /Failed to fetch|NetworkError|Load failed/i.test(message) ? "이 사이트는 브라우저에서 잔액 묻는 걸 막아 뒀어요. 「직접 적기」로 바꿔 주세요." : message)));
            }
          },
        },
        icon("refresh", 14),
        "잔액 확인해 보기",
      ),
      result,
    );
    box.append(h("p.akb-hint", null, "키는 이 마리나라 서버에만 저장되고 잔액 확인에만 써요. 백업 파일에는 들어가지 않아요."));
  }
  if (draft.mode === "manual" && draft.type !== "copilot") {
    const unit = curSymbol(draft.currency);
    if (draft.type !== "vertex") box.append(field("통화", null, chips(CURRENCY_CHIPS, draft.currency, (v) => ((draft.currency = v), rerender()))));
    box.append(field("지금 남은 크레딧", draft.type === "vertex" ? "구글 클라우드 콘솔 → 결제 → 크레딧에서 볼 수 있어요" : null, numberInput(draft.anchor?.amount, (v) => (draft.anchor = v ? { amount: v, at: Date.now() } : null), unit)));
  }
  if (draft.type !== "copilot") {
    const unit = curSymbol(draft.mode === "auto" ? draft.auto?.currency || (draft.type === "deepseek" ? draft.currency : usesSitePricing(draft) && siteRateModeOf(draft) === "cny" ? "CNY" : "USD") : draft.currency);
    box.append(field("처음 받은 크레딧", "모르면 비워 두세요", numberInput(draft.start, (v) => (draft.start = v), unit)));
    const date = h("input", { type: "date", value: draft.expiry || "" });
    date.addEventListener("change", () => (draft.expiry = date.value));
    box.append(field("만료일", "없으면 비워 두세요", h("span.akb-inp.is-left", null, date)));
  }
  if (draft.type === "vertex") box.append(field("버텍스 지역", "global이 아니면 지역 단가(10% 비쌈)로 계산해요", chips([["global", "global"], ["regional", "개별 지역"]], draft.region, (v) => ((draft.region = v), rerender()))));
  if (!cache.connections) connections().then(() => draft.type === "newapi" && rerender());
  return box;
}

function openAccountSheet(existing, keepDraft) {
  const draft = keepDraft ? existing : null;
  if (!draft) {
    openSheet((close) => {
      const box = h("div");
      box.append(h("h3", null, "계좌 추가"), h("p.akb-help", null, "어디 크레딧인가요?"));
      const types = h("div.akb-types");
      for (const type of TYPE_ORDER)
        types.append(
          h(
            "button",
            {
              type: "button",
              onClick: () => {
                close();
                openAccountSheet(newAccount(type), true);
              },
            },
            h("i", { style: { background: TYPES[type].color } }),
            TYPES[type].label,
          ),
        );
      box.append(types, h("div.akb-acts", null, h("button.is-ghost", { type: "button", onClick: close }, "취소")));
      return box;
    });
    return;
  }
  openSheet((close) => {
    const box = h("div");
    box.append(accountForm(draft, false));
    box.append(
      h(
        "div.akb-acts",
        null,
        h("button.is-ghost", { type: "button", onClick: close }, "취소"),
        h(
          "button.is-primary",
          {
            type: "button",
            onClick: () => {
              if (!state.cfg.accounts.includes(draft)) state.cfg.accounts.push(draft);
              if (!state.cfg.rest && draft.type !== "copilot") state.cfg.rest = draft.id;
              state.cfg.setup = true;
              markDirty("cfg");
              close();
              ui.acct = draft.id;
              renderPanel();
              syncMenubar();
              refreshBalances(true).then(renderPanel);
            },
          },
          "계좌 추가",
        ),
      ),
    );
    return box;
  });
}
/* ───────────── 영수증 ───────────── */

const SECTION = {
  preset: { label: "프리셋", color: "#7a5cc7" },
  char: { label: "캐릭터 카드", color: "#2e8bc0" },
  persona: { label: "페르소나", color: "#5fb0d8" },
  lore: { label: "로어북", color: "#d0782f" },
  mem: { label: "기억·요약", color: "#c39a2c" },
  agent: { label: "에이전트 정보", color: "#1f9d74" },
  hist: { label: "대화 기록", color: "#2944a8" },
  etc: { label: "그 밖의 지시", color: "#aab3c0" },
};

function classifyTag(tag, text) {
  const t = String(tag || "").toLowerCase();
  if (/\[memory:|\[end of memory|기억 서재/i.test(text || "")) return "mem";
  if (/lore|world|^wi$|^wi_|_wi$|codex|로어|세계관/.test(t)) return "lore";
  if (/persona|^user$|user_?(info|profile|desc)|페르소나/.test(t)) return "persona";
  if (/memor|recall|summar|chapter|scene_?(sum|log)|기억|요약/.test(t)) return "mem";
  if (/agent|tracker|tracking|status|state|트래커/.test(t)) return "agent";
  if (/char|description|personality|scenario|example|dialogue|^bot|캐릭터|설정$/.test(t)) return "char";
  if (/chat_?history|history|messages|대화/.test(t)) return "hist";
  if (/system|main|instruct|rule|guide|prompt|format|style|jailbreak|nsfw|preset|지시|규칙|문체|출력/.test(t)) return "preset";
  return "etc";
}

const estimate = (text) => {
  try {
    if (typeof marinara.estimateTextTokens === "function") return marinara.estimateTextTokens(String(text || ""));
  } catch {
    /* 어림 */
  }
  return Math.ceil(String(text || "").length / 2.5);
};

function contentText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((part) => (typeof part === "string" ? part : part?.text || "")).join("\n");
  return String(content?.text || "");
}

// 보낸 프롬프트를 요소별 조각으로 나눈다(순서 유지). 시스템 글은 <태그> 단위, 나머지는 대화 기록.
function promptPieces(messages) {
  const pieces = [];
  for (const message of Array.isArray(messages) ? messages : []) {
    const text = contentText(message?.content);
    if (!text) continue;
    const role = String(message?.role || "");
    if (role !== "system" && role !== "developer") {
      pieces.push({ cat: /\[memory:/i.test(text) ? "mem" : "hist", tokens: estimate(text) });
      continue;
    }
    const tagRe = /<([\p{L}\p{N}_-]{1,60})>([\s\S]*?)<\/\1>/gu;
    let last = 0;
    let match;
    while ((match = tagRe.exec(text))) {
      const before = text.slice(last, match.index);
      if (before.trim()) pieces.push({ cat: classifyTag("", before) === "mem" ? "mem" : "preset", tokens: estimate(before) });
      pieces.push({ cat: classifyTag(match[1], match[2]), tokens: estimate(match[0]) });
      last = tagRe.lastIndex;
    }
    const rest = text.slice(last);
    if (rest.trim()) pieces.push({ cat: classifyTag("", rest) === "mem" ? "mem" : "preset", tokens: estimate(rest) });
  }
  return pieces;
}

// 조각별 토큰을 실제 입력 토큰에 맞게 늘이고, 캐시는 앞에서부터 채운다.
function inputBreakdown(messages, entry) {
  const pieces = promptPieces(messages);
  const guess = pieces.reduce((n, p) => n + p.tokens, 0);
  if (!guess || !entry) return null;
  const total = entry.inp;
  const scale = total / guess;
  let cacheLeft = entry.cache;
  const cats = {};
  for (const piece of pieces) {
    const tokens = piece.tokens * scale;
    const cached = Math.min(tokens, cacheLeft);
    cacheLeft -= cached;
    const c = (cats[piece.cat] ||= { tokens: 0, cached: 0 });
    c.tokens += tokens;
    c.cached += cached;
  }
  const price = entry.price;
  const rate = entry.rate;
  const rows = Object.entries(cats)
    .map(([cat, c]) => {
      const fresh = c.tokens - c.cached;
      const krw = price ? ((fresh * price.in + c.cached * price.cache) / 1e6) * rate : 0;
      return { cat, tokens: Math.round(c.tokens), cached: Math.round(c.cached), fresh: Math.round(fresh), krw };
    })
    .sort((a, b) => Object.keys(SECTION).indexOf(a.cat) - Object.keys(SECTION).indexOf(b.cat));
  return { rows, total, krw: rows.reduce((n, r) => n + r.krw, 0) };
}

function entryView(e) {
  const account = acctById(e[E.acct]);
  const price = priceFor(account, e[E.model], e[E.t]);
  const rate = e[E.usd] > 0 && e[E.krw] > 0 ? e[E.krw] / e[E.usd] : state.cfg.fx.usd;
  return { e, account, price, rate, inp: e[E.inp], cache: e[E.cache], cw: e[E.cw], out: e[E.out], think: e[E.think], krw: e[E.usd] < 0 ? 0 : e[E.krw], usd: Math.max(0, e[E.usd]), x: e[E.x] || {} };
}

async function openReceipt(msgId, chatId, mainKey = null) {
  chatId ||= currentChatId();
  const shell = receiptShell();
  let peek = null;
  try {
    peek = await api(`/api/chats/${encodeURIComponent(chatId)}/peek-prompt`, { method: "POST", body: { messageId: msgId } });
  } catch {
    /* 보낸 프롬프트가 없어도 금액은 보여 준다 */
  }
  if (!shell.isConnected) return;
  if (peek) {
    const chat = await chatInfo(chatId);
    const conn = chat?.connectionId ? await connectionById(chat.connectionId) : null;
    peek.maxContext = conn?.maxContext || 0;
  }
  const swipes = state.log.filter((e) => e[E.msg] === msgId && e[E.kind] === "chat").sort((a, b) => a[E.t] - b[E.t]);
  const info = peek?.generationInfo;
  let main = mainKey ? swipes.find((e) => e[E.key] === mainKey) || null : null;
  if (!main && activeSwipe.has(msgId)) main = swipes.filter((e) => (e[E.x]?.s ?? 0) === activeSwipe.get(msgId)).pop() || null;
  if (!main && info) {
    // 지금 보이는 답장(활성 리롤)의 사용량과 맞는 기록을 고른다. 같은 게 여럿이면 가장 최근 것.
    const same = swipes.filter((e) => e[E.inp] === (Number(info.tokensPrompt) || 0) && e[E.out] === outTokens(info) && e[E.cache] === (Number(info.tokensCachedPrompt) || 0));
    main = same[same.length - 1] || null;
  }
  main ||= swipes[swipes.length - 1] || null;
  if (!main && info) {
    // 확장을 깔기 전 답장: 지금 기록에는 없지만 저장된 정보로 계산해서 보여 준다.
    const chat = await chatInfo(chatId);
    const conn = chat?.connectionId ? await connectionById(chat.connectionId) : await defaultConnection();
    const acct = accountForConnection(conn);
    const account = acctById(acct);
    const inp = Number(info.tokensPrompt) || 0;
    const cachedTok = Number(info.tokensCachedPrompt) || 0;
    const out = outTokens(info);
    const dollars = costOf({ account, model: info.model, inp, cache: cachedTok, cw: Number(info.tokensCacheWritePrompt) || 0, out, t: Date.now() });
    main = [Date.now(), acct, "chat", info.model || "", inp, cachedTok, Number(info.tokensCacheWritePrompt) || 0, out, Number(info.tokensReasoning) || 0, dollars ?? -1, dollars === null ? 0 : dollars * state.cfg.fx.usd, "tmp", chatId, msgId, "", null, { d: info.durationMs, f: info.finishReason, r: info.requestCount, c: info.tokensContext, old: 1 }];
  }
  if (!main) {
    shell.replaceChildren(
      receiptHead(chatId, null, 0),
      h("div.akb-rc-sec", null, h("p.akb-empty", null, "이 답장의 사용량 기록을 찾지 못했어요. 마리나라가 사용량을 저장하지 않은 답장일 수 있어요.")),
      h("div.akb-rc-acts", null, h("button.is-primary", { type: "button", onClick: () => { closeReceipt(); ui.tab = "ledger"; openLedger("all"); } }, "API 가계부 열기")),
    );
    return;
  }
  renderReceipt(shell, { main, swipes, peek, chatId });
}

function receiptShell() {
  ui.receipt?.remove();
  const drawer = h("aside.akb-rc", { role: "dialog", "aria-label": "답장 영수증" }, h("div.akb-rc-sec", null, h("p.akb-hint", null, "영수증을 만드는 중…")));
  const wrap = h("div.akb-rc-wrap", { onClick: (event) => event.target === wrap && closeReceipt() }, drawer);
  document.body.append(wrap);
  ui.receipt = wrap;
  requestAnimationFrame(() => wrap.classList.add("is-in"));
  return drawer;
}
function closeReceipt() {
  ui.receipt?.remove();
  ui.receipt = null;
}

function receiptHead(chatId, main, swipeCount) {
  const account = main ? acctById(main[E.acct]) : null;
  const chipsBox = h("div.akb-rc-chips");
  if (main) chipsBox.append(h("span", null, `${dateText(main[E.t])} ${timeText(main[E.t])}`));
  chipsBox.append(h("span", null, account ? `${account.name} 계좌` : "계좌 없음"));
  if (main) chipsBox.append(h("span", null, shortModel(main[E.model])));
  if (main?.[E.x]?.tier) chipsBox.append(h("span.is-tier", null, TIER_LABEL[main[E.x].tier]));
  if (swipeCount > 1 && main) chipsBox.append(h("span", null, `${(main[E.x]?.s ?? swipeCount - 1) + 1}번째 리롤`));
  return h("div.akb-rc-h", null, h("div.akb-rc-top", null, h("b", null, "이 답장 영수증"), h("button.akb-x", { type: "button", "aria-label": "닫기", onClick: closeReceipt }, icon("x", 16))), h("h3", null, chatName(chatId)), chipsBox);
}

function renderReceipt(drawer, { main, swipes, peek, chatId }) {
  const mv = entryView(main);
  const turnId = main[E.turn];
  const group = turnId ? state.log.filter((e) => e[E.turn] === turnId && e !== main && e[E.kind] !== "chat") : [];
  const parts = [{ kind: "chat", krw: mv.krw }];
  for (const e of group) parts.push({ kind: kindOf(e), krw: e[E.usd] < 0 ? 0 : e[E.krw] });
  const total = parts.reduce((n, p) => n + p.krw, 0);
  const nodes = [receiptHead(chatId, main, swipes.length)];

  // 이번 턴 합계
  const byKind = {};
  for (const p of parts) byKind[p.kind] = (byKind[p.kind] || 0) + p.krw;
  const stack = h("div.akb-stack");
  for (const kind of Object.keys(KIND)) if (byKind[kind] > 0) stack.append(h("i", { style: { width: `${(byKind[kind] / (total || 1)) * 100}%`, background: KIND[kind].color } }));
  const g = turnGroups(turnId ? state.log.filter((e) => e[E.turn] === turnId) : [main]).groups[0];
  const lv = g ? turnLevel(g) : { level: "mid", ratio: 1, missCache: false };
  const base = g ? chatBaseline(g.chat) : 0;
  const compare = lv.partial
    ? "단가를 모르는 호출이 있어서 실제보다 적게 보여요"
    : !base || !total
      ? "이번 턴에 나간 돈"
      : lv.level === "hi"
        ? `평소 턴보다 ${lv.ratio.toFixed(1)}배 비싸요${lv.missCache ? ` (${MISS_WORD})` : ""}`
        : lv.level === "lo"
          ? "평소 턴보다 싸요"
          : "이 채팅 평소 턴과 비슷해요";
  const bal = mv.account && mv.account.type !== "copilot" ? balanceOf(mv.account) : null;
  nodes.push(
    h(
      "div.akb-rc-sec",
      null,
      h(
        "div.akb-rc-big",
        null,
        h("strong", null, h("i.akb-lv.is-big", { style: { background: LEVEL_COLOR[lv.level] } }), disp(total)),
        h(
          "small",
          null,
          h("span", null, `${showCny() ? won(total) : usd(total / (mv.rate || state.cfg.fx.usd))} · `, h("span", { class: lv.level === "hi" && base ? "akb-warm" : "" }, compare)),
          bal ? h("span.akb-rc-bal", null, h("b", null, `${mv.account.name} ${money(bal.amount, bal.currency)}`), " 남음") : null,
        ),
      ),
      stack,
    ),
  );

  // 돈이 나간 곳
  const where = h("div.akb-rc-sec", null, h("div.akb-rc-sh", null, h("b", null, "돈이 나간 곳"), h("small", null, "이번 턴에 돈 호출마다")));
  // 단가를 모르는 호출은 금액 대신 「단가 없음 · 단가 적기」
  const noPrice = (e) =>
    h(
      "span.akb-el-m",
      null,
      h("b.akb-bad", null, "단가 없음"),
      e ? h("button.akb-mini-link", { type: "button", onClick: () => (closeReceipt(), writePrice(e[E.acct], e[E.model])) }, "단가 적기") : null,
    );
  const elRow = (kind, title, sub, krw, entry = null) =>
    h(
      "div.akb-el",
      null,
      h("span.akb-eic", { style: { background: KIND[kind].color } }, icon(KIND[kind].icon, 17)),
      h("span.akb-el-t", null, h("b", null, title), h("small", null, sub)),
      krw === null ? noPrice(entry) : h("span.akb-el-m", null, h("b", null, disp(krw)), h("small", null, krw && total ? `${Math.round((krw / total) * 100)}%` : "")),
    );
  const subRow = (text, e) =>
    h("div.akb-el.is-sub", null, h("span"), h("span.akb-el-t", null, h("small", null, text)), e[E.usd] < 0 ? noPrice(e) : h("span.akb-el-m", null, h("b", null, disp(e[E.krw]))));
  const sumOf = (list) => (list.every((e) => e[E.usd] < 0) ? null : list.reduce((n, e) => n + (e[E.usd] < 0 ? 0 : e[E.krw]), 0));
  where.append(elRow("chat", "답장 쓰기", `${shortModel(main[E.model])}, 입력 ${num(mv.inp)} → 출력 ${num(mv.out)} 토큰${tierNote(main)}`, main[E.usd] < 0 ? null : mv.krw, main));
  const arts = group.filter((e) => kindOf(e) === "art");
  if (arts.length) {
    where.append(elRow("art", "삽화", "장면을 읽고 그림 주문서 쓰기", sumOf(arts), arts[0]));
    for (const e of arts) where.append(subRow(`${e[E.label] || "주문서 쓰기"} — ${shortModel(e[E.model])}, ${tokensText(e)}${tierNote(e)}`, e));
    where.append(h("div.akb-el.is-sub", null, h("span"), h("span.akb-el-t", null, h("small", null, "그림 그리기 — 이 가계부에 없는 곳(예: NovelAI)이면 빠져요")), h("span.akb-el-m", null, h("b.akb-muted", null, "—"))));
  }
  const agents = group.filter((x) => kindOf(x) === "agent");
  const agentNames = agents.reduce((n, e) => n + Math.max(1, String(e[E.label] || "").split(", ").filter(Boolean).length), 0);
  if (agents.length === 1 && agentNames === 1) where.append(elRow("agent", agents[0][E.label] || "에이전트", `${shortModel(agents[0][E.model])}, ${tokensText(agents[0])}${tierNote(agents[0])}`, sumOf(agents), agents[0]));
  else if (agents.length) {
    where.append(elRow("agent", `에이전트 ${agentNames}개`, "이번 턴에 같이 돈 에이전트", sumOf(agents), agents[0]));
    for (const e of agents) where.append(subRow(`${e[E.label] || "에이전트"} — ${shortModel(e[E.model])}, ${tokensText(e)}${tierNote(e)}`, e));
  }
  const mems = group.filter((e) => kindOf(e) === "memory");
  if (mems.length) {
    const calls = mems.reduce((n, e) => n + (e[E.x]?.calls || 0), 0);
    where.append(elRow("memory", "기억서재", `${shortModel(mems[0][E.model])}, 이번 턴 ${calls}번 호출${mems.some((e) => e[E.x]?.est) ? ", 일부 어림" : ""}`, sumOf(mems), mems[0]));
  }
  for (const e of group.filter((x) => kindOf(x) === "ext")) where.append(elRow("ext", e[E.label] || "다른 확장", `${shortModel(e[E.model])}, ${tokensText(e)}`, e[E.usd] < 0 ? null : e[E.krw], e));
  if (!turnId) where.append(h("p.akb-hint", null, main[E.x]?.old || main[E.x]?.b ? "이 답장은 이 기기에서 보낸 게 아니어서 에이전트·기억서재 몫은 나눠 볼 수 없어요." : ""));
  nodes.push(where);

  // 답장 입력은 어디서 왔나 (접고 펴기)
  const isPerCall = (mv.price?.perCall || 0) > 0;
  const breakdown = peek?.messages && !isPerCall ? inputBreakdown(peek.messages, mv) : null;
  const inputKrw = mv.price && !isPerCall ? (((mv.inp - mv.cache - mv.cw) * mv.price.in + mv.cache * mv.price.cache + mv.cw * mv.price.cw) / 1e6) * mv.rate : 0;
  const open = !state.cfg.foldInput;
  const inSec = h("div.akb-rc-sec");
  const head = h(
    "button.akb-fold",
    {
      type: "button",
      "aria-expanded": String(open),
      onClick: () => {
        state.cfg.foldInput = !state.cfg.foldInput;
        markDirty("cfg");
        renderReceipt(drawer, { main, swipes, peek, chatId });
      },
    },
    h("b", null, `답장 입력 ${num(mv.inp)} 토큰은 어디서 왔나`),
    h("span", null, disp(inputKrw), h("i", null, open ? "▴" : "▾")),
  );
  inSec.append(head);
  if (isPerCall) inSec.append(h("p.akb-hint", null, `이 모델은 토큰 수와 무관하게 요청 1회당 ${(() => { const ps = priceShown(mv.account); return `${ps.sym}${round4(mv.price.perCall / ps.div)}`; })()} 고정 과금이에요.`));
  else if (!breakdown) inSec.append(h("p.akb-hint", null, "이 답장의 보낸 프롬프트가 저장돼 있지 않아서 요소별로 나눌 수 없어요."));
  else if (!open) {
    const mix = h("div.akb-mix");
    for (const row of breakdown.rows) mix.append(h("i", { style: { width: `${(row.tokens / (breakdown.total || 1)) * 100}%`, background: SECTION[row.cat].color } }));
    const topRow = [...breakdown.rows].sort((a, b) => b.krw - a.krw)[0];
    inSec.append(mix, h("p.akb-one", null, topRow && breakdown.krw > 0 ? [`${josa(SECTION[topRow.cat].label, "이", "가")} 입력 돈의 `, h("b", null, `${Math.round((topRow.krw / breakdown.krw) * 100)}%`), "예요. 펼치면 요소별로 볼 수 있어요."] : "펼치면 요소별로 볼 수 있어요."));
  } else {
    inSec.append(h("div.akb-src-legend", null, h("span", null, h("i.is-cache"), "캐시로 읽음 (싸요)"), h("span", null, h("i.is-new"), mv.price && mv.price.cache > 0 ? `새로 읽음 (${Math.round(mv.price.in / mv.price.cache)}배 비싸요)` : "새로 읽음")));
    let offset = 0;
    for (const row of breakdown.rows) {
      const color = SECTION[row.cat].color;
      const w = (row.tokens / (breakdown.total || 1)) * 100;
      const cw = (row.cached / (breakdown.total || 1)) * 100;
      inSec.append(
        h(
          "div.akb-src",
          null,
          h("span.akb-src-n", null, h("i", { style: { background: color } }), SECTION[row.cat].label),
          h(
            "span.akb-src-bar",
            null,
            h("u", { style: { left: `${offset}%`, width: `${cw}%`, background: color } }),
            h("s", { style: { left: `${offset + cw}%`, width: `${w - cw}%`, background: color } }),
            h("em", null, num(row.tokens)),
          ),
          h("span.akb-src-w", null, disp(row.krw), h("small", null, row.fresh <= 1 ? "전부 캐시" : row.cached <= 1 ? "전부 새로" : `${num(row.fresh)} 새로`)),
        ),
      );
      offset += w;
    }
    const top = [...breakdown.rows].sort((a, b) => b.krw - a.krw)[0];
    if (top && breakdown.krw > 0)
      inSec.append(
        h(
          "p.akb-tip",
          null,
          `입력 돈 약 ${disp(breakdown.krw)} 중 `,
          h("b", null, `${disp(top.krw)}이 ${SECTION[top.cat].label}`),
          `이에요.${top.fresh > top.cached ? ` 그중 캐시가 안 된 ${num(top.fresh)} 토큰이 대부분이에요.` : ""}${breakdown.rows.some((r) => r.cat !== top.cat && r.fresh <= 1 && r.tokens > 0) ? " 앞부분은 캐시 덕분에 거의 공짜예요." : ""}`,
        ),
      );
    inSec.append(h("p.akb-hint", null, "요소별 금액은 실제로 보낸 프롬프트를 나눠서 어림한 값이에요. 합계는 정확해요."));
  }
  nodes.push(inSec);

  // 답장 출력
  const outKrw = mv.price && !isPerCall ? ((mv.out * mv.price.out) / 1e6) * mv.rate : 0;
  const outSec = h("div.akb-rc-sec", null, h("div.akb-rc-sh", null, h("b", null, `답장 출력 ${num(mv.out)} 토큰`), isPerCall ? h("small", null, "회당 고정 과금에 포함") : mv.price && mv.price.in > 0 ? h("small", null, `출력은 입력보다 ${Math.round(mv.price.out / mv.price.in)}배 비싸요`) : null));
  const outBox = h("div.akb-out");
  if (mv.think > 0 && mv.think < mv.out) {
    const thinkKrw = (outKrw * mv.think) / mv.out;
    outBox.append(h("div", null, h("p", null, h("i", { style: { background: "#7a5cc7" } }), "생각"), h("b", null, disp(thinkKrw)), h("small", null, `${num(mv.think)} 토큰`)));
    outBox.append(h("div", null, h("p", null, h("i", { style: { background: "#2944a8" } }), "본문"), h("b", null, disp(outKrw - thinkKrw)), h("small", null, `${num(mv.out - mv.think)} 토큰`)));
  } else outBox.append(h("div", null, h("p", null, h("i", { style: { background: "#2944a8" } }), "출력 (생각 포함)"), h("b", null, disp(outKrw)), h("small", null, `${num(mv.out)} 토큰`)));
  outSec.append(outBox);
  nodes.push(outSec);

  // 리롤
  if (swipes.length > 1) {
    const rerollOpen = ui.rerollOpen;
    let sum = 0;
    let agentSum = 0;
    for (const s of swipes) {
      sum += s[E.usd] < 0 ? 0 : s[E.krw];
      if (s[E.turn]) for (const e of state.log) if (e[E.turn] === s[E.turn] && e[E.kind] !== "chat") agentSum += e[E.usd] < 0 ? 0 : e[E.krw];
    }
    const sec = h("div.akb-rc-fold");
    sec.append(h("button.akb-fold", { type: "button", "aria-expanded": String(!!rerollOpen), onClick: () => ((ui.rerollOpen = !rerollOpen), renderReceipt(drawer, { main, swipes, peek, chatId })) }, h("span", null, `이 자리 리롤 ${swipes.length}번, ${disp(sum + agentSum)}`), h("i", null, rerollOpen ? "▴" : "▾")));
    if (rerollOpen) {
      const line = h("div.akb-tline");
      swipes.forEach((s, i) => {
        const miss = s[E.inp] > 2000 && !s[E.cache];
        line.append(h("div.akb-att" + (s === main ? ".is-now" : miss ? ".is-miss" : ""), null, h("span.akb-att-d", null, String(i + 1)), h("b", null, s[E.usd] < 0 ? "—" : disp(s[E.krw])), h("small", null, `${timeText(s[E.t])}${s === main ? ", 지금" : ""}`), miss ? h("em", null, MISS_WORD) : null));
      });
      sec.append(line, h("div.akb-rsum", null, h("span", null, "이 자리에서 쓴 돈"), h("b", null, agentSum ? `${disp(sum)} + 에이전트 등 ${disp(agentSum)} = ${disp(sum + agentSum)}` : disp(sum))));
    }
    nodes.push(sec);
  }

  // 자세한 정보
  const infoOpen = ui.infoOpen;
  const info = h("div.akb-rc-fold");
  info.append(h("button.akb-fold", { type: "button", "aria-expanded": String(!!infoOpen), onClick: () => ((ui.infoOpen = !infoOpen), renderReceipt(drawer, { main, swipes, peek, chatId })) }, h("span", null, "자세한 정보 (응답 시간, 환율, 단가)"), h("i", null, infoOpen ? "▴" : "▾")));
  if (infoOpen) {
    const x = mv.x || {};
    const sec = (x.d || 0) / 1000;
    const grid = h("div.akb-info");
    const cell = (k, v) => grid.append(h("div", null, h("span", null, k), h("b", null, v)));
    cell("응답 시간", sec ? `${sec.toFixed(1)}초` : "—");
    cell("초당 출력", sec ? `${num(mv.out / sec)} 토큰` : "—");
    cell("끝난 이유", x.f ? (/stop|end_turn|STOP/i.test(x.f) ? "정상 완료" : /length|max/i.test(x.f) ? "길이 제한" : x.f) : "—");
    cell("요청 횟수", x.r ? `${x.r}번` : "—");
    cell("환율", `${num(mv.rate)}원`);
    cell("단가", mv.price ? (() => { const ps = priceShown(mv.account); const f = (v) => `${ps.sym}${round4(v / ps.div)}`; return mv.price.perCall > 0 ? `${mv.price.label || ""} 회당 ${f(mv.price.perCall)}` : `${mv.price.label || ""} ${f(mv.price.in)}/${f(mv.price.cache)}/${f(mv.price.out)}`; })() : "없음");
    info.append(grid);
    if (x.c && peek?.generationInfo) {
      const max = Number(peek?.maxContext || 0);
      if (max > 0) info.append(h("div.akb-ctx", null, h("div", null, h("i", { style: { width: `${clamp((x.c / max) * 100, 1, 100)}%` } })), h("p", null, h("span", null, `보낸 내용 ${num(x.c)} 토큰`), h("span", null, `최대 ${num(max)} 중 ${Math.round((x.c / max) * 100)}%`))));
    }
  }
  nodes.push(info);

  nodes.push(
    h(
      "div.akb-rc-acts",
      null,
      h(
        "button.is-ghost",
        {
          type: "button",
          onClick: () => {
            const lines = [`[API 가계부 영수증] ${chatName(chatId)} ${dateText(main[E.t])} ${timeText(main[E.t])}`, `이번 턴 ${disp(total)}`];
            lines.push(`- 답장 쓰기 ${shortModel(main[E.model])} 입력 ${num(mv.inp)}(캐시 ${num(mv.cache)}) → 출력 ${num(mv.out)}: ${disp(mv.krw)}`);
            for (const e of group) lines.push(`- ${e[E.label] || KIND[kindOf(e)].label} ${tokensText(e)}: ${e[E.usd] < 0 ? "단가 없음" : disp(e[E.krw])}`);
            if (breakdown) for (const r of breakdown.rows) lines.push(`  · ${SECTION[r.cat].label} ${num(r.tokens)} 토큰: ${disp(r.krw)}`);
            navigator.clipboard?.writeText(lines.join("\n")).then(() => showToast("영수증을 복사했어요", "메모나 메신저에 붙여 넣을 수 있어요."));
          },
        },
        icon("copy", 15),
        "글로 복사",
      ),
      h(
        "button.is-primary",
        {
          type: "button",
          onClick: () => {
            closeReceipt();
            ui.tab = "ledger";
            openLedger(main[E.acct] || "all");
          },
        },
        "가계부에서 보기",
      ),
    ),
  );
  drawer.replaceChildren(...nodes);
}
/* ───────────── 크레딧 여러 개를 한 계좌로 (버텍스 계정 여러 개를 중계로 묶어 쓸 때) ───────────── */

// account.credits = [{ id, name, project, start, expiry, anchor: { amount, at }, mon: { json, project, days: { "YYYY-MM-DD": tokens }, at, error } }]
// account.split  = "monitor" | "even" | "main" | "sum",  account.mainCredit = 크레딧 id
const isPool = (account) => Array.isArray(account?.credits) && account.credits.length >= 2;
const SPLIT_LABEL = { monitor: "모니터링 비율", even: "똑같이", main: "주로 쓰는 것부터", sum: "합계만" };
const CREDIT_COLORS = ["#2944a8", "#2e8bc0", "#7a5cc2", "#c49a28", "#1f9d74", "#d9772b", "#d65545", "#5e6876"];

const expiryEnd = (credit) => (credit.expiry ? new Date(`${credit.expiry}T23:59:59`).getTime() : Infinity);
const hasMon = (credit) => !!credit.mon?.json;

function splitMode(account) {
  const mode = account.split || (account.credits.every(hasMon) ? "monitor" : "even");
  return SPLIT_LABEL[mode] ? mode : "even";
}

// 한 순간(t)에 크레딧마다 몇 %씩 나눌지
function creditWeights(account, t, balances) {
  const mode = splitMode(account);
  const alive = account.credits.filter((c) => expiryEnd(c) >= t && (!c.anchor || c.anchor.at > t || (balances.get(c.id) ?? 0) > 0));
  const pool = alive.length ? alive : account.credits;
  const w = new Map();
  if (mode === "main") {
    const first = pool.find((c) => c.id === account.mainCredit) || pool[0];
    w.set(first.id, 1);
    return w;
  }
  if (mode === "monitor") {
    const day = dayKey(t);
    const known = pool.filter((c) => Number.isFinite(c.mon?.days?.[day]));
    const sum = known.reduce((n, c) => n + c.mon.days[day], 0);
    if (known.length && sum > 0) {
      // 숫자가 없는 크레딧은 아는 크레딧들의 평균 몫으로 어림
      const avg = sum / known.length;
      let total = 0;
      for (const c of pool) {
        const v = Number.isFinite(c.mon?.days?.[day]) ? c.mon.days[day] : avg;
        w.set(c.id, v);
        total += v;
      }
      for (const [k, v] of w) w.set(k, total > 0 ? v / total : 1 / pool.length);
      return w;
    }
  }
  for (const c of pool) w.set(c.id, 1 / pool.length);
  return w;
}

// 기록을 시간 순서대로 따라가며 크레딧마다 잔액을 계산한다. (계좌 통화 기준)
const poolMemo = { key: "", value: null };
function poolState(account) {
  const key = `${account.id}|${state.log.length}|${state.log.length ? state.log[state.log.length - 1][E.t] : 0}|${JSON.stringify(account.credits.map((c) => [c.anchor, c.expiry, c.mon?.at]))}|${splitMode(account)}|${account.mainCredit}`;
  if (poolMemo.key === key) return poolMemo.value;
  const balances = new Map(account.credits.map((c) => [c.id, c.anchor ? c.anchor.amount : 0]));
  const spentBy = new Map(account.credits.map((c) => [c.id, 0]));
  const weekBy = new Map(account.credits.map((c) => [c.id, 0]));
  const todayBy = new Map(account.credits.map((c) => [c.id, 0]));
  const firstAnchor = Math.min(...account.credits.map((c) => c.anchor?.at ?? Infinity));
  const weekAgo = Date.now() - 7 * 86400000;
  const today = dayStart(dayKey(Date.now()));
  for (const e of state.log) {
    if (e[E.acct] !== account.id || e[E.usd] < 0) continue;
    const t = e[E.t];
    const amount = krwToAccount(e[E.krw], account);
    const weights = creditWeights(account, t, balances);
    for (const [id, share] of weights) {
      const part = amount * share;
      if (t >= weekAgo) weekBy.set(id, weekBy.get(id) + part);
      if (t >= today) todayBy.set(id, todayBy.get(id) + part);
      const credit = account.credits.find((c) => c.id === id);
      if (!credit?.anchor || t <= credit.anchor.at || t < firstAnchor) continue;
      spentBy.set(id, spentBy.get(id) + part);
      balances.set(id, balances.get(id) - part);
    }
  }
  const value = { balances, spentBy, weekBy, todayBy };
  poolMemo.key = key;
  poolMemo.value = value;
  return value;
}

function poolBalance(account) {
  const { balances } = poolState(account);
  const known = account.credits.filter((c) => c.anchor);
  if (!known.length) return null;
  const amount = known.reduce((n, c) => n + balances.get(c.id), 0);
  return { amount, currency: account.currency, at: Date.now(), auto: false, pool: true };
}
const poolStart = (account) => account.credits.reduce((n, c) => n + (Number(c.start) || 0), 0);

// 크레딧 하나: 남은 돈, 지금 속도로 바닥나는 날, 만료 전에 다 쓰는지
function creditInfo(account, credit) {
  const { balances, weekBy } = poolState(account);
  const amount = credit.anchor ? balances.get(credit.id) : null;
  const perDay = (weekBy.get(credit.id) || 0) / 7;
  const days = amount !== null && perDay > 0 ? amount / perDay : null;
  const expiry = expiryEnd(credit);
  const leftover = amount !== null && amount > 0 && expiry < Infinity && days !== null && Date.now() + days * 86400000 > expiry;
  return { amount, perDay, days, expiry, leftover };
}

// 가장 먼저 끝나는 크레딧(만료일 기준, 아직 남은 것 중)
function firstExpiring(account) {
  return account.credits
    .filter((c) => expiryEnd(c) < Infinity && expiryEnd(c) > Date.now() && (creditInfo(account, c).amount ?? 1) > 0)
    .sort((a, b) => expiryEnd(a) - expiryEnd(b))[0] || null;
}

/* ───── 크레딧 추가·빼기 ───── */

function addCredit(account) {
  if (!isPool(account)) {
    account.credits = [{ id: uid(), name: `${account.name} ①`, project: account.project || "", start: Number(account.start) || 0, expiry: account.expiry || "", anchor: account.anchor || null, mon: account.mon || null }];
    delete account.mon;
    delete account.project;
  }
  const n = account.credits.length + 1;
  account.credits.push({ id: uid(), name: `${account.name} ${"①②③④⑤⑥⑦⑧⑨⑩"[n - 1] || n}`, project: "", start: 0, expiry: "", anchor: null, mon: null });
  markDirty("cfg");
}

function removeCredit(account, creditId) {
  account.credits = account.credits.filter((c) => c.id !== creditId);
  if (account.credits.length === 1) {
    // 하나만 남으면 원래 화면으로: 남은 크레딧 값을 계좌로 돌려놓는다
    const last = account.credits[0];
    account.start = last.start;
    account.expiry = last.expiry;
    account.anchor = last.anchor;
    if (last.mon) account.mon = last.mon;
    if (last.project) account.project = last.project;
    delete account.credits;
    delete account.split;
    delete account.mainCredit;
  }
  markDirty("cfg");
}

/* ───────────── 구글 모니터링 (모니터링 뷰어 권한 서비스 계정) ───────────── */

const monTokens = new Map(); // client_email → { token, exp }

function parseServiceJson(text) {
  let json;
  try {
    json = JSON.parse(String(text || "").trim());
  } catch {
    throw Error("json 형식이 아니에요. 파일 내용을 { 부터 } 까지 통째로 넣어 주세요");
  }
  if (json?.type !== "service_account" || !json.client_email || !json.private_key) throw Error("서비스 계정 json이 아니에요 (client_email, private_key가 없어요)");
  return json;
}

const b64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const b64urlText = (text) => b64url(new TextEncoder().encode(text));

async function monAccessToken(sa) {
  const hit = monTokens.get(sa.client_email);
  if (hit && hit.exp > Date.now() + 60000) return hit.token;
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const aud = sa.token_uri || "https://oauth2.googleapis.com/token";
  const unsigned = `${b64urlText(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64urlText(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/monitoring.read", aud, iat: now, exp: now + 3600 }))}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  let response;
  try {
    response = await ownFetch(aud, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${unsigned}.${b64url(sig)}`,
    });
  } catch {
    throw Error("브라우저에서 구글 로그인 서버에 접속하지 못했어요 (막혔거나 인터넷 문제)");
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) throw Error(`구글 로그인 실패: ${body.error_description || body.error || `HTTP ${response.status}`}`);
  monTokens.set(sa.client_email, { token: body.access_token, exp: Date.now() + (Number(body.expires_in) || 3600) * 1000 });
  return body.access_token;
}

// 프로젝트의 버텍스 토큰 수를 한 시간 단위로 받아 하루(한국 날짜)씩 더한다
async function readMonitoring(credit, days = 3) {
  const sa = parseServiceJson(credit.mon.json);
  const project = credit.project || sa.project_id;
  if (!project) throw Error("프로젝트 ID를 알 수 없어요");
  const token = await monAccessToken(sa);
  const end = new Date();
  const start = new Date(dayStart(dayKey(Date.now() - (days - 1) * 86400000)));
  const params = new URLSearchParams({
    filter: 'metric.type="aiplatform.googleapis.com/publisher/online_serving/token_count"',
    "interval.startTime": start.toISOString(),
    "interval.endTime": end.toISOString(),
    "aggregation.alignmentPeriod": "3600s",
    "aggregation.perSeriesAligner": "ALIGN_SUM",
    "aggregation.crossSeriesReducer": "REDUCE_SUM",
    pageSize: "1000",
  });
  const totals = {};
  let pageToken = "";
  for (let page = 0; page < 5; page++) {
    if (pageToken) params.set("pageToken", pageToken);
    let response;
    try {
      response = await ownFetch(`https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(project)}/timeSeries?${params}`, { headers: { Authorization: `Bearer ${token}` } });
    } catch {
      throw Error("브라우저에서 구글 모니터링에 접속하지 못했어요");
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(`모니터링 읽기 실패: ${body.error?.message || `HTTP ${response.status}`}`);
    for (const series of body.timeSeries || []) {
      for (const point of series.points || []) {
        const t = Date.parse(point.interval?.startTime || point.interval?.endTime || "");
        const v = Number(point.value?.int64Value ?? point.value?.doubleValue ?? 0);
        if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
        const k = dayKey(t);
        totals[k] = (totals[k] || 0) + v;
      }
    }
    pageToken = body.nextPageToken || "";
    if (!pageToken) break;
  }
  // 받은 날짜는 0 이라도 적어 둔다 (그날 안 썼다는 뜻)
  for (let t = start.getTime(); t <= Date.now(); t += 86400000) totals[dayKey(t)] ||= 0;
  return { project, totals };
}

async function syncMonitoring(account, credit, { full = false } = {}) {
  if (!hasMon(credit)) return false;
  try {
    const { project, totals } = await readMonitoring(credit, full || !credit.mon.at ? 30 : 3);
    credit.mon.days = { ...(credit.mon.days || {}), ...totals };
    // 62일보다 오래된 날짜는 지운다
    const cutoff = dayKey(Date.now() - KEEP_DAYS * 86400000);
    for (const k of Object.keys(credit.mon.days)) if (k < cutoff) delete credit.mon.days[k];
    credit.mon.project = project;
    credit.mon.at = Date.now();
    credit.mon.error = null;
    if (!credit.project) credit.project = project;
    markDirty("cfg");
    return true;
  } catch (error) {
    credit.mon.error = String(error?.message || error);
    credit.mon.errAt = Date.now();
    markDirty("cfg");
    return false;
  }
}

let monBusy = false;
async function syncAllMonitoring(force = false) {
  if (monBusy || !state.cfg?.setup) return;
  monBusy = true;
  try {
    for (const account of state.cfg.accounts) {
      const holders = isPool(account) ? account.credits : hasMon(account) ? [account] : [];
      for (const credit of holders) {
        if (!hasMon(credit)) continue;
        if (!force && credit.mon.at && Date.now() - credit.mon.at < 10 * 60000) continue;
        if (!force && credit.mon.errAt && Date.now() - credit.mon.errAt < 30 * 60000) continue;
        await syncMonitoring(account, credit);
      }
    }
    notifyChange();
  } finally {
    monBusy = false;
  }
}

/* ───────────── 화면: 첫 화면 크레딧 카드 ───────────── */

function creditCards(account) {
  const box = h("div.akb-credits");
  account.credits.forEach((credit, i) => {
    const info = creditInfo(account, credit);
    const start = Number(credit.start) || 0;
    const pct = info.amount !== null && start > 0 ? clamp(Math.round((info.amount / start) * 100), 0, 100) : null;
    const expiryText = credit.expiry ? `${dateText(expiryEnd(credit))} 만료` : "만료일 없음";
    box.append(
      h(
        "div.akb-cr",
        null,
        h(
          "div.akb-cr-top",
          null,
          h("b", null, credit.name),
          credit.project ? h("small", null, credit.project) : null,
          h("strong", null, info.amount === null ? "잔액을 적어 주세요" : money(info.amount, account.currency)),
          h("button.akb-mini-link", { type: "button", onClick: () => openCreditFix(account, credit) }, "수정"),
        ),
        h("div.akb-cr-bar", null, h("i", { style: { width: `${pct ?? 0}%`, background: CREDIT_COLORS[i % CREDIT_COLORS.length] } })),
        h(
          "div.akb-cr-meta",
          null,
          h("span", null, start > 0 && pct !== null ? `${money(start, account.currency)} 중 ${pct}%` : start > 0 ? `처음 ${money(start, account.currency)}` : "처음 받은 금액을 설정에서 적어 주세요"),
          h("span" + (info.leftover ? ".is-warn" : ""), null, info.leftover ? `${expiryText} · 다 못 쓰고 남을 것 같아요` : expiryText),
        ),
      ),
    );
  });
  return box;
}

function poolSub(account, bal) {
  const parts = [];
  if (account.currency === "KRW") parts.push(usd(bal.amount / state.cfg.fx.usd));
  else parts.push(`약 ${won(toKrw(bal.amount, account.currency))}`);
  const first = firstExpiring(account);
  parts.push(`크레딧 ${account.credits.length}개 합계${first ? ` · 가장 먼저 끝나는 건 ${dateText(expiryEnd(first))} (D-${Math.max(0, Math.ceil((expiryEnd(first) - Date.now()) / 86400000))})` : ""}`);
  return parts.join(", ");
}

/* ───────────── 화면: 크레딧 잔액 수정 시트 ───────────── */

function openCreditFix(account, credit) {
  openSheet((close) => {
    const info = creditInfo(account, credit);
    const input = h("input", { type: "number", inputmode: "decimal", step: "any", placeholder: info.amount !== null ? String(Math.round(info.amount)) : "" });
    const cmp = h("div.akb-cmp");
    const update = () => {
      const v = Number(input.value);
      cmp.replaceChildren(
        ...[
          h("div", null, h("span", null, "지금까지 계산한 잔액"), h("b", null, info.amount !== null ? money(info.amount, account.currency) : "없음")),
          h("div", null, h("span", null, "콘솔 잔액"), h("b", null, input.value ? money(v, account.currency) : "—")),
          info.amount !== null && input.value ? h("div.is-diff", null, h("span", null, "차이"), h("b", null, `${v - info.amount >= 0 ? "+" : "−"}${money(Math.abs(v - info.amount), account.currency)}`)) : null,
        ].filter(Boolean),
      );
    };
    input.addEventListener("input", update);
    update();
    const save = () => {
      const v = Number(input.value);
      if (!input.value || !Number.isFinite(v)) return input.focus();
      const at = Date.now();
      state.fixes.push({ t: at, acct: account.id, credit: credit.id, name: credit.name, calc: info.amount !== null ? Math.round(info.amount * 100) / 100 : v, actual: v });
      credit.anchor = { amount: v, at };
      if (!credit.start) credit.start = v;
      markDirty("fixes", "cfg");
      close();
      renderPanel();
      syncMenubar();
    };
    input.addEventListener("keydown", (event) => event.key === "Enter" && save());
    requestAnimationFrame(() => input.focus());
    return h(
      "div",
      null,
      h("h3", null, `${credit.name} 잔액 수정`),
      h("p.akb-help", null, "이 계정의 구글 클라우드 콘솔 → 결제 → 크레딧 화면에 보이는 남은 금액을 적어 주세요. 이 값부터 다시 계산해요."),
      h("div.akb-bigin", null, input, h("em", null, curSymbol(account.currency))),
      cmp,
      h("div.akb-acts", null, h("button.is-ghost", { type: "button", onClick: close }, "취소"), h("button.is-primary", { type: "button", onClick: save }, "이 금액으로 수정")),
    );
  });
}

/* ───────────── 화면: 설정의 크레딧 칸 ───────────── */

function creditSection(account) {
  const sec = h("section.akb-sec", null, h("h3", null, "크레딧"), h("p.akb-hint", null, "중계 서버에 물린 계정마다 크레딧 한 칸이에요. 모니터링 뷰어용 json을 넣으면 그 프로젝트가 실제로 쓴 비율대로 나눠요."));
  account.credits.forEach((credit, i) => {
    const info = creditInfo(account, credit);
    sec.append(
      h(
        "div.akb-cr.is-edit",
        null,
        h(
          "div.akb-cr-top",
          null,
          h("i.akb-cr-dot", { style: { background: CREDIT_COLORS[i % CREDIT_COLORS.length] } }),
          h("b", null, credit.name),
          credit.project ? h("small", null, credit.project) : null,
          h("strong", null, info.amount === null ? "잔액 없음" : money(info.amount, account.currency)),
          h("button.akb-mini-link", { type: "button", onClick: () => openCreditFix(account, credit) }, "수정"),
          h("button.akb-del", { type: "button", "aria-label": "크레딧 빼기", title: "크레딧 빼기", onClick: () => (removeCredit(account, credit.id), renderPanel(), syncMenubar()) }, icon("x", 13)),
        ),
        field("이름", null, textInput(credit.name, (v) => ((credit.name = v || credit.name), saveCfg(), renderPanel()))),
        field("처음 받은 크레딧", null, numberInput(credit.start, (v) => ((credit.start = v), saveCfg(), renderPanel()), curSymbol(account.currency))),
        field("만료일", null, textInput(credit.expiry, (v) => ((credit.expiry = v), saveCfg(), renderPanel()), { type: "date" })),
        monRow(account, credit, "모니터링 뷰어용 json을 넣으면 실제 비율로 나눠요"),
      ),
    );
  });
  sec.append(h("button.akb-linkbtn", { type: "button", onClick: () => (addCredit(account), renderPanel()) }, icon("plus", 14), "크레딧 추가"));
  const mode = splitMode(account);
  sec.append(
    h(
      "div.akb-field.is-stack",
      null,
      h("label", null, "쓴 돈을 크레딧에 어떻게 나눌까요?", h("small", null, "중계가 어느 키로 보냈는지 직접은 알 수 없어서, 모니터링 비율이 가장 정확해요")),
      chips(Object.entries(SPLIT_LABEL), mode, (v) => ((account.split = v), saveCfg(), renderPanel(), syncMenubar())),
    ),
  );
  if (mode === "main")
    sec.append(
      field(
        "주로 쓰는 크레딧",
        "이 크레딧에서 먼저 빼고, 바닥나면 다음 크레딧에서 빼요",
        chips(
          account.credits.map((c) => [c.id, c.name]),
          account.mainCredit || account.credits[0].id,
          (v) => ((account.mainCredit = v), saveCfg(), renderPanel()),
        ),
      ),
    );
  // 오늘 나눈 비율
  const { todayBy } = poolState(account);
  let shares = account.credits.map((c) => todayBy.get(c.id) || 0);
  let label = "오늘 쓴 돈을 이렇게 나눴어요";
  if (!shares.some((v) => v > 0)) {
    const w = creditWeights(account, Date.now(), poolState(account).balances);
    shares = account.credits.map((c) => w.get(c.id) || 0);
    label = "지금 쓰면 이렇게 나눠요";
  }
  const total = shares.reduce((a, b) => a + b, 0) || 1;
  sec.append(
    h("p.akb-hint.is-tight", null, label),
    h("div.akb-share", null, ...account.credits.map((c, i) => h("i", { style: { width: `${(shares[i] / total) * 100}%`, background: CREDIT_COLORS[i % CREDIT_COLORS.length] } }))),
    h("div.akb-share-leg", null, ...account.credits.map((c, i) => h("span", null, h("i", { style: { background: CREDIT_COLORS[i % CREDIT_COLORS.length] } }), `${c.name} ${Math.round((shares[i] / total) * 100)}%`))),
    h("div.akb-warnbox", null, "모니터링 뷰어 권한만 있는 json을 넣어 주세요. json은 이 마리나라 서버에만 저장되고 백업 파일에는 들어가지 않아요."),
  );
  return sec;
}

// 모니터링 연결 상태 한 줄 (크레딧 칸, 계좌 하나일 때 계좌 칸에서 같이 쓴다)
function monRow(account, holder, emptyHint) {
  const mon = holder.mon;
  const status = !hasMon(holder)
    ? h("span.akb-monst.is-none", null, "json 없음")
    : mon.error
      ? h("span.akb-monst.is-bad", null, "읽기 실패")
      : mon.at
        ? h("span.akb-monst.is-ok", null, "모니터링 연결됨")
        : h("span.akb-monst", null, "확인 중…");
  const todayTokens = mon?.days?.[dayKey(Date.now())];
  return h(
    "div.akb-mon",
    null,
    h(
      "span",
      null,
      status,
      mon?.error ? h("small.akb-bad", null, mon.error) : mon?.at ? h("small", null, `${holder.project ? `${holder.project} · ` : ""}오늘 토큰 ${num(todayTokens || 0)} · ${agoText(mon.at)} 읽음`) : !hasMon(holder) ? h("small", null, emptyHint) : null,
    ),
    h(
      "span.akb-mon-btns",
      null,
      hasMon(holder) ? h("button.akb-mini-link", { type: "button", onClick: async (event) => ((event.currentTarget.textContent = "읽는 중…"), await syncMonitoring(account, holder, { full: true }), notifyChange(), renderPanel()) }, "연결 시험") : null,
      hasMon(holder) && !isPool(account)
        ? h("button.akb-mini-link", { type: "button", onClick: () => (delete account.mon, markDirty("cfg"), renderPanel()) }, "빼기")
        : null,
      h("button.akb-mini-link", { type: "button", onClick: () => openJsonSheet(account, holder) }, hasMon(holder) ? "json 바꾸기" : "json 넣기"),
    ),
  );
}

function openJsonSheet(account, credit) {
  openSheet((close) => {
    const area = h("textarea.akb-json", { rows: 7, placeholder: '{\n  "type": "service_account",\n  "project_id": "...",\n  ...\n}', spellcheck: "false" });
    const file = h("input", { type: "file", accept: ".json,application/json" });
    file.addEventListener("change", async () => {
      const f = file.files?.[0];
      if (f) area.value = await f.text();
    });
    const msg = h("p.akb-help");
    const saveBtn = h("button.is-primary", { type: "button" }, "저장하고 연결 시험");
    saveBtn.addEventListener("click", async () => {
      let sa;
      try {
        sa = parseServiceJson(area.value);
      } catch (error) {
        msg.textContent = error.message;
        msg.className = "akb-help akb-bad";
        return;
      }
      credit.mon = { json: area.value.trim(), project: sa.project_id || "", days: {}, at: null, error: null };
      if (!credit.project) credit.project = sa.project_id || "";
      markDirty("cfg");
      saveBtn.disabled = true;
      msg.textContent = "구글 모니터링에 연결해 보는 중…";
      msg.className = "akb-help";
      const ok = await syncMonitoring(account, credit, { full: true });
      saveBtn.disabled = false;
      notifyChange();
      if (!ok) {
        msg.textContent = `${credit.mon.error} — json은 저장했어요.${isPool(account) ? " 연결될 때까지 이 크레딧은 「똑같이」로 어림해요." : ""}`;
        msg.className = "akb-help akb-bad";
        return;
      }
      close();
      renderPanel();
    });
    return h(
      "div",
      null,
      h("h3", null, `${credit.name || account.name} 모니터링 json`),
      h("p.akb-help", null, "모니터링 뷰어 권한만 있는 서비스 계정 json 파일을 고르거나, 내용을 { 부터 } 까지 통째로 붙여 넣어 주세요."),
      h("label.akb-filebtn", null, icon("plus", 14), "json 파일 고르기", file),
      area,
      msg,
      h("div.akb-acts", null, h("button.is-ghost", { type: "button", onClick: close }, "닫기"), saveBtn),
    );
  });
}

/* ───────────── 가계부에 안 잡힌 사용 찾기 (구글이 센 토큰 vs 가계부 기록) ───────────── */

const GAP_MIN_TOKENS = 20000;
const gapMemo = { key: "", value: [] };

function gapDays(account) {
  if (!account || account.mode !== "manual") return [];
  const holders = isPool(account) ? account.credits : [account];
  if (!holders.every((x) => hasMon(x) && x.mon.at && !x.mon.error)) return [];
  const key = `${account.id}|${state.log.length}|${holders.map((x) => x.mon.at).join(",")}|${JSON.stringify(account.gaps || {})}`;
  if (gapMemo.key === key) return gapMemo.value;
  const anchorAt = isPool(account) ? Math.min(...account.credits.map((c) => c.anchor?.at ?? Infinity)) : (account.anchor?.at ?? Infinity);
  const ledger = {};
  let weekTok = 0;
  let weekKrw = 0;
  for (const e of state.log) {
    if (e[E.acct] !== account.id || e[E.kind] === "gap") continue;
    const k = dayKey(e[E.t]);
    const d = (ledger[k] ||= { tok: 0, krw: 0, priced: 0 });
    const tok = (e[E.inp] || 0) + (e[E.out] || 0);
    d.tok += tok;
    if (e[E.usd] >= 0) {
      d.krw += e[E.krw];
      d.priced += tok;
      if (e[E.t] > Date.now() - 8 * 86400000) (weekTok += tok), (weekKrw += e[E.krw]);
    }
  }
  const out = [];
  for (let i = 1; i <= 7; i++) {
    const k = dayKey(Date.now() - i * 86400000);
    if (account.gaps?.[k]) continue;
    const dayEnd = dayStart(k) + 86400000;
    if (dayEnd <= anchorAt) continue; // 잔액을 적은 날 전은 이미 콘솔 잔액에 들어 있다
    if (!holders.every((x) => Number.isFinite(x.mon.days?.[k]) && x.mon.at > dayEnd + 30 * 60000)) continue;
    const google = holders.reduce((n, x) => n + x.mon.days[k], 0);
    const mine = ledger[k]?.tok || 0;
    const miss = google - mine;
    if (miss < Math.max(GAP_MIN_TOKENS, mine * 0.1)) continue;
    const per = ledger[k]?.priced > 0 ? ledger[k].krw / ledger[k].priced : weekTok > 0 ? weekKrw / weekTok : null;
    out.push({ day: k, tokens: miss, krw: per ? miss * per : null, google, mine });
  }
  gapMemo.key = key;
  gapMemo.value = out;
  return out;
}

function applyGaps(account, gaps) {
  account.gaps ||= {};
  for (const g of gaps) {
    if (g.krw !== null) {
      const t = dayStart(g.day) + 86400000 - 60000;
      const entry = new Array(17).fill(null);
      entry[E.t] = t;
      entry[E.acct] = account.id;
      entry[E.kind] = "gap";
      entry[E.model] = "구글 모니터링 어림";
      entry[E.inp] = Math.round(g.tokens);
      entry[E.cache] = 0;
      entry[E.cw] = 0;
      entry[E.out] = 0;
      entry[E.think] = 0;
      entry[E.krw] = Math.round(g.krw * 100) / 100;
      entry[E.usd] = Math.round((g.krw / state.cfg.fx.usd) * 1e6) / 1e6;
      entry[E.key] = `gap:${account.id}:${g.day}`;
      entry[E.label] = "가계부에 안 잡힌 사용";
      entry[E.x] = { est: true, google: g.google, mine: g.mine };
      if (!state.keys.has(entry[E.key])) {
        let i = state.log.length;
        while (i > 0 && state.log[i - 1][E.t] > t) i--;
        state.log.splice(i, 0, entry);
        state.keys.add(entry[E.key]);
      }
    }
    account.gaps[g.day] = g.krw !== null ? "applied" : "ignored";
  }
  // 오래된 표시는 지운다
  const cutoff = dayKey(Date.now() - 30 * 86400000);
  for (const k of Object.keys(account.gaps)) if (k < cutoff) delete account.gaps[k];
  markDirty("log", "cfg");
  notifyChange();
}

function gapNotice(account) {
  const gaps = gapDays(account);
  if (!gaps.length) return null;
  const latest = gaps[0];
  const sum = gaps.reduce((n, g) => n + (g.krw || 0), 0);
  const tokens = gaps.reduce((n, g) => n + g.tokens, 0);
  const when = gaps.length === 1 ? (latest.day === dayKey(Date.now() - 86400000) ? "어제" : dateText(dayStart(latest.day))) : `최근 ${gaps.length}일 동안`;
  return h(
    "div.akb-gap",
    null,
    h(
      "span",
      null,
      h("b", null, "구글이 센 토큰이 가계부보다 많아요."),
      h("br"),
      `${when} 가계부에 안 잡힌 약 ${num(Math.round(tokens))}토큰${sum > 0 ? `(약 ${disp(sum)})` : ""}이 있어요. 마리나라 화면을 닫아 둔 동안이나, 같은 키를 쓰는 다른 프로그램에서 쓴 것 같아요.`,
    ),
    h(
      "span.akb-gap-btns",
      null,
      sum > 0 ? h("button.akb-mini-link", { type: "button", onClick: () => (applyGaps(account, gaps), renderPanel(), syncMenubar()) }, "잔액에서 빼기") : null,
      h("button.akb-mini-link.is-faint", { type: "button", onClick: () => (applyGaps(account, gaps.map((g) => ({ ...g, krw: null }))), renderPanel()) }, "무시"),
    ),
  );
}
/* ───────────── 메뉴줄 ───────────── */

const bar = { button: null, where: null };

function menubarAccount() {
  const accounts = state.cfg?.accounts || [];
  const chatId = currentChatId();
  const hit = chatId ? cache.chatConn.get(chatId) : null;
  const conn = hit?.connectionId ? (cache.connections || []).find((c) => c.id === hit.connectionId) : null;
  const id = conn ? accountForConnection(conn) : state.cfg?.rest;
  return acctById(id) || accounts.find((a) => a.type !== "copilot") || accounts[0] || null;
}

function menubarLabel() {
  if (!state.cfg?.setup) return "가계부";
  if (!state.cfg.menubar) return "";
  const account = menubarAccount();
  if (!account) return "";
  if (account.type === "copilot") return account.auto ? `${num(account.auto.balance)}번` : "";
  const bal = balanceOf(account);
  return bal ? money(bal.amount, bal.currency) : "";
}

// 메뉴줄에는 지갑 아이콘만 둔다(옆 버튼과 같은 크기라 어떤 테마에서도 안 겹친다). 금액은 마우스를 올리면.
function fillLauncher(node) {
  const label = menubarLabel();
  const account = menubarAccount();
  const title = account ? `API 가계부 — ${account.name}${label ? ` ${label} 남음` : ""}` : "API 가계부";
  if (node.dataset.akbKey === title) return;
  node.dataset.akbKey = title;
  node.setAttribute("aria-label", title);
  node.replaceChildren(icon("wallet", 16));
}

let tipNode = null;
function showTip(anchor) {
  hideTip();
  const account = menubarAccount();
  if (!account || !state.cfg?.setup) return;
  const label = menubarLabel();
  const monthSpent = account.type === "copilot" ? null : spentKrw(account.id, monthRange()[0], Date.now());
  tipNode = h(
    "div.akb-hover",
    { role: "tooltip" },
    h("div", null, h("b", null, label || "—"), account.type === "copilot" ? " 남은 요청" : " 남음"),
    h("small", null, `${account.name}${monthSpent != null ? ` · 이번 달 ${disp(monthSpent)} 씀` : ""}`),
  );
  document.body.append(tipNode);
  const r = anchor.getBoundingClientRect();
  const w = tipNode.offsetWidth;
  tipNode.style.top = `${Math.round(r.bottom + 8)}px`;
  tipNode.style.left = `${Math.round(clamp(r.left + r.width / 2 - w / 2, 8, window.innerWidth - w - 8))}px`;
}
function hideTip() {
  tipNode?.remove();
  tipNode = null;
}

function makeLauncher(sample) {
  const node = h("button.akb-launch", {
    type: "button",
    "data-akb": "",
    "data-ph-own": "",
    onClick: () => (hideTip(), ui.open ? closeLedger() : openLedger()),
    onMouseenter: (event) => !isPhone() && showTip(event.currentTarget),
    onMouseleave: hideTip,
  });
  if (sample) node.className = `${sample.className} akb-launch`;
  return node;
}

function syncMenubar() {
  if (bar.button) {
    bar.button.remove();
    bar.button = null;
  }
  hideTip();
}

/* ───────────── 답장 메뉴의 영수증 버튼 ───────────── */

const AKB_FALLBACK_BTN_CLASS = "inline-flex h-[1.7em] w-[1.7em] shrink-0 items-center justify-center rounded-md p-0 text-[0.8125rem] leading-none transition-all active:scale-90 text-foreground/40 hover:bg-foreground/10 hover:text-foreground/70";
function syncMessageButtons() {
  if (akbDisposed || !state.loaded) return;
  for (const message of document.querySelectorAll('[data-message-role="assistant"][data-message-id]')) {
    const actionsRow = message.querySelector(".mari-message-actions");
    const fallbackSample = actionsRow ? null : [...message.querySelectorAll(".mari-chat-message-action")].find((b) => b.closest("[data-message-id]") === message);
    const row = actionsRow || fallbackSample?.parentElement;
    if (!row) continue;
    const id = message.getAttribute("data-message-id");
    const turn = state.cfg?.setup ? turnForMessage(id) : null;
    const tip = !state.cfg?.setup
      ? "API 가계부 설정 · 영수증"
      : turn && !turn.unpriced && turn.krw > 0
        ? `API 영수증 · ${disp(turn.krw)}`
        : "이 답장의 API 영수증";
    const existing = row.querySelector(":scope > .akb-msg-btn");
    if (existing) {
      if (existing.title !== tip) {
        existing.title = tip;
        existing.setAttribute("aria-label", tip);
      }
      existing.tabIndex = row.getAttribute("aria-hidden") === "true" ? -1 : 0;
      continue;
    }
    const sample =
      fallbackSample ||
      [...row.children].find((el) => el instanceof HTMLButtonElement && !el.classList.contains("akb-msg-btn")) ||
      null;
    const baseClass = sample
      ? sample.className.replace(/\bmari-[\w-]*thinking[\w-]*\b/g, "").trim()
      : AKB_FALLBACK_BTN_CLASS;
    const button = h("button", {
      type: "button",
      title: tip,
      "aria-label": tip,
      "data-akb": "",
      onClick: (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!state.cfg?.setup) {
          openLedger();
          return;
        }
        openReceipt(id, message.closest("[data-chat-id]")?.dataset.chatId || currentChatId(), turnForMessage(id)?.main?.[E.key] || null);
      },
    });
    button.className = `${baseClass} akb-msg-btn`.trim();
    button.tabIndex = row.getAttribute("aria-hidden") === "true" ? -1 : 0;
    button.append(icon("receipt", 15));
    if (actionsRow) actionsRow.insertBefore(button, actionsRow.lastElementChild || null);
    else row.append(button);
  }
}

/* ───────────── 시작과 정리 ───────────── */

let lastChat = null;
function watchChat() {
  const chatId = currentChatId();
  if (chatId && chatId !== lastChat) {
    lastChat = chatId;
    chatInfo(chatId).then(() => syncMenubar());
    backfillChat(chatId);
  }
}

let domTimer = 0;
function queueDom() {
  if (domTimer || akbDisposed) return;
  domTimer = marinara.setTimeout(() => {
    domTimer = 0;
    safe("메뉴줄", syncMenubar)();
    safe("영수증 버튼", syncMessageButtons)();
    safe("채팅방 바뀜", watchChat)();
  }, 350);
}

listeners.add(() => {
  safe("메뉴줄", syncMenubar)();
  safe("영수증 버튼", syncMessageButtons)();
  // 설정을 고치는 중이거나 작은 창이 떠 있으면 다시 그리지 않는다(입력 중인 글이 사라지지 않게).
  if (ui.open && ui.tab !== "settings" && ui.tab !== "onboard" && !ui.sheet) softRender();
});

async function boot() {
  await loadState();
  if (akbDisposed) return;
  installFetchWatch();
  // MARINARA FRAME: 공용 감시자(bodyHub)가 있으면 그걸 쓰고, 없으면 원래대로 따로 감시한다. (업스트림 재병합 시 이 부분만 확인)
  if (typeof bodyHub !== "undefined") onCleanup(bodyHub.subscribe(queueDom, { childList: true, attrs: ["aria-hidden"] }));
  else {
    const observer = new MutationObserver(queueDom);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-hidden"] });
    onCleanup(() => observer.disconnect());
  }
  const onOpenLedger = () => (ui.open ? closeLedger() : openLedger());
  const onGoHome = () => {
    closeLedger();
    closeReceipt();
    ui.sheet?.remove();
    ui.sheet = null;
    hideTip();
  };
  document.addEventListener("mf:open-ledger", onOpenLedger);
  document.addEventListener("mf:go-home", onGoHome);
  onCleanup(() => {
    document.removeEventListener("mf:open-ledger", onOpenLedger);
    document.removeEventListener("mf:go-home", onGoHome);
  });
  const onKey = (event) => {
    if (event.key !== "Escape") return;
    if (ui.sheet) {
      ui.sheet.remove();
      ui.sheet = null;
    } else if (ui.receipt) closeReceipt();
    else if (ui.open) closeLedger();
  };
  document.addEventListener("keydown", onKey);
  onCleanup(() => document.removeEventListener("keydown", onKey));
  queueDom();
  connections().then(syncMenubar);
  refreshFx(false).catch(() => {});
  if (state.cfg.setup) {
    autoBindGroups()
      .then(() => refreshBalances(false))
      .catch(() => {});
    autoPriceAll(false).catch(() => {});
    syncMemory(null).catch(() => {});
    syncAllMonitoring(false).catch(() => {});
  }
  // 기억서재·잔액은 몇 분마다, 메뉴줄 금액은 1분마다 새로.
  marinara.setInterval(() => {
    if (document.hidden || !state.cfg.setup) return;
    syncMemory(null).catch(() => {});
    refreshBalances(false).catch(() => {});
    refreshFx(false).catch(() => {});
    autoPriceAll(false).catch(() => {});
    syncAllMonitoring(false).catch(() => {});
  }, 5 * 60000);
  marinara.setInterval(() => safe("메뉴줄", syncMenubar)(), 60000);
  const flush = () => saveNow();
  window.addEventListener("pagehide", flush);
  onCleanup(() => window.removeEventListener("pagehide", flush));
}

const akbDispose = () => {
  akbDisposed = true;
  for (const fn of akbCleanups.splice(0).reverse()) safe("정리", fn)();
  closeLedger();
  closeReceipt();
  ui.sheet?.remove();
  bar.button?.remove();
  hideTip();
  for (const node of document.querySelectorAll(".akb-msg-btn, .akb-cost, .akb-cost-line, .akb-toast, .akb-hover")) node.remove();
  try {
    void saveNow(true);
  } catch {
    /* 정리 중 저장 실패는 넘긴다 */
  }
};
if (typeof cleanups !== "undefined" && Array.isArray(cleanups)) {
  cleanups.push(akbDispose);
} else if (typeof marinara !== "undefined" && typeof marinara?.onCleanup === "function") {
  marinara.onCleanup(akbDispose);
}

boot().catch((error) => marinara.log.error("[API 가계부] 시작하지 못했어요", error));
})();
