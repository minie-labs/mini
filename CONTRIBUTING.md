# Contributing to Mini

Thanks for taking the time to help with Mini!

## Getting help, reporting bugs, suggesting features

Found a bug or have an idea? [Open an issue](https://github.com/minie-labs/mini/issues/new/choose) and pick the template that fits. For a bug, say which Mini version you're on (Settings › About), your system, and the steps that make it happen.

Found a security problem? Please **don't** open an issue. Report it privately, as [SECURITY.md](SECURITY.md) explains.

## Contributing code

### Getting started

1. Install [Bun](https://bun.sh) and [Git](https://git-scm.com).
2. Fork the repository, then clone your fork.
3. In the folder, run:
   ```sh
   bun install
   bun run start
   ```
   `bun run start` builds Mini, watches for changes, and opens a development copy. That copy has its own profile, so it won't touch your everyday Mini.

### Finding your way around

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how Mini is put together: its processes, its main modules, and how its windows work.
- To find the code behind something you see on screen, search `localization/languages/en-US.json` for its words, then search the code for that string's name.

### Making a change

- Work on a branch of your fork, and keep each pull request to one change.
- Mini uses the [Standard](https://standardjs.com) code style: no semicolons, two spaces. Most editors have [a plugin](https://standardjs.com/#are-there-text-editor-plugins) that formats your code for you. `bun run test` checks it.
- Put any new words on screen in `localization/languages/en-US.json` and use them through `l('name')`. Don't write them into the code.
- Make sure `bun run build` works, and try your change in `bun run start`, before you open a pull request.
- Add a line for your change under `## Unreleased` in [CHANGELOG.md](CHANGELOG.md), in `### Added`, `### Changed`, `### Fixed` or `### Removed`. Write it for people who use Mini: what they'll notice, not what the code does.

### Opening a pull request

Describe what your change does and why, and how you tried it. Add screenshots for anything that looks different. Pull requests are squash-merged, so your branch's history doesn't need tidying.

If something is missing or unclear, please open an issue!

## Contributing translations

Mini's words live in `localization/languages`, one file per language. A string missing from a language is shown in English, so a partial translation is fine.

### Adding a new language

1. Find your language's code in [Chromium's list](https://source.chromium.org/chromium/chromium/src/+/main:ui/base/l10n/l10n_util.cc;l=68-259), for example `fr` or `pt-BR`.
2. In `localization/languages`, create a file named after it, such as `fr.json`.
3. Copy the contents of [en-US.json](localization/languages/en-US.json) into it.
4. Set `"name"` to the language's name in that language (for example `"Français"`), and `"identifier"` to its code.
5. Replace each English text on the right with your translation. Leave the names on the left as they are.
6. Optional: to see it in Mini, run `bun run start`, choose your language in **Settings › General › Language**, and restart Mini.
7. Open a pull request with the new file.

### Updating a language

1. Open your language's file in `localization/languages`.
2. Compare it with `en-US.json`. Strings that are in English but not in your file haven't been translated yet.
3. Add each one with the same name and your translation, and fix any translation that's out of date.
4. Open a pull request with the updated file.

## License

Mini is licensed under the [Apache License 2.0](LICENSE.txt). By contributing, you agree that your contribution is licensed under it too.
