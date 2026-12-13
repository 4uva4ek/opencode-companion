# OpenCode Companion

A native desktop companion for OpenCode 2.x, built with Rust, Tauri, React and TypeScript. The interface follows the system light or dark theme and supports English and Russian.

[Русская версия](README.ru.md)

## Run

Install Node.js 22.12 or later, Rust stable and the [Tauri desktop prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS.

```sh
npm ci
npm run desktop
```

## Use

- **Providers** manages provider connections and models. Discover queries Ollama, LM Studio and OpenAI-compatible servers. Sync imports their metadata into the draft. Model controls set visibility, tool calling, image input and generation templates. The optional image test sends two synthetic images and can incur generation costs.
- **Workspaces** lists projects and worktrees through OpenCode CLI, with a SQLite fallback. Exclude only affects Companion. Archive and restore update the project record. Worktree removal goes through OpenCode.
- **Agents and teams** edits models, instructions and permissions. Build team creates a planner with a named set of workers. Model suggestions come from the CLI and local config.
- **MCP** edits local commands and remote servers. The catalog offers offline recipes, the Official MCP Registry and Glama. Review commands and credentials before saving an enabled server.
- **Settings** opens with six frequently used fields. Search covers the entire schema, including MCP timeouts, or select a category or **All settings**. Saving preserves JSONC comments, checks edited sections, merges independent external changes and writes a backup before replacing the config. **Backups and reset** can restore a previous configuration (including 0.8.1 backups), discarding drafts and backing up the current file.

Press **Save** for changes to the OpenCode configuration. Workspace and personal-template actions apply immediately. Companion uses the existing OpenCode config directory, with `opencode.jsonc` taking precedence over `opencode.json`. Set `OPENCODE_CONFIG_DIR` to try it against a different directory. Set `OPENCODE_CLI` to override the CLI path.

Closing the window keeps the application in the tray. Launch it again to bring it forward. Select the version number to check GitHub for a compatible update.

## Test and package

```sh
npm test
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run package
```

Native bundles are written to `src-tauri/target/release/bundle/`. The GitHub Actions matrix builds a macOS disk image, Windows installer and Linux AppImage. Run `sh scripts/install-linux.sh /path/to/file.AppImage` to install a Linux desktop entry. The Qt implementation is archived in Git history (`cc041be`). Run `npm run test:ui` with Chrome installed for browser tests using a mock Tauri bridge.
