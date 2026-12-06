# BMXt

> **English** documentation is first; **[日本語](README.ja.md)** is in a separate file.
>
> Full specs: **[`docs/`](docs/README.md)**. Public welcome / privacy pages: **[`site/`](site/)** (GitHub Pages).

## Acknowledgements

BMXt stands on the work of communities and tools that made keyboard-centric browsing and modern extension development possible.

* Deep gratitude to the **Vim/Neovim community** for modal editing standards that remain unmatched, and to pioneers such as **[Vim](https://www.vim.org/)** and **[Vimium](https://github.com/philc/vimium)** for keyboard-first web navigation.
* Special thanks to the open-source ecosystems powering this project: **React**, **TypeScript**, **Rust** and **WebAssembly**, **[WXT](https://wxt.dev/)** / **Vite**, and the broader web extension developer community.
* Thanks also to the **[Chrome Web Store](https://chromewebstore.google.com/)** for providing a place to distribute the extension, and to **[Vivaldi](https://vivaldi.com/)** for making Chrome Web Store extensions usable directly on **Android**.
* Thanks to **[Cursor](https://cursor.com/)** for serving as an amplifier that helps turn a developer’s ideals into working software.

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

With the optional **terminal CLI peer** (`hosts/cli` / **BMXtCLI**), the same command grammar can drive a connected browser from a local shell or **MCP** client. **`tab -shot`** returns a DOM schematic (labeled interactive boxes as JPEG) plus operable **paths**, so agents can see → act (`nav -click` / `-type`) → re-check without relying on photographic screenshots. Details: **[docs/commands/cli.md](docs/commands/cli.md)** · [`hosts/cli/README.md`](hosts/cli/README.md).

Please also take a look at the demo video.

## 🛠 Seed Project

This repository is a dedicated shell built with **Chrome Extension (Manifest V3) + [WXT](https://wxt.dev/)**. It runs in its own dedicated popup window (tab bar–less single-page chrome via `chrome.windows.create({ type: "popup" })`), not the toolbar action popup. The author handles technical decision-making and verification/design/testing, while implementation is done 100% with an AI assistant (Cursor). At this stage, the project is positioned as a validation and seeding phase focused on eliminating behavioral breakage and polishing UX.

## 📺 Demo Video

Note: The demo video currently covers the group creation part of the available features.

https://github.com/user-attachments/assets/2e418356-cfce-479a-9880-185e542c5fad

## ♿️ Universal Design Intent

BMXt is not only an efficiency tool for engineers; it also aims to build reliable, low-effort interaction paths by reducing mouse dependency, keeping key operations consistent, and coexisting well with IME input.

## Quick start

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

Load unpacked from **`.output/chrome-mv3-dev`** in `chrome://extensions` (Developer mode). Full steps: **[Development](docs/development.md)**.

## Documentation

| Doc | Topic |
|-----|--------|
| **[`docs/`](docs/README.md)** | Index |
| [Introduction](docs/introduction.md) | Acknowledgements, intro, demo, universal design (full copy) |
| [Overview & key specs](docs/overview.md) | Technical overview, permissions, builds, pnpm |
| [Commands](docs/commands.md) | Token model, command list, per-command specs |
| [Architecture](docs/architecture.md) | Prompt semantics, closed IR, jobs, adding commands |
| [Key bindings](docs/keybindings.md) | Prompt key bindings |
| [Development](docs/development.md) | Dev startup, testing, layout, release notes |
| [Build & store](docs/build-and-store.md) | Production build, store submission, license, roadmap |
| **[`site/`](site/)** | GitHub Pages: privacy (`index.html`), welcome (`welcome.html`) |

Japanese docs: **[`docs/ja/`](docs/ja/README.md)** · Root Japanese README: **[README.ja.md](README.ja.md)**.

## License

This project is licensed under [Apache License 2.0](./LICENSE).

## Roadmap

1. UI and behavior: design, implementation, and testing
2. Refine key operations in the core **tab** command / picker flows
3. ~~Add history and bookmark operations~~ — **done** (`bookmark` / `history`; see **[docs](docs/commands/bookmark.md)**)
4. Improve multi-terminal behavior
5. Support pure command-line operation and additional automation flows — **in progress** (`bmxt exec` / **`bmxt mcp`**; visual loop via **`tab -shot`** + discrete **`nav`**)
6. **Terminal CLI peer (`hosts/cli`)** — see **[docs/commands/cli.md](docs/commands/cli.md)** · todo §10–§21; polish packaging / same-PC smoke
