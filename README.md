<p align="center">
  <img src="app/public/icon.png" alt="PicoKeys Config GUI Logo" width="84" />
</p>

# PicoKeys Config GUI (`picokeys-config-gui`) v0.2

> **⚠️ 免責聲明：這是一個非官方的第三方開源工具，與 PicoKey 商業專案或原作者無任何關聯。**

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)

## 簡介

**picokeys-config-gui** 是一個跨平台的 **Pico Key（Pico FIDO & Pico HSM）桌面端配置與管理工具**。  
採用 **Electron + React + TypeScript + Tailwind CSS** 作為桌面圖形介面，並以模組化的 **Rust 核心（`core/`）** 同時支援 **PC/SC 智慧卡介面** 與 **WebCCID（WinUSB）直連通道**（可自動繞過 Windows WUDF CCID 驅動相容問題）。

## 專案架構

```text
picokeys-config-gui/
├── core/          # Rust 核心後端（PC/SC + WebCCID WinUSB、FIDO / OATH / HSM / PIV / OpenPGP / Rescue / CTAP2 HID）
├── app/           # Electron + React + Vite + Tailwind CSS 桌面應用程式
└── .github/       # 三平台（Windows / macOS / Linux）自動建置與 Release Workflow
```

## 主要功能

- **雙通道自動偵測**：同時支援傳統 **PC/SC** 與原生 **WebCCID (WinUSB)** 直連並自動去重。
- **晶片能力矩陣與自動反灰**：支援 **RP2350 / RP2040 / ESP32-S3 / ESP32-S2** 辨識，依硬體能力自動啟用／停用對應功能，並提供獨立的晶片支援對照表。
- **OATH 動態口令驗證器（TOTP / HOTP）**：
  - 支援貼上 `otpauth://` URI 快速新增、即時倒數與進度條、單筆計算、刪除、重置。
  - 支援純 Rust **PBKDF2-HMAC-SHA1**（1000 次迭代）密碼保護、解鎖與移除密碼。
- **Pico HSM 完整管理**：
  - 初始化 / 重新格式化、User PIN 驗證/變更/解鎖、物件列表與安全刪除。
  - 非對稱金鑰對產生（`ECC-P256` / `ECC-P384` / `ECC-K256` / `RSA-2048`），自動解析並匯出 **SPKI PEM** 公鑰（複製／下載 `.pem`）。
  - DKEK 狀態查詢、Share 匯入，以及金鑰加密備份（Wrap / Unwrap）。
  - 動態選項（實體按鍵確認、金鑰使用計數器）、硬體 RTC 時間同步、TRNG 亂數測試。
- **PIV Smart Card**：
  - 槽位（`9A / 9C / 9D / 9E`）狀態查詢、PIN 驗證/變更。
  - **Management Key 相互驗證**（純 Rust 單區塊 3DES / AES-128 / AES-256）、槽位金鑰產生與 X.509 DER 憑證寫入。
- **OpenPGP Card**：
  - 卡片與指紋槽位查詢、PW1/PW3 驗證與變更。
  - Admin（PW3）產生金鑰（`Sign / Decrypt / Auth`）與持卡人姓名、語言、公鑰 URL 更新。
- **Passkeys / CTAP2（USB HID）**：
  - 讀取 `getInfo`、`pinRetries` 與執行 `reset`。
  - Windows 非管理員權限被阻擋時，自動提供**以系統管理員重啟**按鈕與系統／Chrome 安全金鑰管理捷徑。
- **通用硬體 PHY 配置與 RP2350 Secure Boot**：
  - 精準欄位寫入（USB VID/PID、產品名稱、LED 驅動/GPIO/亮度、觸摸逾時、ECC 曲線）。
  - RP2350 安全啟動查詢、開啟與硬體鎖定（雙重確認）。
- **安全稽核報告 & 介面體驗**：
  - 一鍵匯出 JSON 稽核報告、單頁出廠重置。
  - 內建 5 款低眩光護眼主題（柔霧石板、暖紙燕麥、鼠尾草綠、暮光藍灰、暖炭石墨）與可收合 APDU HEX 控制台。

## 畫面預覽

![PicoKeys Config GUI 主介面](docs/screenshots/home.png)

## 開發與建置

### 環境需求
- **Rust** (1.85+ / Edition 2024)
- **Node.js** (20+) & npm
- Linux 需額外安裝：`sudo apt install -y pkg-config libpcsclite-dev libudev-dev`

### 1. 檢查、測試與編譯 Rust 核心

```bash
cargo clippy --manifest-path core/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path core/Cargo.toml
cargo build --release --manifest-path core/Cargo.toml
```

### 2. 安裝與啟動 Electron 桌面應用

```bash
cd app
npm install

# 開發模式（熱重載）
npm run dev

# 正式建置並啟動
npm run start

# 打包為平台安裝檔（Windows NSIS/Portable、macOS DMG、Linux AppImage）
npm run dist
```

## GitHub Actions 自動打包（三平台）

推送至 GitHub 後，前往 **Actions → Build and Release**：
- **手動打包**：點擊 `Run workflow`，完成後於 Artifacts 下載 Windows (`.exe`)、macOS (`.dmg`)、Linux (`.AppImage`)。
- **正式發佈**：建立新的 GitHub Release（例如 `v0.2.0`），CI 會自動編譯三平台檔案並附掛至該 Release。

## 授權條款

本專案採用 [**GNU Affero General Public License v3.0 (AGPLv3)**](LICENSE) 授權條款。
