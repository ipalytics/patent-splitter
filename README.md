# Patent Splitter ✂️

Split bulk patent files into individual documents.

A USPTO weekly full-text zip holds one large file with thousands of patents in it.
`patent-splitter` streams it and emits each document exactly as it appears in the source, byte for
byte, using memory bounded by the largest document.

**Status:** skeleton. Nothing is split yet.

## Development

```sh
nvm use
npm install
npm run check
```

[AGENTS.md](AGENTS.md) has the code rules and the full command list.
