(() => {

  if (window.__SIGHTFIND_INITIALIZED__) {
    return;
  }
  window.__SIGHTFIND_INITIALIZED__ = true;

  const MAX_VIEWPORT_IMAGES_PER_SCAN = 14;

  const state = {
    isOpen: false,
    query: "",
    caseSensitive: false,
    highlightAll: true,
    enableImageOcr: true,
    matches: [],
    activeIndex: -1,

    imageOcrMap: new Map(),

    scanningImgSet: new Set(),

    scanSessionId: 0,

    scanProgress: {
      scanning: false,
      done: 0,
      total: 0,
      recognizedChars: 0,
      failedCount: 0,
      hasScannedOnce: false
    },
    redrawRafId: null,

    isComposing: false,

    inputScanTimer: null
  };

  const ui = {
    barHost: null,
    barShadow: null,
    barRoot: null,
    input: null,
    searchGroup: null,
    prevBtn: null,
    nextBtn: null,
    highlightBtn: null,
    caseBtn: null,
    ocrBtn: null,
    rescanBtn: null,
    statusText: null,
    closeBtn: null,
    overlayHost: null,
    overlayShadow: null,
    overlayLayer: null,
    toastEl: null
  };

  function normalizeZh(text) {
    if (window.SightFindZh && typeof window.SightFindZh.toSimplified === "function") {
      return window.SightFindZh.toSimplified(text);
    }
    return text || "";
  }

  function containsTraditional(rawText) {
    if (window.SightFindZh && typeof window.SightFindZh.hasTraditionalChar === "function") {
      return window.SightFindZh.hasTraditionalChar(rawText);
    }
    return false;
  }

  function isCjkChar(ch) {
    if (!ch) return false;
    return /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch);
  }

  function createSvgIcon(pathData) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.7");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", pathData);
    svg.appendChild(path);
    return svg;
  }

  async function loadUserPreferences() {
    try {
      const saved = await browser.storage.local.get(["sightfind_enable_ocr"]);
      if (typeof saved.sightfind_enable_ocr === "boolean") {
        state.enableImageOcr = saved.sightfind_enable_ocr;
      }
    } catch (_err) {

    }
  }

  async function saveUserPreferences() {
    try {
      await browser.storage.local.set({
        sightfind_enable_ocr: state.enableImageOcr
      });
    } catch (_err) {

    }
  }

  function waitTwoFrames() {
    return new Promise((resolve) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(resolve);
      });
    });
  }

  let toastTimer = null;
  function showToast(message) {
    if (!ui.toastEl) return;
    ui.toastEl.textContent = message;
    ui.toastEl.classList.add("visible");
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (ui.toastEl) ui.toastEl.classList.remove("visible");
    }, 1500);
  }

  function ensureOverlayCreated() {
    if (ui.overlayHost) return;

    const host = document.createElement("sightfind-overlay-host");
    host.style.cssText =
      "position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; z-index: 2147483645;";

    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      .sf-layer {
        position: fixed;
        inset: 0;
        pointer-events: none;
        overflow: hidden;
      }

      .sf-highlight-dom {
        position: fixed;
        background: rgba(255, 224, 102, 0.50);
        border-radius: 2px;
        box-sizing: border-box;
        pointer-events: none;
      }
      .sf-highlight-img-frame {
        position: fixed;
        border: 2.5px dashed #0060df;
        background: rgba(255, 224, 102, 0.14);
        box-shadow: 0 0 0 3px rgba(0, 96, 223, 0.16), 0 0 14px rgba(255, 200, 0, 0.30);
        border-radius: 6px;
        box-sizing: border-box;
        pointer-events: none;
        z-index: 1;
      }
      .sf-highlight-img {
        position: fixed;
        background: rgba(255, 214, 70, 0.48);
        border: 1.5px solid rgba(0, 96, 223, 0.85);
        border-radius: 3px;
        box-sizing: border-box;
        pointer-events: auto;
        cursor: copy;
        z-index: 3;
        transition: background 0.12s ease;
      }
      .sf-highlight-img:hover {
        background: rgba(255, 196, 0, 0.65);
      }

      .sf-highlight-dom-trad {
        position: fixed;
        background: rgba(168, 85, 247, 0.36);
        border-bottom: 2px solid #7c3aed;
        border-radius: 2px;
        box-sizing: border-box;
        pointer-events: none;
      }
      .sf-highlight-img-frame-trad {
        position: fixed;
        border: 2.5px dashed #8b5cf6;
        background: rgba(168, 85, 247, 0.14);
        box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.22), 0 0 14px rgba(168, 85, 247, 0.38);
        border-radius: 6px;
        box-sizing: border-box;
        pointer-events: none;
        z-index: 1;
      }
      .sf-highlight-img-trad {
        position: fixed;
        background: rgba(168, 85, 247, 0.40);
        border: 1.5px solid #7c3aed;
        border-radius: 3px;
        box-sizing: border-box;
        pointer-events: auto;
        cursor: copy;
        z-index: 3;
        transition: background 0.12s ease;
      }
      .sf-highlight-img-trad:hover {
        background: rgba(168, 85, 247, 0.58);
      }

      .sf-highlight-active {
        background: rgba(255, 122, 0, 0.56) !important;
        border: 2px solid #d9480f !important;
        box-shadow: 0 0 0 2px rgba(255, 122, 0, 0.30);
        z-index: 4;
      }
      .sf-highlight-img-frame-active {
        border: 3px dashed #ff6b00 !important;
        background: rgba(255, 169, 0, 0.15) !important;
        box-shadow: 0 0 0 4px rgba(255, 107, 0, 0.26), 0 0 18px rgba(255, 136, 0, 0.45) !important;
        z-index: 2;
      }
      .sf-highlight-active-trad {
        background: rgba(217, 70, 239, 0.52) !important;
        border: 2px solid #a21caf !important;
        box-shadow: 0 0 0 2px rgba(217, 70, 239, 0.32);
        z-index: 4;
      }
      .sf-highlight-img-frame-active-trad {
        border: 3px dashed #c026d3 !important;
        background: rgba(217, 70, 239, 0.16) !important;
        box-shadow: 0 0 0 4px rgba(192, 38, 211, 0.28), 0 0 18px rgba(217, 70, 239, 0.45) !important;
        z-index: 2;
      }

      .sf-toast {
        position: fixed;
        bottom: 108px;
        left: 16px;
        transform: translateY(8px);
        background: rgba(28, 27, 34, 0.92);
        color: #ffffff;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        font-size: 12px;
        padding: 6px 12px;
        border-radius: 6px;
        opacity: 0;
        pointer-events: none;
        transition: opacity 0.18s ease, transform 0.18s ease;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25);
      }
      .sf-toast.visible {
        opacity: 1;
        transform: translateY(0);
      }
    `;
    shadow.appendChild(style);

    const layer = document.createElement("div");
    layer.className = "sf-layer";
    shadow.appendChild(layer);

    const toast = document.createElement("div");
    toast.className = "sf-toast";
    shadow.appendChild(toast);

    document.documentElement.appendChild(host);

    ui.overlayHost = host;
    ui.overlayShadow = shadow;
    ui.overlayLayer = layer;
    ui.toastEl = toast;
  }

  function ensureFindBarCreated() {
    if (ui.barHost) return;

    const host = document.createElement("sightfind-bar-host");
    host.style.cssText =
      "position: fixed; left: 16px; bottom: 16px; z-index: 2147483647; display: none; max-width: calc(100vw - 32px);";

    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        --sf-bg: #f9f9fb;
        --sf-border: #cfcfd8;
        --sf-text: #15141a;
        --sf-muted: #5b5b66;
        --sf-input-bg: #ffffff;
        --sf-input-border: #8f8f9d;
        --sf-accent: #0060df;
        --sf-btn-hover: rgba(21, 20, 26, 0.08);
        --sf-btn-active-bg: rgba(0, 96, 223, 0.14);
        --sf-btn-active-text: #0060df;
        --sf-danger: #c50042;
      }
      @media (prefers-color-scheme: dark) {
        :host {
          --sf-bg: #2b2a33;
          --sf-border: #52525e;
          --sf-text: #fbfbfe;
          --sf-muted: #bfbfc9;
          --sf-input-bg: #1c1b22;
          --sf-input-border: #686876;
          --sf-accent: #00ddff;
          --sf-btn-hover: rgba(251, 251, 254, 0.1);
          --sf-btn-active-bg: rgba(0, 221, 255, 0.18);
          --sf-btn-active-text: #00ddff;
          --sf-danger: #ff848b;
        }
      }

      .sf-bar {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 9px 11px;
        background: var(--sf-bg);
        color: var(--sf-text);
        border: 1px solid var(--sf-border);
        border-radius: 8px;
        box-shadow: 0 6px 22px rgba(0, 0, 0, 0.16), 0 1px 4px rgba(0, 0, 0, 0.08);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        font-size: 13px;
        line-height: 1.4;
        box-sizing: border-box;
      }

      .sf-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }

      .sf-row-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding-top: 4px;
        border-top: 1px solid var(--sf-border);
      }

      .sf-meta-right {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }

      .sf-legend {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 11px;
        color: var(--sf-muted);
        user-select: none;
      }
      .sf-legend-item {
        display: inline-flex;
        align-items: center;
        gap: 3px;
      }
      .sf-dot-simp {
        width: 8px;
        height: 8px;
        border-radius: 2px;
        background: #ffd43b;
        border: 1px solid #0060df;
      }
      .sf-dot-trad {
        width: 8px;
        height: 8px;
        border-radius: 2px;
        background: #c084fc;
        border: 1px solid #7c3aed;
      }

      .sf-icon-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 26px;
        height: 26px;
        padding: 0;
        border: none;
        border-radius: 4px;
        background: transparent;
        color: var(--sf-text);
        cursor: pointer;
      }
      .sf-icon-btn:hover {
        background: var(--sf-btn-hover);
      }
      .sf-icon-btn:disabled {
        opacity: 0.35;
        cursor: default;
      }

      .sf-search-group {
        display: inline-flex;
        align-items: center;
        background: var(--sf-input-bg);
        border: 1px solid var(--sf-input-border);
        border-radius: 4px;
        padding: 0 2px;
        transition: border-color 0.12s ease, box-shadow 0.12s ease;
      }
      .sf-search-group:focus-within {
        border-color: var(--sf-accent);
        box-shadow: 0 0 0 1px var(--sf-accent);
      }
      .sf-search-group.not-found {
        border-color: var(--sf-danger);
        box-shadow: 0 0 0 1px var(--sf-danger);
      }

      .sf-input {
        width: 205px;
        height: 26px;
        padding: 0 8px;
        border: none;
        outline: none;
        background: transparent;
        color: var(--sf-text);
        font-size: 13px;
        font-family: inherit;
      }

      .sf-toggle-btn {
        height: 26px;
        padding: 0 8px;
        border: 1px solid transparent;
        border-radius: 4px;
        background: transparent;
        color: var(--sf-text);
        font-size: 12px;
        font-family: inherit;
        cursor: pointer;
        user-select: none;
      }
      .sf-toggle-btn:hover {
        background: var(--sf-btn-hover);
      }
      .sf-toggle-btn.active {
        background: var(--sf-btn-active-bg);
        color: var(--sf-btn-active-text);
        border-color: var(--sf-btn-active-text);
        font-weight: 500;
      }

      .sf-scan-btn {
        height: 24px;
        padding: 0 8px;
        border: 1px solid var(--sf-border);
        border-radius: 4px;
        background: var(--sf-input-bg);
        color: var(--sf-text);
        font-size: 11px;
        font-family: inherit;
        cursor: pointer;
        user-select: none;
      }
      .sf-scan-btn:hover {
        border-color: var(--sf-accent);
        color: var(--sf-accent);
      }

      .sf-status {
        font-size: 12px;
        color: var(--sf-muted);
        white-space: nowrap;
      }
      .sf-status.not-found {
        color: var(--sf-danger);
        font-weight: 500;
      }
    `;
    shadow.appendChild(style);

    const bar = document.createElement("div");
    bar.className = "sf-bar";

    const topRow = document.createElement("div");
    topRow.className = "sf-row";

    const searchGroup = document.createElement("div");
    searchGroup.className = "sf-search-group";

    const input = document.createElement("input");
    input.className = "sf-input";
    input.type = "text";
    input.placeholder = "查找文字与图片（简繁互通）…";
    input.autocomplete = "off";
    input.spellcheck = false;

    input.addEventListener("compositionstart", () => {
      state.isComposing = true;
      if (state.inputScanTimer !== null) {
        clearTimeout(state.inputScanTimer);
        state.inputScanTimer = null;
      }
    });

    input.addEventListener("compositionend", () => {
      state.isComposing = false;
      state.query = input.value;
      runSearchAndRender(true);
      scheduleOnDemandImageScan();
    });

    input.addEventListener("input", (event) => {
      if (event.isComposing || state.isComposing) {
        return;
      }
      state.query = input.value;
      runSearchAndRender(true);
      scheduleOnDemandImageScan();
    });

    input.addEventListener("keydown", (event) => {
      if (event.isComposing || state.isComposing) {
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        jumpMatch(event.shiftKey ? -1 : 1);
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeFindBar();
      }
    });

    const prevBtn = document.createElement("button");
    prevBtn.className = "sf-icon-btn";
    prevBtn.type = "button";
    prevBtn.title = "查找上一个匹配项 (Shift+Enter)";
    prevBtn.appendChild(createSvgIcon("M4 10 L8 6 L12 10"));
    prevBtn.addEventListener("click", () => jumpMatch(-1));

    const nextBtn = document.createElement("button");
    nextBtn.className = "sf-icon-btn";
    nextBtn.type = "button";
    nextBtn.title = "查找下一个匹配项 (Enter)";
    nextBtn.appendChild(createSvgIcon("M4 6 L8 10 L12 6"));
    nextBtn.addEventListener("click", () => jumpMatch(1));

    searchGroup.appendChild(input);
    searchGroup.appendChild(prevBtn);
    searchGroup.appendChild(nextBtn);

    const highlightBtn = document.createElement("button");
    highlightBtn.className = "sf-toggle-btn active";
    highlightBtn.type = "button";
    highlightBtn.textContent = "全部高亮";
    highlightBtn.title = "高亮所有命中文字，并在命中的图片四周显示高亮虚线方框";
    highlightBtn.addEventListener("click", () => {
      state.highlightAll = !state.highlightAll;
      highlightBtn.classList.toggle("active", state.highlightAll);
      renderHighlights();
    });

    const caseBtn = document.createElement("button");
    caseBtn.className = "sf-toggle-btn";
    caseBtn.type = "button";
    caseBtn.textContent = "区分大小写";
    caseBtn.addEventListener("click", () => {
      state.caseSensitive = !state.caseSensitive;
      caseBtn.classList.toggle("active", state.caseSensitive);
      runSearchAndRender(true);
    });

    const ocrBtn = document.createElement("button");
    ocrBtn.className = "sf-toggle-btn";
    ocrBtn.type = "button";
    ocrBtn.textContent = "识别图片";
    ocrBtn.title = "开启后，在搜索关键词时自动识别当前屏幕可见图片（简中/繁中/英文）";
    ocrBtn.addEventListener("click", () => {
      state.enableImageOcr = !state.enableImageOcr;
      ocrBtn.classList.toggle("active", state.enableImageOcr);
      saveUserPreferences();
      if (state.enableImageOcr) {
        if (state.query) {
          startViewportImageScan(false);
        } else {
          updateStatusText();
        }
      } else {
        state.scanSessionId += 1;
        state.scanProgress.scanning = false;
        state.scanningImgSet.clear();
        runSearchAndRender(true);
      }
    });

    const closeBtn = document.createElement("button");
    closeBtn.className = "sf-icon-btn";
    closeBtn.type = "button";
    closeBtn.title = "关闭查找框并自动释放内存 (Esc)";
    closeBtn.appendChild(createSvgIcon("M4 4 L12 12 M12 4 L4 12"));
    closeBtn.addEventListener("click", closeFindBar);

    topRow.appendChild(searchGroup);
    topRow.appendChild(highlightBtn);
    topRow.appendChild(caseBtn);
    topRow.appendChild(ocrBtn);
    topRow.appendChild(closeBtn);

    const metaRow = document.createElement("div");
    metaRow.className = "sf-row-meta";

    const statusText = document.createElement("span");
    statusText.className = "sf-status";

    const metaRight = document.createElement("div");
    metaRight.className = "sf-meta-right";

    const legend = document.createElement("span");
    legend.className = "sf-legend";

    const simpItem = document.createElement("span");
    simpItem.className = "sf-legend-item";
    const simpDot = document.createElement("span");
    simpDot.className = "sf-dot-simp";
    const simpLabel = document.createElement("span");
    simpLabel.textContent = "简/英";
    simpItem.appendChild(simpDot);
    simpItem.appendChild(simpLabel);

    const tradItem = document.createElement("span");
    tradItem.className = "sf-legend-item";
    const tradDot = document.createElement("span");
    tradDot.className = "sf-dot-trad";
    const tradLabel = document.createElement("span");
    tradLabel.textContent = "繁体";
    tradItem.appendChild(tradDot);
    tradItem.appendChild(tradLabel);

    legend.appendChild(simpItem);
    legend.appendChild(tradItem);

    const rescanBtn = document.createElement("button");
    rescanBtn.className = "sf-scan-btn";
    rescanBtn.type = "button";
    rescanBtn.textContent = "扫描当前页面";
    rescanBtn.addEventListener("click", () => {
      if (!state.enableImageOcr) {
        state.enableImageOcr = true;
        ocrBtn.classList.add("active");
        saveUserPreferences();
      }
      startViewportImageScan(true);
    });

    metaRight.appendChild(legend);
    metaRight.appendChild(rescanBtn);
    metaRow.appendChild(statusText);
    metaRow.appendChild(metaRight);

    bar.appendChild(topRow);
    bar.appendChild(metaRow);

    shadow.appendChild(bar);
    document.documentElement.appendChild(host);

    ui.barHost = host;
    ui.barShadow = shadow;
    ui.barRoot = bar;
    ui.input = input;
    ui.searchGroup = searchGroup;
    ui.prevBtn = prevBtn;
    ui.nextBtn = nextBtn;
    ui.highlightBtn = highlightBtn;
    ui.caseBtn = caseBtn;
    ui.ocrBtn = ocrBtn;
    ui.rescanBtn = rescanBtn;
    ui.statusText = statusText;
    ui.closeBtn = closeBtn;
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = el.tagName;
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEMPLATE") return false;
    if (el === ui.barHost || el === ui.overlayHost) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
    return true;
  }

  function findInDomText(rawQuery) {
    const results = [];
    if (!rawQuery || !document.body) return results;

    const simpQuery = normalizeZh(rawQuery);
    const needle = state.caseSensitive ? simpQuery : simpQuery.toLowerCase();

    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          if (!isElementVisible(node.parentElement)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      }
    );

    let textNode = walker.nextNode();
    while (textNode) {
      const originalText = textNode.nodeValue;
      const simpText = normalizeZh(originalText);
      const haystack = state.caseSensitive ? simpText : simpText.toLowerCase();

      let searchFrom = 0;
      while (searchFrom <= haystack.length - needle.length) {
        const hitIndex = haystack.indexOf(needle, searchFrom);
        if (hitIndex === -1) break;

        const matchedOriginal = originalText.slice(hitIndex, hitIndex + needle.length);
        const isTraditional = containsTraditional(matchedOriginal);

        const range = document.createRange();
        range.setStart(textNode, hitIndex);
        range.setEnd(textNode, hitIndex + needle.length);
        const rects = range.getClientRects();

        if (rects.length > 0 && rects[0].width > 0 && rects[0].height > 0) {
          const firstRect = rects[0];
          results.push({
            type: "dom",
            isTraditional: isTraditional,
            node: textNode,
            start: hitIndex,
            end: hitIndex + needle.length,
            sortY: firstRect.top + window.scrollY,
            sortX: firstRect.left + window.scrollX
          });
        }

        searchFrom = hitIndex + needle.length;
      }

      textNode = walker.nextNode();
    }

    return results;
  }

  function getBestImageSrc(img) {
    let src = img.currentSrc || img.src || "";
    if (!src || src.startsWith("data:image/gif;base64,R0lGOD")) {
      const dataSrc = img.getAttribute("data-src") || img.getAttribute("data-original") || "";
      if (dataSrc) src = dataSrc;
    }
    if (src.startsWith("//")) {
      src = "https:" + src;
    }
    return src;
  }

  function tryConvertImageToDataUrl(imgEl) {
    try {
      const w = imgEl.naturalWidth || Math.round(imgEl.getBoundingClientRect().width);
      const h = imgEl.naturalHeight || Math.round(imgEl.getBoundingClientRect().height);
      if (w <= 0 || h <= 0) return null;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(imgEl, 0, 0, w, h);
      return canvas.toDataURL("image/png");
    } catch (_err) {
      return null;
    }
  }

  function collectVisibleViewportImages() {
    const allImages = Array.from(document.querySelectorAll("img"));
    const candidates = [];
    const viewW = window.innerWidth;
    const viewH = window.innerHeight;
    const centerY = viewH / 2;

    for (const img of allImages) {
      if (!img.complete) continue;
      if (!isElementVisible(img)) continue;

      const rect = img.getBoundingClientRect();

      const visLeft = Math.max(0, rect.left);
      const visTop = Math.max(0, rect.top);
      const visRight = Math.min(viewW, rect.right);
      const visBottom = Math.min(viewH, rect.bottom);
      const visW = visRight - visLeft;
      const visH = visBottom - visTop;

      if (visW < 48 || visH < 48) continue;

      if (rect.width > viewW * 0.96 && rect.height > viewH * 0.96) continue;

      const src = getBestImageSrc(img);
      if (!src) continue;
      if (src.startsWith("data:image/gif;base64,R0lGOD") && img.naturalWidth <= 2) continue;

      const imgCenterY = rect.top + rect.height / 2;
      candidates.push({
        img: img,
        src: src,
        rect: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height
        },
        distance: Math.abs(imgCenterY - centerY),
        area: visW * visH
      });
    }

    candidates.sort((a, b) => a.distance - b.distance);
    return candidates.slice(0, MAX_VIEWPORT_IMAGES_PER_SCAN);
  }

  function getTotalRecognizedCharCount() {
    let sum = 0;
    for (const entry of state.imageOcrMap.values()) {
      sum += entry.charCount || 0;
    }
    return sum;
  }

  async function startViewportImageScan(forceRescan) {
    if (!state.enableImageOcr || !state.isOpen) return;

    const visibleItems = collectVisibleViewportImages();

    if (forceRescan) {
      state.scanSessionId += 1;
      state.scanningImgSet.clear();

      for (const item of visibleItems) {
        state.imageOcrMap.delete(item.img);
      }
      try {
        await browser.runtime.sendMessage({ type: "CLEAR_OCR_CACHE" });
      } catch (_err) {

      }
    }

    const mySessionId = state.scanSessionId;

    const pending = visibleItems.filter((item) => {
      const existing = state.imageOcrMap.get(item.img);
      if (existing && existing.src === item.src) return false;
      if (state.scanningImgSet.has(item.img)) return false;
      return true;
    });

    if (pending.length === 0) {
      state.scanProgress.hasScannedOnce = true;
      state.scanProgress.scanning = false;
      state.scanProgress.done = visibleItems.length;
      state.scanProgress.total = visibleItems.length;
      state.scanProgress.recognizedChars = getTotalRecognizedCharCount();
      updateStatusText();
      return;
    }

    state.scanProgress = {
      scanning: true,
      done: visibleItems.length - pending.length,
      total: visibleItems.length,
      recognizedChars: getTotalRecognizedCharCount(),
      failedCount: 0,
      hasScannedOnce: true
    };
    updateStatusText();

    for (const item of pending) {
      state.scanningImgSet.add(item.img);
    }

    let screenshotReady = false;
    try {
      ui.barHost.style.opacity = "0";
      if (ui.overlayHost) ui.overlayHost.style.opacity = "0";
      await waitTwoFrames();

      const capResp = await browser.runtime.sendMessage({
        type: "CAPTURE_VIEWPORT",
        dpr: window.devicePixelRatio || 1
      });
      screenshotReady = Boolean(capResp && capResp.ok);
      if (!screenshotReady) {
        console.warn("[SightFind] 截屏未授权，将自动降级为网络拉图模式:", capResp && capResp.error);
      }
    } catch (capErr) {
      console.warn("[SightFind] 截屏调用异常，将自动降级为网络拉图模式:", capErr);
      screenshotReady = false;
    } finally {

      if (ui.barHost) ui.barHost.style.opacity = "1";
      if (ui.overlayHost) ui.overlayHost.style.opacity = "1";
    }

    if (mySessionId !== state.scanSessionId || !state.isOpen) {
      for (const item of pending) state.scanningImgSet.delete(item.img);
      browser.runtime.sendMessage({ type: "RELEASE_VIEWPORT" }).catch(() => {});
      return;
    }

    try {
      for (const item of pending) {
        if (mySessionId !== state.scanSessionId || !state.isOpen || !state.enableImageOcr) {
          state.scanningImgSet.delete(item.img);
          return;
        }

        const img = item.img;
        const src = item.src;

        const message = {
          type: "OCR_IMAGE",
          useScreenshot: screenshotReady,
          rect: item.rect,
          cacheKey: `${src.slice(0, 260)}`
        };

        if (!screenshotReady) {
          if (src.startsWith("data:image/png") || src.startsWith("data:image/jpeg") || src.startsWith("data:image/webp")) {
            message.dataUrl = src;
          } else if (src.startsWith("file://") || src.toLowerCase().includes(".svg")) {
            const converted = tryConvertImageToDataUrl(img);
            if (converted) message.dataUrl = converted;
            else message.imageUrl = src;
          } else {
            message.imageUrl = src;
          }
        }

        try {
          const response = await browser.runtime.sendMessage(message);

          if (mySessionId !== state.scanSessionId || !state.isOpen) {
            state.scanningImgSet.delete(img);
            return;
          }

          if (response && response.ok && response.result) {
            const lines = response.result.lines || [];
            const fullText = lines.map((l) => l.words.map((w) => w.text).join("")).join(" ");
            const charCount = (fullText.match(/[\u3400-\u9fffA-Za-z0-9]/g) || []).length;

            state.imageOcrMap.set(img, {
              src: src,
              lines: lines,
              charCount: charCount
            });

            if (charCount > 0) {
              console.info(`[SightFind][${response.method || "ocr"}] 识别到图片文字(${charCount}字): ${fullText.slice(0, 80)}`);
            }
          } else {
            state.scanProgress.failedCount += 1;
            console.warn("[SightFind] 单张图片识别失败:", response && response.error);
          }
        } catch (err) {
          state.scanProgress.failedCount += 1;
          console.warn("[SightFind] 图片通信异常:", err);
        } finally {
          state.scanningImgSet.delete(img);
        }

        state.scanProgress.done += 1;
        state.scanProgress.recognizedChars = getTotalRecognizedCharCount();

        if (state.query) {
          runSearchAndRender(false);
        } else {
          updateStatusText();
        }
      }
    } finally {

      browser.runtime.sendMessage({ type: "RELEASE_VIEWPORT" }).catch(() => {});
    }

    if (mySessionId === state.scanSessionId && state.scanningImgSet.size === 0) {
      state.scanProgress.scanning = false;
      state.scanProgress.recognizedChars = getTotalRecognizedCharCount();
      runSearchAndRender(false);
    }
  }

  function scheduleOnDemandImageScan() {
    if (state.inputScanTimer !== null) {
      clearTimeout(state.inputScanTimer);
      state.inputScanTimer = null;
    }
    if (!state.isOpen || !state.enableImageOcr || state.isComposing || !state.query.trim()) {
      return;
    }
    state.inputScanTimer = setTimeout(() => {
      state.inputScanTimer = null;
      if (state.isOpen && state.enableImageOcr && !state.isComposing && state.query.trim()) {
        startViewportImageScan(false);
      }
    }, 500);
  }

  function buildCompactLineText(words) {
    let compactText = "";
    const charToWordIndex = [];

    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      const wordText = words[wIdx].text;
      if (!wordText) continue;
      if (compactText.length > 0) {
        const prevChar = compactText[compactText.length - 1];
        const currChar = wordText[0];
        if (!isCjkChar(prevChar) && !isCjkChar(currChar)) {
          compactText += " ";
          charToWordIndex.push(-1);
        }
      }
      for (let c = 0; c < wordText.length; c++) {
        compactText += wordText[c];
        charToWordIndex.push(wIdx);
      }
    }

    return {
      text: compactText,
      charToWordIndex: charToWordIndex
    };
  }

  function findInImageOcr(rawQuery) {
    const results = [];
    if (!rawQuery || !state.enableImageOcr) return results;

    const noCjkSpaceQuery = rawQuery.replace(/([\u3400-\u9fff])\s+([\u3400-\u9fff])/g, "$1$2");
    const simpQuery = normalizeZh(noCjkSpaceQuery);
    const needle = state.caseSensitive ? simpQuery : simpQuery.toLowerCase();

    for (const [img, ocrData] of state.imageOcrMap.entries()) {
      if (!img.isConnected || !isElementVisible(img)) continue;

      const imgRect = img.getBoundingClientRect();
      if (imgRect.width <= 0 || imgRect.height <= 0) continue;

      for (const line of ocrData.lines) {
        if (!line.words || line.words.length === 0) continue;

        const compact = buildCompactLineText(line.words);
        const simpLine = normalizeZh(compact.text);
        const haystack = state.caseSensitive ? simpLine : simpLine.toLowerCase();

        let searchFrom = 0;
        while (searchFrom <= haystack.length - needle.length) {
          const hitIndex = haystack.indexOf(needle, searchFrom);
          if (hitIndex === -1) break;

          const matchedOriginal = compact.text.slice(hitIndex, hitIndex + needle.length);
          const isTraditional = containsTraditional(matchedOriginal);

          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;

          for (let pos = hitIndex; pos < hitIndex + needle.length; pos++) {
            const wIdx = compact.charToWordIndex[pos];
            if (wIdx >= 0 && line.words[wIdx] && line.words[wIdx].nbbox) {
              const b = line.words[wIdx].nbbox;
              if (b.x0 < minX) minX = b.x0;
              if (b.y0 < minY) minY = b.y0;
              if (b.x1 > maxX) maxX = b.x1;
              if (b.y1 > maxY) maxY = b.y1;
            }
          }

          if (minX < maxX && minY < maxY) {
            const screenTop = imgRect.top + minY * imgRect.height;
            const screenLeft = imgRect.left + minX * imgRect.width;

            results.push({
              type: "image",
              isTraditional: isTraditional,
              img: img,
              nbbox: { x0: minX, y0: minY, x1: maxX, y1: maxY },
              lineText: compact.text,
              sortY: screenTop + window.scrollY,
              sortX: screenLeft + window.scrollX
            });
          }

          searchFrom = hitIndex + needle.length;
        }
      }
    }

    return results;
  }

  function runSearchAndRender(resetActive) {
    if (!state.query) {
      state.matches = [];
      state.activeIndex = -1;
      clearHighlights();
      updateStatusText();
      return;
    }

    const domMatches = findInDomText(state.query);
    const imgMatches = findInImageOcr(state.query);

    const combined = domMatches.concat(imgMatches);
    combined.sort((a, b) => {
      if (Math.abs(a.sortY - b.sortY) > 8) return a.sortY - b.sortY;
      return a.sortX - b.sortX;
    });

    state.matches = combined;

    if (combined.length === 0) {
      state.activeIndex = -1;
    } else if (resetActive || state.activeIndex < 0 || state.activeIndex >= combined.length) {
      state.activeIndex = 0;
    }

    updateStatusText();
    renderHighlights();

    if (resetActive && state.activeIndex >= 0) {
      scrollToMatch(state.matches[state.activeIndex]);
    }
  }

  function jumpMatch(step) {
    if (state.matches.length === 0) return;
    const total = state.matches.length;
    state.activeIndex = (state.activeIndex + step + total) % total;

    updateStatusText();
    scrollToMatch(state.matches[state.activeIndex]);
    renderHighlights();
  }

  function scrollToMatch(match) {
    if (!match) return;
    let targetTop = null;

    if (match.type === "dom" && match.node && match.node.isConnected) {
      const range = document.createRange();
      range.setStart(match.node, match.start);
      range.setEnd(match.node, match.end);
      const rect = range.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        targetTop = rect.top + window.scrollY;
      }
    } else if (match.type === "image" && match.img && match.img.isConnected) {
      const imgRect = match.img.getBoundingClientRect();
      targetTop = imgRect.top + window.scrollY + match.nbbox.y0 * imgRect.height;
    }

    if (targetTop !== null) {
      window.scrollTo({
        top: Math.max(0, targetTop - window.innerHeight * 0.35),
        behavior: "smooth"
      });
    }
  }

  function clearHighlights() {
    if (ui.overlayLayer) {
      ui.overlayLayer.replaceChildren();
    }
  }

  function renderHighlights() {
    if (!ui.overlayLayer || !state.isOpen) return;

    const fragment = document.createDocumentFragment();
    const viewW = window.innerWidth;
    const viewH = window.innerHeight;

    const matchedImagesMap = new Map();
    for (let i = 0; i < state.matches.length; i++) {
      const match = state.matches[i];
      const isActive = i === state.activeIndex;
      if (!state.highlightAll && !isActive) continue;
      if (match.type === "image" && match.img && match.img.isConnected) {
        const prev = matchedImagesMap.get(match.img) || { active: false, hasTrad: false, activeIsTrad: false };
        matchedImagesMap.set(match.img, {
          active: prev.active || isActive,
          hasTrad: prev.hasTrad || match.isTraditional,
          activeIsTrad: isActive ? match.isTraditional : prev.activeIsTrad
        });
      }
    }

    for (const [img, info] of matchedImagesMap.entries()) {
      const imgRect = img.getBoundingClientRect();
      if (imgRect.width <= 0 || imgRect.height <= 0) continue;
      if (imgRect.bottom < 0 || imgRect.top > viewH || imgRect.right < 0 || imgRect.left > viewW) continue;

      const frame = document.createElement("div");
      const useTradColor = info.active ? info.activeIsTrad : info.hasTrad;
      let frameClass = useTradColor ? "sf-highlight-img-frame-trad" : "sf-highlight-img-frame";
      if (info.active) {
        frameClass += useTradColor ? " sf-highlight-img-frame-active-trad" : " sf-highlight-img-frame-active";
      }
      frame.className = frameClass;
      frame.style.left = `${imgRect.left - 3}px`;
      frame.style.top = `${imgRect.top - 3}px`;
      frame.style.width = `${imgRect.width + 6}px`;
      frame.style.height = `${imgRect.height + 6}px`;
      fragment.appendChild(frame);
    }

    for (let i = 0; i < state.matches.length; i++) {
      const match = state.matches[i];
      const isActive = i === state.activeIndex;
      if (!state.highlightAll && !isActive) continue;

      if (match.type === "dom") {
        if (!match.node || !match.node.isConnected) continue;
        const range = document.createRange();
        try {
          range.setStart(match.node, match.start);
          range.setEnd(match.node, match.end);
        } catch (_err) {
          continue;
        }
        const rects = range.getClientRects();
        for (const rect of rects) {
          if (rect.width <= 0 || rect.height <= 0) continue;
          if (rect.bottom < 0 || rect.top > viewH || rect.right < 0 || rect.left > viewW) continue;

          const box = document.createElement("div");
          let cls = match.isTraditional ? "sf-highlight-dom-trad" : "sf-highlight-dom";
          if (isActive) {
            cls += match.isTraditional ? " sf-highlight-active-trad" : " sf-highlight-active";
          }
          box.className = cls;
          box.style.left = `${rect.left}px`;
          box.style.top = `${rect.top}px`;
          box.style.width = `${rect.width}px`;
          box.style.height = `${rect.height}px`;
          fragment.appendChild(box);
        }
      } else if (match.type === "image") {
        if (!match.img || !match.img.isConnected) continue;
        const imgRect = match.img.getBoundingClientRect();
        if (imgRect.width <= 0 || imgRect.height <= 0) continue;
        if (imgRect.bottom < 0 || imgRect.top > viewH || imgRect.right < 0 || imgRect.left > viewW) continue;

        const left = imgRect.left + match.nbbox.x0 * imgRect.width;
        const top = imgRect.top + match.nbbox.y0 * imgRect.height;
        const width = Math.max(8, (match.nbbox.x1 - match.nbbox.x0) * imgRect.width);
        const height = Math.max(8, (match.nbbox.y1 - match.nbbox.y0) * imgRect.height);

        const box = document.createElement("div");
        let cls = match.isTraditional ? "sf-highlight-img-trad" : "sf-highlight-img";
        if (isActive) {
          cls += match.isTraditional ? " sf-highlight-active-trad" : " sf-highlight-active";
        }
        box.className = cls;
        box.style.left = `${left - 2}px`;
        box.style.top = `${top - 2}px`;
        box.style.width = `${width + 4}px`;
        box.style.height = `${height + 4}px`;
        const tagPrefix = match.isTraditional ? "【繁体】" : "";
        box.title = `${tagPrefix}图片识别文字：${match.lineText}（点击复制）`;

        box.addEventListener("click", async (event) => {
          event.stopPropagation();
          try {
            await navigator.clipboard.writeText(match.lineText);
            showToast(`已复制${tagPrefix}图片文字：${match.lineText.slice(0, 24)}`);
          } catch (_err) {
            showToast("复制失败，请检查剪贴板权限");
          }
        });

        fragment.appendChild(box);
      }
    }

    ui.overlayLayer.replaceChildren(fragment);
  }

  function handleViewportChange() {
    if (state.isOpen && state.matches.length > 0 && state.redrawRafId === null) {
      state.redrawRafId = window.requestAnimationFrame(() => {
        state.redrawRafId = null;
        renderHighlights();
      });
    }
  }

  function updateStatusText() {
    if (!ui.statusText || !ui.searchGroup) return;

    const total = state.matches.length;
    const domCount = state.matches.filter((m) => m.type === "dom").length;
    const imgCount = total - domCount;
    const tradCount = state.matches.filter((m) => m.isTraditional).length;

    ui.prevBtn.disabled = total === 0;
    ui.nextBtn.disabled = total === 0;

    let scanSuffix = "";
    if (state.enableImageOcr) {
      if (state.scanProgress.scanning) {
        scanSuffix = ` · 识当前屏 ${state.scanProgress.done}/${state.scanProgress.total}`;
      } else if (state.scanProgress.hasScannedOnce) {
        const failPart = state.scanProgress.failedCount > 0 ? `, 失败${state.scanProgress.failedCount}` : "";
        scanSuffix = ` · 已识 ${state.imageOcrMap.size} 图(${state.scanProgress.recognizedChars}字${failPart})`;
      }
    }

    if (!state.query) {
      ui.searchGroup.classList.remove("not-found");
      ui.statusText.classList.remove("not-found");
      if (!state.enableImageOcr) {
        ui.statusText.textContent = "已就绪（仅查网页文字 · 0 识图内存）";
      } else if (state.scanProgress.scanning) {
        ui.statusText.textContent = `正在识别当前屏图片 (${state.scanProgress.done}/${state.scanProgress.total})…`;
      } else if (state.scanProgress.hasScannedOnce) {
        ui.statusText.textContent = `就绪（已识 ${state.imageOcrMap.size} 图，检出 ${state.scanProgress.recognizedChars} 字）`;
      } else {

        ui.statusText.textContent = "就绪（输入即查，按需识别当前屏图片）";
      }
      return;
    }

    if (total === 0) {
      const stillScanning = state.enableImageOcr && state.scanProgress.scanning;
      ui.searchGroup.classList.toggle("not-found", !stillScanning);
      ui.statusText.classList.toggle("not-found", !stillScanning);
      ui.statusText.textContent = stillScanning
        ? `暂未找到，识图中 (${state.scanProgress.done}/${state.scanProgress.total})…`
        : `找不到短语${scanSuffix}`;
      return;
    }

    ui.searchGroup.classList.remove("not-found");
    ui.statusText.classList.remove("not-found");
    const tradPart = tradCount > 0 ? ` · 繁 ${tradCount}` : "";
    ui.statusText.textContent = `第 ${state.activeIndex + 1}/${total} 项（文 ${domCount} · 图 ${imgCount}${tradPart}）${scanSuffix}`;
  }

  async function openFindBar() {
    ensureOverlayCreated();
    ensureFindBarCreated();

    await loadUserPreferences();
    ui.highlightBtn.classList.toggle("active", state.highlightAll);
    ui.ocrBtn.classList.toggle("active", state.enableImageOcr);
    ui.caseBtn.classList.toggle("active", state.caseSensitive);

    state.isOpen = true;
    ui.barHost.style.display = "block";

    window.addEventListener("scroll", handleViewportChange, { passive: true, capture: true });
    window.addEventListener("resize", handleViewportChange, { passive: true });

    const selectedText = window.getSelection ? window.getSelection().toString().trim() : "";
    if (selectedText && selectedText.length <= 60) {
      state.query = selectedText;
      ui.input.value = selectedText;
    }

    ui.input.focus();
    ui.input.select();

    runSearchAndRender(Boolean(state.query));
    if (state.query && state.enableImageOcr) {
      scheduleOnDemandImageScan();
    }
  }

  function closeFindBar() {
    if (!state.isOpen) return;
    state.isOpen = false;
    state.scanSessionId += 1;
    state.scanProgress.scanning = false;
    state.scanningImgSet.clear();

    if (state.inputScanTimer !== null) {
      clearTimeout(state.inputScanTimer);
      state.inputScanTimer = null;
    }

    if (ui.barHost) {
      ui.barHost.style.display = "none";
    }
    clearHighlights();

    window.removeEventListener("scroll", handleViewportChange, { capture: true });
    window.removeEventListener("resize", handleViewportChange);

    browser.runtime.sendMessage({ type: "FIND_BAR_CLOSED" }).catch(() => {});
  }

  browser.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== "TOGGLE_FIND_BAR") return;
    if (state.isOpen) {
      const activeEl = ui.barShadow ? ui.barShadow.activeElement : null;
      if (activeEl === ui.input) {
        closeFindBar();
      } else {
        ui.input.focus();
        ui.input.select();
      }
    } else {
      openFindBar();
    }
  });
})();
