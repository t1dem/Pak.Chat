<p align="center">
  <img src="./.github/readme/icon.png" width="80" height="80" alt="Pak.Chat logo" />
</p>

<h1 align="center">Pak.Chat</h1>

<p align="center">Claude and ChatGPT in one Mac app.</p>

<p align="center">
  <a href="#install"><strong>Install</strong></a> ·
  <a href="./docs/privacy.md">Privacy</a> ·
  <a href="./docs/development.md">Development</a>
</p>

<p align="center">
  <img src="./.github/readme/hero.webp" width="100%" alt="Pak.Chat with a list of chats and an answer from Claude: a savings chart with two sliders" />
</p>

Pak.Chat runs the official Claude Code and Codex programs on your Mac and gives them one chat window. Ask Claude, then switch to ChatGPT in the middle of the same chat.

Use the subscription you already have. Pak.Chat is free and open source.

## Install

You need a Mac with Apple silicon and macOS 13 or later. There is no download yet, so you build the app yourself. It takes a few minutes.

### Build the app

Get the tools with [Homebrew](https://brew.sh):

```bash
xcode-select --install
brew install node pnpm meson pkgconf
```

Then build the app and put it into Applications:

```bash
git clone https://github.com/t1dem/Pak.Chat.git
cd Pak.Chat
pnpm install
pnpm package
cp -R dist/mac-arm64/Pak.Chat.app /Applications/
```

### Sign in

Open **Settings → Accounts** and sign in to Claude, ChatGPT or both. If Claude Code or Codex is missing, click **Install** next to the account.

Claude works with a subscription, an Anthropic Console account billed at API prices, or your organization's SSO. ChatGPT works with your ChatGPT account.

### Update

Quit the app, then run this in the `Pak.Chat` folder. Your chats stay.

```bash
git pull
pnpm install
pnpm package
rm -rf /Applications/Pak.Chat.app
cp -R dist/mac-arm64/Pak.Chat.app /Applications/
```

## Features

- **Visual answers.** Charts, diagrams and small tools you can play with, drawn inside the answer.
- **Web search** with a source next to each fact, and photos where they help.
- **Files.** PDF, Word, Excel, PowerPoint, code, archives, video and sound.
- **Branches.** Edit a message, retry an answer or continue a chat in two directions.
- **Profiles.** Keep work and personal accounts and chats apart.
- **Usage.** See your tokens by day and model, and what they would cost at API prices.
- **Dictation** that runs on your Mac.

## Documentation

[Privacy and network access](./docs/privacy.md) · [Development](./docs/development.md)

## License

The source code is licensed under the [MIT License](./LICENSE). The app also includes [ffmpeg](https://ffmpeg.org) (LGPL 2.1), [dav1d](https://code.videolan.org/videolan/dav1d) (BSD 2-Clause) and TinyASR (Apache 2.0) under their own licenses.

## Trademarks and forks

The MIT license applies **only to the source code**. It does not cover the Pak.Chat name, wordmark or app icon.

If you publish a fork or your own build:

- **Use your own branding.** Replace the Pak.Chat name, wordmark and icon.
- **Say that your project is unofficial** and not made or endorsed by the author of Pak.Chat.

See [TRADEMARK.md](./TRADEMARK.md) for the full policy.

Pak.Chat is not made or endorsed by Anthropic or OpenAI.
