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

<img src="./site/welcome/BMXt_image.jpg" alt="BMXt" width="50%">


## How to use BMXt

So if you are not “bouncing between the mouse and shortcuts,” how do you use it?

**👉️Control the browser from the command line**

BMXt started with a goal much like a Windows or Linux command prompt: use the browser from the command line alone.\
The reason was simple:

>“I don’t want to take my hands off the keyboard”\
>Move several tab groups into a new window in one go\
>Search across browsers


—those small frictions while you are trying to stay focused on work.


**👉️Connect many browsers**

This feature also came from “small improvements at work.”\
Depending on the job, you may run Chrome, Firefox, and more at once.\
Switching windows every time you move between them is a hassle.

So if you install the same **BMXt** in each and let them talk over WebRTC, you can do things like “search from Chrome’s BMXt, including Firefox.”


**👉️Automate with an LLM**

Command-line control means “text-only operation,” so it pairs naturally with today’s LLMs.\
Wiring up the MCP protocol and saying “just connect an LLM and let it drive multiple browsers” is a natural next step.

To make that real, we ship **BMXtCLI**, a Rust binary that also acts as a local WebRTC hub—a controller on your PC.\
Prebuilt binaries are available from this repository’s Releases.

That is how things like “bookmark every Chrome tab into folders by tab-group name, then move them into Firefox” became possible.\
And humans do not have to memorize every command.


**👉️Automate with shell scripts**

Honestly, this part has not been tried much yet.\
But when an LLM drives BMXt, it already does things like “list tabs, write them to a text file, then feed that into a bookmark command”—so turning the same flow into a shell script should be straightforward.


…And so on. BMXt grew as a command-line tool; how you use it depends on your ideas.

The extension UI and the command engine are fully separate (even as languages), so in theory you could even put a more convenient GUI on top—not only the command line.

Having said that, start by installing the extension from the links below.\
As noted at the top, there is no account registration—try it freely.

It runs fully locally.


**[Chrome Web Store](https://chromewebstore.google.com/detail/bmxtdemo/ljadfdncbodcdkmhfneeopomipanafil)**

**[Firefox Browser ADD-ONS](https://addons.mozilla.org/en-US/firefox/addon/bmxt/)**

**About the name** — a play on **BMXt — Browser Manipulator X Terminal (Chrome & Firefox MCP / CLI Controller)**:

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
