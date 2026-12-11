# Contributing

Thanks for looking. Oh My Clawd is an alpha, so small, plain reports help most.

## Run the tests

You need Node 24 or newer. From the repository root:

```
npm test
```

This runs the small, engine-free checks in `public-test/`. They read git output, the ticket log and the words module; nothing here starts Claude Code. The mod itself runs inside the Claude Code engine and is checked by hand in the desktop app: install it, open a new chat, type `/clawd` and look at the pane.

## Report a bug or an idea

Open an issue and pick a form. For a bug, `/clawd feedback` fills in the version, and "Steps to reproduce" is the most useful field. Screenshots of the pane show your repository and branch names, so check them before you post.

## Licence

See [LICENSE](LICENSE). Third-party notices are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
