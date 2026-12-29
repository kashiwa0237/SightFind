<div align="center">
  <img src="icons/icon-128.png" width="88" height="88" alt="SightFind Logo" />
  <h1>SightFind</h1>
  <p><strong>让网页里的图片文字，也能像普通文字一样一键查找</strong></p>
  <p>
    <img src="https://img.shields.io/badge/Firefox-140%2B-FF7139?style=flat-square&logo=firefox-browser&logoColor=white" alt="Firefox 140+" />
    <img src="https://img.shields.io/badge/Manifest-V3-0060DF?style=flat-square" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/OCR-100%25%20Offline-00875A?style=flat-square" alt="100% Offline" />
    <img src="https://img.shields.io/badge/License-MIT-7C3AED?style=flat-square" alt="MIT License" />
  </p>
</div>

---

### 产品简介

浏览网页时，浏览器自带的 `Ctrl + F` 只能查找普通文字，遇到长图文章、技术截图、数据图表或视频封面里的文字时完全无能为力。

**SightFind** 是一款轻量、纯本地离线的 Firefox 浏览器插件，专门用来解决**“网页图片内文字无法直接搜索”**的痛点：

- **图文同步查找**：打开左下角简洁搜索框，一次输入同时检索网页普通文字与图片内的中英文字符，按回车即可来回跳转定位。
- **简繁互通 & 异色标注**：无需切换语言，默认同时支持简体中文、繁体中文与英文；搜简体可同步找出繁体（反之亦然），繁体结果以专属紫色高亮清晰区分。
- **醒目高亮 & 一键复制**：命中的图片四周自动亮起发光虚线方框，图内命中词句精准高亮，点击即可一键复制图片里的文字。
- **轻量安全、纯本地离线**：基于内置离线 WebAssembly OCR 引擎，所有识别都在本地完成、不上传任何网页数据；按需仅扫描当前屏幕可见图片，空闲后自动释放内存。

---

### 快速使用

- **商店安装**：在 Firefox Add-ons 商店搜索 **SightFind** 直接安装。
- **本地加载**：在 Firefox 打开 `about:debugging#/runtime/this-firefox` → 点击「临时载入附加组件」→ 选择本项目根目录的 `manifest.json`。
- **呼出查找**：在任意普通网页点击工具栏 **SightFind** 图标，或按快捷键 **`Ctrl + Shift + F`**。

---

### 项目说明

- 隐私政策详见 [PRIVACY.md](./PRIVACY.md)（零数据收集、零上传）。
- 开源协议为 [MIT License](./LICENSE)；离线 OCR 引擎与简繁词表分别致谢 [tesseract.js](https://github.com/naptha/tesseract.js)、[tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) 与 [OpenCC](https://github.com/BYVoid/OpenCC)。
