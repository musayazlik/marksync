# marksync-mcp

An [MCP](https://modelcontextprotocol.io) server for [Marksync](https://github.com/musayazlik/marksync):
let AI assistants (Claude Desktop, Claude Code, Codex, Cursor, ...) search the bookmarks Marksync
syncs between your browsers, sort and name them, and propose changes that you approve in the extension.

**Use your Claude or ChatGPT plan.** The extension's own AI sorting and naming need an OpenRouter key
(or a model you run). With this server, the assistant app you already pay for does that work instead:
Claude Desktop or Claude Code with a Claude plan, Codex with a ChatGPT plan. See
[Sort and name with your assistant](#sort-and-name-with-your-assistant).

- **Reads** straight from the Marksync folder in your Google Drive (`sync-state.json`, `tags.json`),
  so it works without any browser open. End-to-end encrypted libraries are read with your passphrase.
- **Never edits your bookmarks.** `propose_changes` writes proposals to `Marksync/proposals.json`.
  Besides that it only notes in `Marksync/assistant.json` which app used it and when, so Marksync's
  Settings can show that your assistant is connected.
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
| `sorting_context` | What sorting one folder (your "Inbox") needs: its bookmarks, the folders they can go to, the tags in use |
| `naming_context` | The bookmarks of some folders (optionally with their subfolders) to give clear titles |
| `read_page` | A bookmark's page, read from your computer: title, description, headings, a text excerpt |
| `propose_changes` | Move (sort), retitle (name), rename a folder or merge folders, moves and retitles with 1-3 tags; approved by you in Marksync |

Prompts: `sort_bookmarks` (arguments `folder`, `language`) and `name_bookmarks` (`folders`, `language`)
walk the assistant through the same steps and rules as the extension's AI sorting and naming.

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

## Sort and name with your assistant

Start the job in your assistant app:

- **Claude Desktop:** open the **+** menu → **marksync** → **Sort bookmarks into folders** or
  **Give bookmarks clear titles**, fill in the folder, and send.
- **Claude Code:** type `/mcp__marksync__sort_bookmarks Inbox` or `/mcp__marksync__name_bookmarks "Bookmarks bar / Dev"`.
- **Codex, Cursor or any other client:** just ask, e.g. *"Sort my Inbox folder with Marksync"* or
  *"Give the bookmarks in my Recipes folder clear titles with Marksync"*. The server tells the assistant
  how.

The assistant reads the folder with `sorting_context` or `naming_context`, opens pages it is unsure about
with `read_page`, and sends its moves (with tags) or new titles with `propose_changes`. Then open
Marksync's **Settings**: the proposals are in the *Tidy up the library* review. Tick the ones you want and
apply them; you can edit any title first, and undo any change later from the AI log. Tags are added
only to bookmarks that have none, as AI sorting does.

Which folder is your inbox is a setting of each browser, so name the folder when you ask. Large
folders are done in batches of up to 200 bookmarks; bookmarks with a proposal already waiting are skipped.

`read_page` runs on your computer, sends no cookies, never opens addresses on your computer or local
network (it checks every address a name resolves to, and every redirect), and reads at most 2 MB.

## Privacy

Your bookmarks go from Google Drive to this server on your computer, and from there to the AI
assistant you connect it to (that is the point of it). Nothing goes anywhere else, except that
`read_page` opens the web pages the assistant asks for. For sorting and naming, the assistant sees
addresses without their query string, as the extension's own AI sorting sends them. With encryption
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
