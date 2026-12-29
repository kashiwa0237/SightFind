const DEFAULT_OCR_LANG = "chi_sim+chi_tra+eng";

let ocrWorker = null;

let taskQueue = Promise.resolve();

let idleTimer = null;
const IDLE_TIMEOUT_MS = 45000;

const ocrResultCache = new Map();
const MAX_CACHE_SIZE = 60;

let activeScreenshotBitmap = null;
let activeScreenshotDpr = 1;

async function terminateWorkerNow() {
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  if (ocrWorker !== null) {
    const workerToClose = ocrWorker;
    ocrWorker = null;
    try {
      await workerToClose.terminate();
    } catch (_err) {

    }
  }
}

function releaseScreenshotBitmap() {
  if (activeScreenshotBitmap !== null) {
    try {
      activeScreenshotBitmap.close();
    } catch (_err) {

    }
    activeScreenshotBitmap = null;
  }
}

function scheduleWorkerRecycle(delayMs = IDLE_TIMEOUT_MS) {
  if (idleTimer !== null) {
    clearTimeout(idleTimer);
  }
  idleTimer = setTimeout(() => {
    idleTimer = null;
    releaseScreenshotBitmap();
    terminateWorkerNow();
  }, delayMs);
}

async function getOrCreateWorker() {
  scheduleWorkerRecycle(IDLE_TIMEOUT_MS);

  if (ocrWorker !== null) {
    return ocrWorker;
  }

  if (typeof Tesseract === "undefined" || typeof Tesseract.createWorker !== "function") {
    throw new Error("本地 Tesseract.js 引擎未能加载，请检查 vendor/tesseract/tesseract.min.js。");
  }

  const workerPath = browser.runtime.getURL("vendor/tesseract/worker.min.js");
  const corePath = browser.runtime.getURL("vendor/tesseract/core");
  const langPath = browser.runtime.getURL("vendor/tesseract/lang");

  const worker = await Tesseract.createWorker(DEFAULT_OCR_LANG, 1, {
    workerPath: workerPath,
    corePath: corePath,
    langPath: langPath,
    workerBlobURL: false,
    cacheMethod: "none"
  });

  await worker.setParameters({
    tessedit_pageseg_mode: "11"
  });

  ocrWorker = worker;
  return ocrWorker;
}

async function captureScreenForCrop(windowId, dpr) {

  releaseScreenshotBitmap();

  const dataUrl = await browser.tabs.captureVisibleTab(windowId, { format: "png" });
  const resp = await fetch(dataUrl);
  const blob = await resp.blob();
  activeScreenshotBitmap = await createImageBitmap(blob);
  activeScreenshotDpr = typeof dpr === "number" && dpr > 0 ? dpr : 1;

  return {
    ok: true,
    width: activeScreenshotBitmap.width,
    height: activeScreenshotBitmap.height
  };
}

async function fetchImageAsBitmap(payload) {
  if (payload.dataUrl && payload.dataUrl.startsWith("data:")) {
    const resp = await fetch(payload.dataUrl);
    return await createImageBitmap(await resp.blob());
  }

  let url = (payload.imageUrl || "").trim();
  if (!url) {
    throw new Error("未提供有效图片地址");
  }
  if (url.startsWith("//")) {
    url = "https:" + url;
  }

  let response = null;
  try {
    response = await fetch(url, { referrerPolicy: "no-referrer", credentials: "omit" });
  } catch (_err) {
    response = null;
  }
  if (!response || !response.ok) {
    response = await fetch(url, { credentials: "include" });
  }
  if (!response.ok) {
    throw new Error(`图片下载失败 (${response.status})`);
  }

  const blob = await response.blob();
  return await createImageBitmap(blob);
}

async function buildOcrCanvases(sourceBitmap, sx, sy, sw, sh) {

  let scale = 1;
  const maxSide = Math.max(sw, sh);
  if (maxSide < 820) {
    scale = Math.min(2.2, 820 / maxSide);
  } else if (maxSide > 960) {
    scale = 960 / maxSide;
  }

  const targetW = Math.max(1, Math.round(sw * scale));
  const targetH = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(sourceBitmap, sx, sy, sw, sh, 0, 0, targetW, targetH);

  const normalBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));

  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  const data = imgData.data;

  let sumLum = 0;
  const pixelCount = targetW * targetH;
  for (let i = 0; i < data.length; i += 4) {
    sumLum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const avgLum = pixelCount > 0 ? sumLum / pixelCount : 128;

  const brightThreshold = Math.min(215, Math.max(168, avgLum + 55));

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    const isBrightYellow = r > 200 && g > 175 && b < 140;
    const isBrightText = lum >= brightThreshold || isBrightYellow;

    const val = isBrightText ? 15 : 255;
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }

  ctx.putImageData(imgData, 0, 0);
  const brightTextBlob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));

  canvas.width = 0;
  canvas.height = 0;

  return {
    width: targetW,
    height: targetH,
    avgLum: avgLum,
    normalBlob: normalBlob,
    brightTextBlob: brightTextBlob
  };
}

function countMeaningfulChars(lines) {
  let count = 0;
  for (const line of lines) {
    for (const w of line.words) {
      const m = w.text.match(/[\u3400-\u9fffA-Za-z0-9]/g);
      if (m) count += m.length;
    }
  }
  return count;
}

function countCjkChars(lines) {
  let count = 0;
  for (const line of lines) {
    for (const w of line.words) {
      const m = w.text.match(/[\u3400-\u9fff]/g);
      if (m) count += m.length;
    }
  }
  return count;
}

function extractNormalizedLines(data, canvasW, canvasH, cropMap) {
  const compactLines = [];
  if (!data || !Array.isArray(data.lines) || canvasW <= 0 || canvasH <= 0) {
    return compactLines;
  }

  const rx0 = cropMap ? cropMap.rx0 : 0;
  const ry0 = cropMap ? cropMap.ry0 : 0;
  const rw = cropMap ? cropMap.rw : 1;
  const rh = cropMap ? cropMap.rh : 1;

  for (const line of data.lines) {
    const compactWords = [];
    if (Array.isArray(line.words)) {
      for (const word of line.words) {
        const cleanText = (word.text || "").trim();
        if (!cleanText || !word.bbox) continue;

        const hasMeaningful = /[\u3400-\u9fffA-Za-z0-9]/.test(cleanText);
        const minConf = hasMeaningful ? 16 : 48;
        if (typeof word.confidence === "number" && word.confidence < minConf) continue;

        const bw = word.bbox.x1 - word.bbox.x0;
        const bh = word.bbox.y1 - word.bbox.y0;
        if (bw <= 0 || bh <= 0 || (bw > canvasW * 0.96 && bh > canvasH * 0.85)) continue;

        const cx0 = word.bbox.x0 / canvasW;
        const cy0 = word.bbox.y0 / canvasH;
        const cx1 = word.bbox.x1 / canvasW;
        const cy1 = word.bbox.y1 / canvasH;

        compactWords.push({
          text: cleanText,
          nbbox: {
            x0: Math.max(0, Math.min(1, rx0 + cx0 * rw)),
            y0: Math.max(0, Math.min(1, ry0 + cy0 * rh)),
            x1: Math.max(0, Math.min(1, rx0 + cx1 * rw)),
            y1: Math.max(0, Math.min(1, ry0 + cy1 * rh))
          }
        });
      }
    }
    if (compactWords.length > 0) {
      compactLines.push({ words: compactWords });
    }
  }

  return compactLines;
}

function mergeOcrLines(primaryLines, extraLines) {
  if (extraLines.length === 0) return primaryLines;
  if (primaryLines.length === 0) return extraLines;

  const merged = primaryLines.slice();
  for (const extra of extraLines) {
    const extraText = extra.words.map((w) => w.text).join("");
    const extraY = extra.words[0].nbbox.y0;
    const isDup = primaryLines.some((prim) => {
      const primText = prim.words.map((w) => w.text).join("");
      const primY = prim.words[0].nbbox.y0;
      return Math.abs(primY - extraY) < 0.06 && primText === extraText;
    });
    if (!isDup) {
      merged.push(extra);
    }
  }
  return merged;
}

function saveToCache(key, value) {
  if (ocrResultCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = ocrResultCache.keys().next().value;
    ocrResultCache.delete(oldestKey);
  }
  ocrResultCache.set(key, value);
}

function enqueueOcrTask(payload) {
  const fullCacheKey = payload.cacheKey || payload.imageUrl || "";

  if (fullCacheKey && ocrResultCache.has(fullCacheKey)) {
    return Promise.resolve({
      ok: true,
      fromCache: true,
      method: "cache",
      result: ocrResultCache.get(fullCacheKey)
    });
  }

  const currentTask = taskQueue.then(async () => {
    let fallbackBitmap = null;
    try {
      let processed = null;
      let cropMap = { rx0: 0, ry0: 0, rw: 1, rh: 1 };
      let usedMethod = "screenshot";

      if (payload.useScreenshot && activeScreenshotBitmap && payload.rect) {
        const dpr = activeScreenshotDpr;
        const r = payload.rect;
        const screenW = activeScreenshotBitmap.width;
        const screenH = activeScreenshotBitmap.height;

        const rawX0 = r.left * dpr;
        const rawY0 = r.top * dpr;
        const rawX1 = (r.left + r.width) * dpr;
        const rawY1 = (r.top + r.height) * dpr;

        const sx = Math.max(0, Math.round(rawX0));
        const sy = Math.max(0, Math.round(rawY0));
        const ex = Math.min(screenW, Math.round(rawX1));
        const ey = Math.min(screenH, Math.round(rawY1));
        const sw = ex - sx;
        const sh = ey - sy;

        if (sw >= 24 && sh >= 24) {

          const totalW = Math.max(1, rawX1 - rawX0);
          const totalH = Math.max(1, rawY1 - rawY0);
          cropMap = {
            rx0: (sx - rawX0) / totalW,
            ry0: (sy - rawY0) / totalH,
            rw: sw / totalW,
            rh: sh / totalH
          };
          processed = await buildOcrCanvases(activeScreenshotBitmap, sx, sy, sw, sh);
        }
      }

      if (!processed) {
        usedMethod = "fetch";
        fallbackBitmap = await fetchImageAsBitmap(payload);
        processed = await buildOcrCanvases(fallbackBitmap, 0, 0, fallbackBitmap.width, fallbackBitmap.height);
      }

      const worker = await getOrCreateWorker();

      const pass1 = await worker.recognize(processed.normalBlob);
      let finalLines = extractNormalizedLines(pass1.data, processed.width, processed.height, cropMap);

      const needBrightPass =
        countMeaningfulChars(finalLines) < 5 ||
        (processed.avgLum < 135 && countCjkChars(finalLines) < 6);
      if (needBrightPass && processed.brightTextBlob) {
        const pass2 = await worker.recognize(processed.brightTextBlob);
        const extraLines = extractNormalizedLines(pass2.data, processed.width, processed.height, cropMap);
        finalLines = mergeOcrLines(finalLines, extraLines);
      }

      const compactResult = { lines: finalLines };

      if (fullCacheKey) {
        saveToCache(fullCacheKey, compactResult);
      }

      scheduleWorkerRecycle(IDLE_TIMEOUT_MS);
      return {
        ok: true,
        fromCache: false,
        method: usedMethod,
        result: compactResult
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      };
    } finally {
      if (fallbackBitmap !== null) {
        try {
          fallbackBitmap.close();
        } catch (_err) {

        }
      }
    }
  });

  taskQueue = currentTask.catch(() => {});
  return currentTask;
}

async function flashUnsupportedBadge(tabId) {
  try {
    await browser.action.setBadgeBackgroundColor({ tabId: tabId, color: "#d9480f" });
    await browser.action.setBadgeText({ tabId: tabId, text: "!" });
    setTimeout(() => {
      browser.action.setBadgeText({ tabId: tabId, text: "" }).catch(() => {});
    }, 2000);
  } catch (_err) {

  }
}

async function toggleFindBarInTab(tabId) {
  if (typeof tabId !== "number") return;

  try {
    await browser.tabs.sendMessage(tabId, { type: "TOGGLE_FIND_BAR" });
    return;
  } catch (_firstErr) {

  }

  try {
    await browser.scripting.executeScript({
      target: { tabId: tabId },
      files: ["src/zh_convert.js", "src/content.js"]
    });
    await browser.tabs.sendMessage(tabId, { type: "TOGGLE_FIND_BAR" });
  } catch (injectErr) {
    console.warn("[SightFind] 当前系统页面不支持注入查找框:", injectErr);
    flashUnsupportedBadge(tabId);
  }
}

browser.action.onClicked.addListener((tab) => {
  if (tab && typeof tab.id === "number") {
    toggleFindBarInTab(tab.id);
  }
});

browser.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-sightfind") return;
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  if (tabs.length > 0 && typeof tabs[0].id === "number") {
    toggleFindBarInTab(tabs[0].id);
  }
});

browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || typeof message.type !== "string") {
    return undefined;
  }

  if (message.type === "CAPTURE_VIEWPORT") {
    const windowId = sender && sender.tab ? sender.tab.windowId : null;
    return captureScreenForCrop(windowId, message.dpr).catch((err) => ({
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    }));
  }

  if (message.type === "RELEASE_VIEWPORT") {
    releaseScreenshotBitmap();
    return Promise.resolve({ ok: true });
  }

  if (message.type === "OCR_IMAGE") {
    return enqueueOcrTask(message);
  }

  if (message.type === "CLEAR_OCR_CACHE") {
    ocrResultCache.clear();
    return Promise.resolve({ ok: true });
  }

  if (message.type === "FIND_BAR_CLOSED") {
    releaseScreenshotBitmap();
    scheduleWorkerRecycle(15000);
    return Promise.resolve({ ok: true });
  }

  return undefined;
});
