# marksync-mcp

An [MCP](https://modelcontextprotocol.io) server for [Marksync](https://github.com/musayazlik/marksync):
let AI assistants (Claude Desktop, Claude Code, Cursor, ...) search the bookmarks Marksync syncs
between your browsers, and propose changes that you approve in the extension.

- **Reads** straight from the Marksync folder in your Google Drive (`sync-state.json`, `tags.json`),
  so it works without any browser open. End-to-end encrypted libraries are read with your passphrase.
- **Never edits your bookmarks.** `propose_changes` writes proposals to `Marksync/proposals.json`.
  The next time you open Marksync's Settings they appear in the *Tidy up the library* review,
  where you tick, apply and later undo them.
- Asks Google only for `drive.file`: access to the files Marksync created, nothing else in your Drive.

## Tools

| Tool | What it does |
|---|---|
| `search_bookmarks` | Words in title, address, folder or tags; `#tag` filters by tag |
| `list_folders` | Every folder with id, path and counts |
| `list_folder` | Subfolders and bookmarks of one folder (id, `toolbar`/`menu`/`other`/`mobile`, or path) |
| `get_bookmark` | One bookmark or folder by id |
| `propose_changes` | Move, retitle, rename a folder or merge folders; approved by you in Marksync |

## Setup

1. **Sign in once**, with the Google account your Marksync extension uses:

   ```sh
   npx marksync-mcp login
   ```

   A browser opens for Google's consent page. The refresh token is stored in
   `~/.config/marksync-mcp/credentials.json` (`%APPDATA%\marksync-mcp` on Windows), readable only by you.
   `npx marksync-mcp logout` removes it.
2. **Add it to your MCP client**, for example Claude Desktop's `claude_desktop_config.json`:

   ```json
   {
     "mcpServers": {
       "marksync": {
         "command": "npx",
         "args": ["-y", "marksync-mcp"]
       }
     }
   }
   ```

   With end-to-end encryption on, add `"env": { "MARKSYNC_PASSPHRASE": "…" }`.

   Claude Code: `claude mcp add marksync -- npx -y marksync-mcp`
   (with encryption: `claude mcp add marksync -e MARKSYNC_PASSPHRASE=… -- npx -y marksync-mcp`)

### With your own build of the extension

The published package signs in with the Google client of the official Marksync extension, so it
sees the Marksync folder that extension created. If you run your own build of the extension (a
fork, with your own Google Cloud project), create an OAuth client of type *Desktop app* in **that
same project** (`drive.file` lets a project's apps see only the files any of them created) and set
`MARKSYNC_GOOGLE_CLIENT_ID` and `MARKSYNC_GOOGLE_CLIENT_SECRET` for both `login` and your MCP client.

## Privacy

Your bookmarks go from Google Drive to this server on your computer, and from there to the AI
assistant you connect it to (that is the point of it). Nothing goes anywhere else. With encryption
on, the passphrase stays in your MCP client's configuration; proposals are written encrypted.

## Development

```sh
cd mcp
npm install
npm run typecheck
npm run build      # dist/index.js, one file with the parts of Marksync's core it uses
```

`npm run build` reads `MARKSYNC_DEFAULT_GOOGLE_CLIENT_ID` / `MARKSYNC_DEFAULT_GOOGLE_CLIENT_SECRET`
to build a client in; without them the build asks users for `MARKSYNC_GOOGLE_CLIENT_ID`.

Releases: bump `version` in `mcp/package.json`. On main, the *Publish MCP* workflow
(`.github/workflows/mcp-publish.yml`) publishes any version that is not on npm yet, with npm
trusted publishing and provenance.

The tests run with the extension's tests (`pnpm test` at the repository root, `tests/mcp.test.ts`).
