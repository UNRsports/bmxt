# BMXt

> **English** documentation is first; **[日本語](README.ja.md)** is in a separate file.
>
> Full specs: **[`docs/`](docs/)**. Public welcome / privacy pages: **[`site/`](site/)** (GitHub Pages).

## Acknowledgements

BMXt stands on the work of communities and tools that made keyboard-centric browsing and modern extension development possible.

* Deep gratitude to the **Vim/Neovim community** for modal editing standards that remain unmatched, and to pioneers such as **[Vim](https://www.vim.org/)** and **[Vimium](https://github.com/philc/vimium)** for keyboard-first web navigation.
* Special thanks to the open-source ecosystems powering this project: **React**, **TypeScript**, **Rust** and **WebAssembly**, **[WXT](https://wxt.dev/)** / **Vite**, and the broader web extension developer community.
* Thanks also to the **[Chrome Web Store](https://chromewebstore.google.com/)** for providing a place to distribute the extension, and to **[Vivaldi](https://vivaldi.com/)** for making Chrome Web Store extensions usable directly on **Android**.
* Thanks to **[Cursor](https://cursor.com/)** for serving as an amplifier that helps turn a developer’s ideals into working software.

## Introduction

**BMXt** is a UI for **keyboard-centric browser control**. It exists because the author is not satisfied with any existing out-of-the-box browser experience.

It has a **terminal-style** prompt and log, but it is designed less as a classic terminal emulator and more as a **command-line tool for controlling the whole browser**—with a broad image of that surface—so you can keep your hands on the keyboard in a relaxed posture and efficiently manage and operate the information you meet while browsing: tabs and windows, of course, and also history and page content.

It is an efficiency tool for engineers, and it also aims to keep building **reliable, low-effort interaction paths** (less dependence on mouse-oriented UI, consistent key operations, coexistence with IME, and more).

**About the name** — a play on **Browser Manipulator X Terminal**:

- **X**
  - **UX** improvement
  - Inclusive “cross-over” use for many kinds of people
  - Open-ended, command-driven growth (exponential / unbounded feel)
- **t**
  - **T**erminal (first letter)
  - The extension as a **plus** layered on your browser (the idea in the letter **t**)

The project is still in its early days, but you can install it easily from the web stores of the browsers below.
No account registration is required to get started.

**[Chrome Web Store](https://chromewebstore.google.com/detail/bmxtdemo/ljadfdncbodcdkmhfneeopomipanafil)**
**[Firefox Browser ADD-ONS](https://addons.mozilla.org/en-US/firefox/addon/bmxt/)**

The author believes the keyboard in front of you can take you “anywhere,” will keep adding features, and wants to keep building BMXt as a **tool that stays human-centered**.

Please also take a look at the demo videos.


## 📺 Demo Videos

**[BMXt overview (1)](https://youtu.be/GP_JY038InM?si=n-XHKS112N3I8LJq)**

BMXt is a handy tool for controlling your web browser in various ways—from AI to the keyboard.

**[BMXt overview (2)](https://youtu.be/B5LJTm9GWaM?si=yB2_jvI4xj61xZAb)**

BMXt is a handy tool for controlling your web browser in various ways—from AI to the keyboard.

**[MCP dual-browser live control](https://youtu.be/P-4FtQehh2s?si=C8jxvstlbMmIJSuW)**

Raw, unedited screen capture demonstrating BMXt controlling live Google Chrome and Mozilla Firefox instances simultaneously from a single MCP-compatible chat interface (Grok Build).

Zero cloud relays / local WebRTC mesh + Rust CLI/MCP hub
Live browser profiles (non-headless)
Commands executed: tab, dom, nav

Timestamps:
- 0:00 Prompt input & parallel initialization
- 0:24 Chrome & Firefox navigate to Google simultaneously
- 0:48 Parallel search for "BMXt extension"
- 1:58 Resolving store URLs & opening in new tabs
- 2:26 Landing on Chrome Web Store & Firefox Add-ons simultaneously

## Quick start

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

Load unpacked from **`.output/chrome-mv3-dev`** in `chrome://extensions` (Developer mode). Full steps: **[Development](docs/development.md)**.

## Documentation

| Doc | Topic |
|-----|--------|
| [Overview & key specs](docs/overview.md) | Technical overview, permissions, reproducible builds, pnpm |
| [Commands](docs/commands.md) | Token model, command list, and per-command specs under [`docs/commands/`](docs/commands/) |
| [Architecture](docs/architecture.md) | Prompt semantics, closed IR, bmxtRule / bmxtCandidate, jobs, adding commands |
| [Key bindings](docs/keybindings.md) | Prompt key bindings |
| [Development](docs/development.md) | Dev startup, testing, layout, sources, release notes procedure |
| [Build & store](docs/build-and-store.md) | Production build, store submission, license, roadmap |
| **[`site/`](site/)** | GitHub Pages: privacy (`index.html`), welcome (`welcome.html`) |

Package-local notes: [`tests/README.md`](tests/README.md), [`hosts/README.md`](hosts/README.md), [`hosts/cli/README.md`](hosts/cli/README.md).

Japanese docs: **[`docs/ja/`](docs/ja/)** · Root Japanese README: **[README.ja.md](README.ja.md)**.

## License

This project is licensed under [Apache License 2.0](./LICENSE).

## Roadmap

1. UI and behavior: design, implementation, and testing
2. Refine key operations in the core **tab** command / picker flows
3. ~~Add history and bookmark operations~~ — **done** (`bookmark` / `history`; see **[docs](docs/commands/bookmark.md)**)
4. Improve multi-terminal behavior
5. Support pure command-line operation and additional automation flows — **in progress** (`bmxt exec` / **`bmxt mcp`**; visual loop via **`tab -shot`** + discrete **`nav`**)
6. **Terminal CLI peer (`hosts/cli`)** — see **[docs/commands/cli.md](docs/commands/cli.md)** · todo §10–§21; polish packaging / same-PC smoke
