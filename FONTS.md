# fonts

all fonts are self hosted in `public/fonts` (woff2, latin subset). the page makes no request to google or any other font server. each font ships with its license text next to it.

| font | license | source |
| --- | --- | --- |
| Departure Mono 1.500 | SIL OFL 1.1 (Helena Zhang) | https://github.com/rektdeckard/departure-mono (release v1.500) |
| Commit Mono | SIL OFL 1.1 | https://commitmono.com, files via the npm package `@fontsource/commit-mono` 5.3.0 |
| Martian Mono | SIL OFL 1.1 (The Martian Mono Project Authors) | https://github.com/evilmartians/mono, files via `@fontsource/martian-mono` 5.3.0 |
| Azeret Mono | SIL OFL 1.1 (The Azeret Project Authors) | https://github.com/displaay/azeret, files via `@fontsource/azeret-mono` 5.3.0 |
| VT323 | SIL OFL 1.1 (The VT323 Project Authors) | https://github.com/phoikoi/VT323, files via `@fontsource/vt323` 5.3.0 |

notes

- the fontsource files are the latin subset, regular weight (400). Martian Mono and Azeret Mono are variable families upstream, here only the regular instance is used. characters outside latin fall back to the system monospace font.
- Departure Mono is the default font.
- the OFL allows bundling and redistribution with the page as long as the license text stays with the files. the fonts are not sold on their own.
- Space Mono, JetBrains Mono and IBM Plex Mono are not used.
- own fonts can be loaded from a file at runtime. they stay in the browser and are not uploaded.
