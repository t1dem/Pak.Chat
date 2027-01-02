# Privacy and network access

Chats, files and settings are in `~/Library/Application Support/Pak.Chat`. The app has no server and no analytics. `claude` and `codex` do the sign-in and keep it, separately from your terminal.

The app writes errors into a log on your Mac. Nothing sends it anywhere. **Settings → About → Show log** opens its folder, so that you can attach the file to a report. Your messages, answers and chat titles are not written into it. Errors from `claude` and `codex` are copied with emails, keys and your home folder taken out, but such an error could still quote a part of your message.

## What connects to the internet

- **Answers.** Your messages go to Anthropic or OpenAI through their programs.
- **Claude Code and Codex.** If the app has installed them, it looks for a new version once a day. It downloads them from Anthropic and OpenAI, checks them against the checksums they publish and keeps them in its own folder.
- **Photos.** A model can search Wikimedia Commons and Openverse, or open a web page in a hidden window to find pictures. Pictures that come from anywhere else load only when you click them.
- **Site icons.** The icon next to a source comes from Google, which sees the name of the site.
- **Prices.** The price list for the Usage page comes from models.dev, at most once a day. Your usage is not sent anywhere.
- **Dictation.** Language packs come from Hugging Face when you download them. What you say stays on your Mac.

## Web pages can carry instructions

A web page can contain text written to steer the model. Models can open web pages on their own, so keep that in mind when a chat has something private in it.

A model can read your other chats too. You can turn that off in **Settings → Chat**.
