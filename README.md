# chat-timestamps

A Claude Code mod that puts a small date and time under every message in the transcript, yours and Claude's, so you can tell when things happened when you come back to an old session.

```
Tue, Dec 15, 2026 · 10:41:09 AM
Claude · Tue, Dec 15, 2026 · 10:42:30 AM
```

The times come from the session's saved transcript, so resumed sessions show when each message was actually sent, not when you reopened it. They are right-aligned, dimmed, and use the smallest text size. Works in the Claude desktop app's Code tab and in the terminal.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install chat-timestamps --marketplace argentstygian/claude-chat-timestamps
```

Or from a shell:

```
claude plugin install chat-timestamps --marketplace argentstygian/claude-chat-timestamps
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `argentstygian/claude-chat-timestamps`, then **Add plugin**.

A mod installed at the user scope loads in the desktop app's local Code-tab sessions too.

## License

[MIT](LICENSE)
