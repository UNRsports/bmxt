# BMXt

> **English** documentation is first; **[日本語](README.ja.md)** is in a separate file.
>
> Full specs: **[`docs/`](docs/)**. Public welcome / privacy pages: **[`site/`](site/)** (GitHub Pages).

## Acknowledgements

BMXt exists thanks to the communities and tools that people all over the world have built.\
Heartfelt thanks for the many libraries it is allowed to use.


## Introduction

Tired of “picking which browser to use”?\
Whichever you choose, the tab layout and chrome shift a little—and you still end up bouncing between the mouse and shortcuts.

>I just want to browse the web; I don’t want to register an account or send my information elsewhere.\
>How do you reach what you need by the shortest path—from open tabs and from history?\
>When you use several browsers for different purposes, how do you see the whole picture?\
>When you want to organize tabs and bookmarks efficiently with natural language, on your own PC only?\

We’re supposed to be using “software,” yet the way we use it is fixed—and it isn’t soft at all.\
It can do so much more; let’s love our tools a little more 🕺💕

Everything is documented here, and there are a few modest movies on YouTube.\
The author wants to keep building BMXt as a tool that stays close to people—helping each user realize an “ease of use of information” that fits them.

**[Chrome Web Store](https://chromewebstore.google.com/detail/bmxtdemo/ljadfdncbodcdkmhfneeopomipanafil)**

**[Firefox Browser ADD-ONS](https://addons.mozilla.org/en-US/firefox/addon/bmxt/)**

**About the name** — a play on **Browser Manipulator X Terminal (Chrome & Firefox MCP / CLI Controller)**:

- **X**
  - **UX** improvement
  - Inclusive “cross-over” use for many kinds of people
  - Open-ended, command-driven growth (exponential / unbounded feel)
- **t**
  - **T**erminal (first letter)
  - The extension as a **plus** layered on your browser (the idea in the letter **t**)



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
