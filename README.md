# My Library

Static, offline-first e-reader and study library. No server, no build step.

## Deploy to GitHub Pages
1. Copy every file (including the hidden `.nojekyll`) to the root of your repository.
2. **Settings > Pages > Deploy from a branch > `main` / `(root)`**.
3. Open `https://USERNAME.github.io/REPOSITORY/`. Unlock once while online so everything is cached.

`data.js`, `key.js` and `pages/*.js` belong together. If your repository already has its own set, **keep yours** and copy only the other files, then run `node tools/make-sw.js`.

## Install
- **Android (Chrome):** menu ⋮ > *Install app* (or *Add to Home screen*).
- **iPhone / iPad (Safari):** Share > *Add to Home Screen*. The installed app has its own storage: import your books and backup inside it.
- **Laptop, Chrome or Edge:** install icon in the address bar, or *Settings > Install app*.
- **Laptop, Safari (macOS Sonoma or later):** File > *Add to Dock*.

Opening `index.html` directly from disk also works offline, but cannot be installed. To test the PWA locally: `python3 -m http.server`, then `http://localhost:8000`.

## Password
Change it in the app (**Settings**) or with Node 18+:

```bash
node tools/set-password.js
```

The plaintext password is never stored. It derives (PBKDF2-SHA-256, 600,000 rounds, random salt) a key that unlocks the AES-GCM content key. This is stronger than storing a SHA-256 hash: there is no hash to compare, and without the password the pages cannot be decrypted.

**Limits.** GitHub Pages is static. This gate prevents casual access, but anyone can download the encrypted files and try passwords offline, so use a long passphrase. Real privacy needs a private, access-controlled host or an authenticated backend. A private repository alone does not make a Pages site private. Old commits keep old `key.js` files. "Remember this device" keeps a non-extractable key in the browser; **Lock** removes it, but does not erase your locally stored notes and book files.

## Adding books and updating the cache
- **An EPUB/PDF for yourself:** *Library > Import*. It stays on the device; nothing to deploy. Do not commit ebook files.
- **A new study page in `pages/`:** `node tools/add-page.js page.html my-id "Title" "Author" "Theme/Subtheme"`. A hand-copied file in `pages/` is not enough: it must be encrypted and listed in `data.js`.
- **After any change to any file:** `node tools/make-sw.js`. It rebuilds the file list and sets a new cache version from the contents. Commit `sw.js` too. Installed apps then show *A new version is ready*.

## Notes, Obsidian and backups
- **Per book:** book page > *Export .md*. **Everything:** *Notes > Export all* (zip).
- Unzip into your Obsidian vault. Each file has `title`, `author`, `status`, `last_read` in its frontmatter. On phones, move the files with your file manager or the share sheet.
- On desktop Chrome/Edge, *Settings > Obsidian folder* writes into the vault directly.
- **JSON backup** (*Settings*): moves progress, notes, highlights and bookmarks between devices. Importing merges. Book files are not included.

## Sync between devices (private GitHub repository)
Create it once:
1. On GitHub, create a **new private** repository, for example `library-data`. Keep the app in its own repository.
2. **Settings (your profile) > Developer settings > Personal access tokens > Fine-grained tokens > Generate.** Repository access: *only* `library-data`. Permissions: *Contents: Read and write*. Choose an expiry date and copy the token.
3. On each device: app > **Settings > Sync between devices**. Enter `username/library-data`, the token and a device name, then *Save and update*.

When you open the app online and something differs, it asks **Update?** On *Yes* it works in the background and keeps sending later changes until you close it.

- Progress, position, notes, highlights, bookmarks, the catalog and book files are encrypted before upload. File names are internal ids.
- On a conflict, the position from the device that read last wins. Notes and highlights from both are kept.
- Files over 50 MB are not synced. The app refuses a public repository.
- Git keeps history: deleting a book does not erase it from old commits, and the repository grows with each file.
- **All devices must use the same `data.js`, `key.js` and `pages/`**, because they hold the encryption key.
- If a device is lost, delete the token on GitHub.

## Work (Markdown workspace)
- **First use:** on one device, *Work > Vault > Import .zip* (or *Import folder*). Then sync; the other devices receive it. **Never commit your vault to the app repository.**
- Live preview: Markdown symbols appear only on the line you are editing. `[[` suggests notes. Ctrl/Cmd-click follows a link on the current line.
- Tasks use the Obsidian Tasks syntax (`#project/X`, `⏫ 🔼 🔽`, `📅`, `⏳`, `✅`). `tasks` blocks and milestone `dataview` tables work; other Obsidian plugins and `dataviewjs` scripts do not run.
- *Vault > Export .zip* gets your files back for Obsidian.
- Notes sync as one encrypted file; attachments upload 60 per update (GitHub limits the write rate) and download when first opened. Two edits to the same note are both kept, one as a "(conflict)" copy.
- Data stored on a device is **not encrypted there**: Lock hides it but does not protect it from someone with access to the browser profile.
- **Before storing work data**, replace the key if a weak password was ever published: `node tools/rotate-key.js`.

## Sport
- **First use** (one device, then sync): *Sport > Settings > Import history*, then *Import program*. Keep these files out of the app repository.
- **Record a run:** *Sport > Start a run*: quick run (optional time, distance, pace), a program session, or one you build. Allow location access (needs https).
- **Keep the screen on.** Phone browsers generally stop GPS when the screen is off or another app is in front. Use *Lock screen* in the app (touches are blocked except *Hold to stop*) instead of the power button. The app asks the device to stay awake; exclude the browser from aggressive battery saving.
- Voice cues use the device's text-to-speech engine. Settings are in *Sport > Settings*.
- Old RunnerUp logs can still be imported as .tcx. Recorded tracks are kept as GPX.
- Values are stored in km, kg and m; units only change the display and inputs. D+ is smoothed from GPS altitude. Race estimates are rules of thumb.
- Imported and recorded tracks are kept (encrypted in sync) for later analysis.

### Program file format (ask Claude to edit the exported file)
```json
{"format":"sport-program","version":1,"name":"…","start":"2026-11-16","race":{"name":"…","date":"2027-01-31"},"notes":"…",
 "runSessions":{"int4x4":{"name":"…","type":"Intervals","note":"…","steps":[{"kind":"warmup","min":10},{"kind":"repeat","repeat":4,"steps":[{"kind":"run","min":4,"pace":"4:35-4:55"},{"kind":"recover","min":2}]},{"kind":"cooldown","min":8}]}},
 "strengthSessions":{"upper":{"name":"…","exercises":[{"name":"Bench press","sets":4,"reps":5,"load":72.5,"rpe":7,"note":"…"}]}},
 "weeks":[{"week":1,"focus":"…","days":[{"day":"Tue","session":"int4x4"}]}]}
```
`start` is the Monday of week 1. Step kinds: warmup, run, recover, rest, cooldown, repeat. A step ends after `min`, `sec`, `m` or `km` (none = lap button). `pace` is min:sec per km. Loads are kg; 0 = bodyweight. `day` is Mon to Sun.

## Offline limits
Portraits loaded from Wikipedia and web fonts on the study pages need a connection; everything else works without one. `vendor/epub.min.js` is kept from the earlier version but is no longer used (`reader.js` does the rendering).
