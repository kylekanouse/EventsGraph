# Contributing

Issues are welcome: bugs, questions and ideas. Small fixes can come straight as a pull request; for anything larger,
please open an issue first, so we can agree on the approach before you spend time on it. Report security problems as
[`SECURITY.md`](SECURITY.md) describes, not in an issue.

[Run it](README.md#run-it) explains the setup. Before opening a pull request, run what CI runs:

```sh
npm run lint -- --max-warnings 0
npx tsc -p tsconfig.server.json --noEmit
npx tsc -p tsconfig.json --noEmit
npm test
npm run build
```

- **New sources** join through the [connector spec](docs/CONNECTOR_SPEC.md), without changes to the viewer. Check a
  remote source with `npm run check-source -- <url>`.
- **Commit subjects** start with `ADDED:`, `CHANGED:`, `REMOVED:`, `FIXED:` or `UPDATED:`.
- **Changes a user would notice** get an entry under `[Unreleased]` in [`CHANGELOG.md`](CHANGELOG.md).
- **Licence and sign-off.** Contributions are accepted under the project's [Apache License 2.0](LICENSE). Sign off each
  commit with `git commit -s`, which certifies the [Developer Certificate of Origin](https://developercertificate.org/):
  that you have the right to submit the work under that licence.
