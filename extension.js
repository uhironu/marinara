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
  { id: "tools", label: "도구", slip: () => ["TOOLS · 도구", [...TOOLS.map(stockItem), "-", { label: "유저 노트", run: () => openNotes() }, { label: "테마 꾸미기", run: () => openThemeSlip(tabButtons.tools) }]] },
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
