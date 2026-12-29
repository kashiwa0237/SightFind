# SightFind Privacy Policy / 隐私政策

## 中文说明

SightFind 严格尊重用户隐私，所有功能 100% 在本地浏览器内离线运行：

1. **零数据收集与上传**：不收集、不追踪、不向任何外部服务器或第三方上传您的浏览历史、网页内容、搜索关键词、截屏或图片数据。
2. **纯本地离线识别**：所有图片文字识别（OCR）均依托扩展内置的 WebAssembly 引擎与本地语言模型在您的设备本地完成。
3. **本地偏好存储**：仅通过 `browser.storage.local` 在本地记住您的“识别图片”功能开关状态。
4. **权限用途说明**：
   - `activeTab` 与 `scripting`：仅在您主动点击图标或按下快捷键时按需注入查找界面，并截取当前可见区域图像用于本地 OCR。
   - `<all_urls>`：当可见区域截屏不可用时，作为本地拉取跨域图片的兜底方案。
   - `storage`：仅用于保存本地功能开关偏好。

---

## English

SightFind respects your privacy and operates **100% locally** inside your browser:

- **No Data Collection**: SightFind does not collect, store externally, track, or transmit any browsing history, webpage text, search queries, screenshots, or image data to any external server or third party.
- **Local Processing Only**: All Optical Character Recognition (OCR) runs completely offline on your device using bundled WebAssembly binaries and language models.
- **Local Preferences**: Only your basic toggle preference (whether image recognition is enabled) is stored locally via `browser.storage.local`.
- **Permissions Explanation**:
  - `activeTab` & `scripting`: Used to inject the search box UI on demand and capture visible viewport images when you invoke SightFind.
  - `<all_urls>`: Used as a fallback to fetch cross-origin webpage images locally for offline OCR when viewport capture is unavailable.
  - `storage`: Used solely to remember your local plugin toggle state.
