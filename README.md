# Pak Chat

A macOS chat app for Claude and ChatGPT. It runs the official `claude` and `codex` programs on your Mac, so the answers use the plan you already pay for. You can switch between the two in the middle of a chat.

Version 0.1, for Macs with Apple silicon and macOS 13 or later. There is no download yet, so you build it yourself.

## What it does

- Web search with sources, and photos inside answers.
- Charts, diagrams and small interactive tools drawn in the answer.
- Files: PDF, Word, Excel, PowerPoint, code, archives, video and sound. Previews open in the app.
- Branches, edits and retries, and messages you send while an answer is being written.
- Search over all chats. A model can read your other chats too, unless you turn that off.
- Profiles, each with its own accounts and chats.
- Usage by day and model, in tokens and at API prices.
- Dictation that runs on your Mac.

## Before you start

Claude answers through [Claude Code](https://code.claude.com/docs/en/setup), and ChatGPT through [Codex](https://github.com/openai/codex#quickstart). If you already have them, the app uses yours. If not, click **Install** next to the account: the app downloads the program from Anthropic or OpenAI, checks it against the checksum they publish and keeps it up to date. It stays in the app's own folder and doesn't touch your terminal.

You sign in from the app, separately from your terminal. For Claude you can use a subscription, an Anthropic Console account (billed at API prices) or your organization's SSO. For ChatGPT you use your ChatGPT account.

## Build

You need Node.js 22.12 or later, pnpm, Xcode's command line tools, `meson` and `ninja`.

```sh
pnpm install
pnpm package
open "dist/mac-arm64/Pak Chat.app"
```

The first build takes about two minutes longer, because it compiles the ffmpeg that models use to look into video and sound. The app is signed only for local use.

For development:

```sh
pnpm programs   # once, builds ffmpeg
pnpm dev
pnpm typecheck
pnpm test
```

`pnpm dev` keeps its data apart from the installed app.

## Your data

Chats, files and settings are in `~/Library/Application Support/Pak Chat`. The app has no server and no analytics. `claude` and `codex` do the sign-in and keep it.

The app connects to the internet for:

- **Answers.** Your messages go to Anthropic or OpenAI through their programs.
- **Claude Code and Codex.** If the app has installed them, it looks for a new version once a day.
- **Photos.** A model can search Wikimedia Commons and Openverse, or open a web page in a hidden window to find pictures. Pictures that come from anywhere else load only when you click them.
- **Site icons.** The icon next to a source comes from Google, which sees the name of the site.
- **Prices.** The price list for the Usage page comes from models.dev, at most once a day. Your usage is not sent anywhere.
- **Dictation.** Language packs come from Hugging Face when you download them. What you say stays on your Mac.

A web page can contain instructions written for the model. Models can open web pages on their own, so keep that in mind when a chat has something private in it.

## License

[MIT](LICENSE). The app also includes [ffmpeg](https://ffmpeg.org) (LGPL 2.1), [dav1d](https://code.videolan.org/videolan/dav1d) (BSD 2-Clause) and TinyASR (Apache 2.0) under their own licenses.

Pak Chat is not made or endorsed by Anthropic or OpenAI.
