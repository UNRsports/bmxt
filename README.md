# BMXt

> **English** documentation is first; **[日本語](README.ja.md)** is in a separate file.
>
> Full specs: **[`docs/`](docs/)**. Public welcome / privacy pages: **[`site/`](site/)** (GitHub Pages).

## Acknowledgements

BMXt stands on the work of the communities and tools that made modern extension development possible, and is grateful for the many libraries it builds on.


## Introduction

**BMXt** is a **unified operation environment** for controlling multiple browsers together.
It was built because, beyond mouse and keyboard-shortcut-centric workflows, the author wanted to propose freer ways to **view and manage information through the browser**.

>How do you reach the information you need by the shortest path—from open tabs and from history?
>When you use several browsers for different purposes, how do you see the whole picture?
>When you want to automate browser-based research efficiently with natural language, on your own PC only?

It has a **terminal-style** prompt and log, but it is designed less as a classic terminal emulator and more as a **command-line tool for controlling the whole browser**—with a broad image of that surface—so you can keep your hands on the keyboard in a relaxed posture and efficiently manage and operate the information you meet while browsing: tabs and windows, of course, and also history and page content.

Furthermore, it is designed and distributed as a set of an **extension with built-in BMXt command processing** and a **CLI binary that assists the extension from the local PC**—so beyond human operation, you can automate with shell scripts, and use the built-in WebRTC mesh and MCP support to have an LLM drive any number of browsers across sessions.

The project is still in its early days, but you can install it easily from the web stores of the browsers below.
No account registration is required to get started.

The author wants to keep building BMXt as a tool that stays close to people—by helping each user realize an “ease of use of information” that fits them.

**[Chrome Web Store](https://chromewebstore.google.com/detail/bmxtdemo/ljadfdncbodcdkmhfneeopomipanafil)**

**[Firefox Browser ADD-ONS](https://addons.mozilla.org/en-US/firefox/addon/bmxt/)**

**About the name** — a play on **Browser Manipulator X Terminal**:

- **X**
  - **UX** improvement
  - Inclusive “cross-over” use for many kinds of people
  - Open-ended, command-driven growth (exponential / unbounded feel)
- **t**
  - **T**erminal (first letter)
  - The extension as a **plus** layered on your browser (the idea in the letter **t**)


Please also take a look at the demo videos.

## 📺 Demo Videos



👇️ You can operate the browser without a mouse. Experience comfortable keyboard operation with BMXt’s assistive features.

[![BMXt 概要（1）](https://img.youtube.com/vi/GP_JY038InM/hqdefault.jpg)](https://www.youtube.com/watch?v=GP_JY038InM)



👇️ Even with many browsers, everything on your computer can be controlled freely from one place.

[![BMXt 概要（2）](https://img.youtube.com/vi/B5LJTm9GWaM/hqdefault.jpg)](https://www.youtube.com/watch?v=B5LJTm9GWaM)



👇️ BMXt speaks MCP and is LLM-friendly. Ask in natural language to drive Chromium-based and Firefox browsers across sessions.

[![MCP による Chrome / Firefox 同時操作](https://img.youtube.com/vi/P-4FtQehh2s/hqdefault.jpg)](https://www.youtube.com/watch?v=P-4FtQehh2s)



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
| [Changelog](docs/changelog.md) | Extension and CLI version history (paired releases) |
| [Build & store](docs/build-and-store.md) | Production build, store submission, license |
| [`site/`](site/) | GitHub Pages: privacy (`index.html`), welcome (`welcome.html`) |

Package-local notes: [`tests/README.md`](tests/README.md), [`hosts/README.md`](hosts/README.md), [`hosts/cli/README.md`](hosts/cli/README.md).

Japanese docs: **[`docs/ja/`](docs/ja/)** · Root Japanese README: **[README.ja.md](README.ja.md)**.

## License

This project is licensed under [Apache License 2.0](./LICENSE).
