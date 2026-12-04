# Introduction

> Product intro (also summarized in the root README).

<a id="acknowledgements"></a>

## Acknowledgements

BMXt stands on the work of communities and tools that made keyboard-centric browsing and modern extension development possible.

* Deep gratitude to the **Vim/Neovim community** for modal editing standards that remain unmatched, and to pioneers such as **[Vim](https://www.vim.org/)** and **[Vimium](https://github.com/philc/vimium)** for keyboard-first web navigation.
* Special thanks to the open-source ecosystems powering this project: **React**, **TypeScript**, **Rust** and **WebAssembly**, **[WXT](https://wxt.dev/)** / **Vite**, and the broader web extension developer community.
* Thanks also to the **[Chrome Web Store](https://chromewebstore.google.com/)** for providing a place to distribute the extension, and to **[Vivaldi](https://vivaldi.com/)** for making Chrome Web Store extensions usable directly on **Android**.
* Thanks to **[Cursor](https://cursor.com/)** for serving as an amplifier that helps turn a developer’s ideals into working software.

<a id="introduction"></a>

## Introduction


**BMXt** is a UI for **keyboard-centric browser control** in Chrome. It exists because the author is not satisfied with today’s out-of-the-box browser experience.

It has a **terminal-style** prompt and log, but it is designed as a **command surface for manipulating the whole browser**—broader than a classic terminal emulator—and it aims to keep your hands on the keyboard in a relaxed posture while reducing how often you reach for tabs and windows.

**About the name** — a play on **Browser Manipulator X Terminal**:

- **X**
  - **UX** improvement
  - Inclusive “cross-over” use for many kinds of people
  - Open-ended, command-driven growth (exponential / unbounded feel)
- **t**
  - **T**erminal (first letter)
  - The extension as a **plus** layered on your browser (the idea in the letter **t**)

The project is still in its early days, but **BMXt is available on the [Chrome Web Store](https://chromewebstore.google.com/detail/bmxtdemo/ljadfdncbodcdkmhfneeopomipanafil)**. The author believes the keyboard can take you “anywhere,” will keep adding features, and wants to keep building BMXt as a **tool that stays human-centered**.

The sections below describe what BMXt can do today.
Please also take a look at the demo video.

<a id="seed-project"></a>

## 🛠 Seed Project


This repository is a dedicated shell built with **Chrome Extension (Manifest V3) + [WXT](https://wxt.dev/)**. It runs in its own dedicated popup window (tab bar–less single-page chrome via `chrome.windows.create({ type: "popup" })`), not the toolbar action popup. The author handles technical decision-making and verification/design/testing, while implementation is done 100% with an AI assistant (Cursor). At this stage, the project is positioned as a validation and seeding phase focused on eliminating behavioral breakage and polishing UX.

<a id="demo-video"></a>

## 📺 Demo Video

Note: The demo video currently covers the group creation part of the available features.




https://github.com/user-attachments/assets/2e418356-cfce-479a-9880-185e542c5fad







<a id="universal-design-intent"></a>

## ♿️ Universal Design Intent


BMXt is not only an efficiency tool for engineers; it also aims to build reliable, low-effort interaction paths by reducing mouse dependency, keeping key operations consistent, and coexisting well with IME input.

