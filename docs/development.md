# Development

You need Node.js 22.12 or later, pnpm, Xcode's command line tools, `meson`, `ninja` and `pkg-config`.

```bash
pnpm install
pnpm programs   # once, builds ffmpeg
pnpm dev
```

`pnpm dev` keeps its data apart from the installed app.

| Command | What it does |
| --- | --- |
| `pnpm typecheck` | Checks the types |
| `pnpm test` | Runs the tests |
| `pnpm package` | Builds the app into `dist/mac-arm64` |

The first `pnpm package` takes about two minutes, mostly because it compiles the ffmpeg that models use to look into video and sound. The app is signed only for local use.
