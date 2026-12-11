# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

## [1.0.0] - 2026-12-11

First stable release. The code is the same as 0.11.4; only the version number changes.

0.11.4 was unpublished from npm shortly after its release, so if you are upgrading from 0.11.3 this version also brings its fix: `y` and `w` now reach your local clipboard when bdtui runs over SSH (OSC 52).

## [0.11.4] - 2026-12-03

### Fixed

- `y` (yank bead ID) and `w` (copy workflow command) now reach your clipboard when bdtui runs over SSH. They piped the text to the remote host's `clip`/`pbcopy`/`xclip`, so it landed on the clipboard of the machine bdtui ran on (on Windows, one no desktop could even read) and nothing pasted locally. bdtui now always sends an OSC 52 escape, which asks the terminal itself to set the clipboard and passes through SSH, tmux and herdr; over SSH (`SSH_CONNECTION`, `SSH_TTY` or `SSH_CLIENT` set) it skips the local helpers and the status reads `… (OSC 52)`.

## [0.11.3] - 2026-11-23

### Fixed

- The Detail pane no longer crashes bdtui on a bead whose text has Windows line endings (CRLF). A numbered list line that ended in `\r` passed the list check but failed the parse after it, so bdtui exited with `TypeError: Cannot read properties of null (reading '1')`. Descriptions, acceptance criteria, notes and close reasons are now split on `\r\n`, `\r` and `\n`, and a line recognized as a numbered item always parses.
- The epic (`e`) and parent (`h`) pickers line up their columns. The id column was a fixed 12 characters wide, so an id such as `maxdrop-o53.3` pushed its title right, and titles were cut wherever the dialog wrapped them. The id column now fits the longest id, and a title too long for the dialog ends in `…`.

## [0.11.2] - 2026-11-22

### Fixed

- The Beads list columns line up again when ids have different lengths. The id column was a fixed 14 characters wide, so a longer id such as `maxdrop-em3.117` pushed the rest of its row one column to the right. It now fits the longest id in the list.
- Beads under a sub-epic now nest under it. The tree stopped at two levels, so the children of a nested epic (epic → sub-epic → task) were listed as top-level rows, mixed in with unrelated beads. The list now nests to any depth, with `│` lines for the levels above. Filtering by a sub-epic with `e` now shows its children too.

## [0.11.1] - 2026-11-20

### Removed

- The `w` workflow picker no longer lists `/executor-rework-in-place` for tasks. agent-workflow-beads 1.4.0 dropped that skill, so the copied command pointed at a skill that no longer exists.

## [0.11.0] - 2026-11-13

### Added

- Mouse support for the tab bar: click a status tab to switch to it, click `type:` to cycle the type filter, `epic:` to reopen the epic picker, and `search:` to edit the title filter.
- Mouse support for the dialogs. In the status, priority, parent, epic and workflow pickers, one click on a row picks it and the wheel moves the highlight. The help overlay scrolls with the wheel. A click outside any dialog cancels it, as `Esc` does.
- In the Detail pane, click a row under **Depends on** / **Needed by** to jump to that bead in the list. If the bead is not in the current tab or filters, the status bar says so.
- The status-bar hints `? help` and `L enable live` are clickable.
- Live refresh can be turned off and on for the current session: press `Shift+l` or click `⟳ live` in the status bar. It then shows `⟳ live off`; the same key or a click turns it back on and reloads the list. This only stops bdtui's watcher, the workspace's events-journal setting is not changed.
- README: a **Mouse** section, and a new screenshot.

### Fixed

- A click beside an open dialog no longer goes to the list or Detail pane behind it. Before, that click moved keyboard focus away from the dialog, which then stayed on screen and ignored its keys.
- The **Okay** button of the text prompt (title filter, close reason) now submits. Before, clicking it cancelled the prompt, because the button took focus away from the input.
- The tab bar now updates right after a `/` title filter: the `search:` indicator and the bead count used to appear only after the next reload.
- bdtui now starts on projects that use embedded Dolt, which is what `bd init` creates by default. Before, the launcher ran `bd dolt test` and `bd dolt start`, both of which fail in embedded mode (there is no server), and exited with "Failed to start Dolt server".
- `q` inside a picker now cancels the picker. Before, it quit bdtui, because the global quit key ran before the picker saw the key. `Tab`, `r`, `y`, `m` and `?` no longer act behind an open picker either.
- After switching tab, reloading, or picking / clearing an epic filter, the new list is drawn before the detail is fetched. Before, the old rows stayed on screen for a moment, and a click or `j` / `k` in that moment selected a different bead from the one shown.

## [0.10.0] - 2026-11-13

### Added

- Live refresh: bdtui follows the Beads events journal (`bd events tail --follow`, Beads ≥ 1.3.0) and reloads the list shortly after any process creates, updates, claims or closes a bead, so you no longer need `r` while agents work. Bursts of changes are coalesced into one reload, active filters and the selection are kept, and the status bar shows `⟳ live` while it is on.
- If the journal is disabled for the workspace, bdtui stays on manual `r` and the status bar offers `L enable live`. Pressing `Shift+l` runs `bd config set events-journal true` (this writes `.beads/config.yaml` and journals every `bd` command in the workspace from then on) and starts live refresh. bdtui never turns the journal on by itself. With an older bd it silently stays on manual `r`, as before.

## [0.9.0] - 2026-11-13

### Changed

- The `w` workflow-command picker is one list again: one row per skill (epics: `/executor-epic-sequential` and `/executor-epic-sequential-worktree`; other beads: the five per-bead executors), no section titles, 56 columns wide. Skill names stay green and bead ids gray; the copied command is plain text. With agent-workflow-beads ≥ 1.3.0 the epic commands pick their own worker (a Herdr tab, or a headless run of the CLI they are pasted into), so per-CLI rows are no longer needed.
- README: how to invoke the copied command in Claude Code, omp (`/skill:<name>`) and OpenCode.

### Removed

- The picker's **OpenCode skills** section (the commands with an `opencode` argument). agent-workflow-beads 1.3.0 removed the OpenCode implementor, and the argument is ignored there.

## [0.8.1] - 2026-10-29

### Added

- The `w` workflow-command picker is split into two sections: **Claude skills** (the existing executor commands) and **OpenCode skills** (the same commands with an `opencode` argument, e.g. `/executor-task be-12 opencode`), for agent-workflow-beads ≥ 1.2.0's OpenCode implementor: Claude delegates only the implementation step to a headless OpenCode session. Section titles cannot be selected, and the cursor starts on the first command. The picker is widened from 56 to 66 columns so the longer lines are not truncated.
- Clicking a bead in the list (or scrolling the list with the mouse wheel) now shows its details in the Detail pane. Before, only keyboard navigation updated it.
- vi-style scrolling in the focused Detail pane: `j` / `k` scroll one line, `g` / `Shift+g` jump to the top / bottom, and `Ctrl-d` / `Ctrl-u` scroll half a page. Before, only `↑` / `↓` worked.

### Changed

- The `w` workflow-command picker colors each command: the skill name is green, the bead id is gray, and the `opencode` argument is red. The copied command is still plain text.

### Fixed

- The mouse wheel no longer stops working on the right side of the Detail pane in wide terminals. blessed only asked for X10/UTF-8 (`?1005`) mouse reports. X10 can't encode columns past 223, and xterm.js (the VS Code terminal) ignores `?1005`, so the terminal dropped those events. bdtui now also asks for SGR (`?1006`) reports, which have no column limit.

## [0.8.0] - 2026-07-02

### Added

- The detail pane now shows a **Close Reason** section for closed beads. When a bead is closed with `c`, `bd` stores the text in its `close_reason` field; that resolution (with the close date) was already fetched but never displayed. It now renders above the dependencies, so you can see why/how a bead was closed without leaving the TUI.
- `m` toggles mouse capture so you can **select and copy detail-pane text**. blessed grabs the terminal mouse process-wide the moment any pane enables it, which blocks the terminal's own click-drag selection. Pressing `m` releases the mouse (drag to select, then copy with your terminal's copy); pressing it again restores wheel scrolling and click-to-select. The status bar shows the current mode.
- A **Deferred** status tab, added to the left of **Blocked** in the tab bar. It lists every bead whose stored status is `deferred` (`bd list --status deferred`) — beads you've explicitly parked — so they're reachable without scrolling the **All** tab. Like the other status tabs it builds the epic→child tree (a deferred bead nests under its parent epic) and cycles with `Tab` / `Shift+Tab`. The deferred status glyph/color and the `s` status picker already supported `deferred`; this surfaces it as a first-class view.

## [0.7.2] - 2026-06-29

### Added

- `w` now works on epics. Previously the workflow-command picker was disabled for epics ("workflow skills apply to tasks only"); pressing `w` on an epic now opens a picker offering `/executor-epic-sequential` and `/executor-epic-sequential-worktree` (which run every ready child of the epic on a single branch / isolated worktree). Tasks, chores, and bugs keep their existing per-bead executors.

### Fixed

- `bd` errors now render as readable text in the status bar. When a `bd` command failed, bdtui threw the entire structured JSON error body (`{"error": "…", "schema_version": 1}`) verbatim — a multi-line blob whose leading `{` corrupted the one-line status bar markup (the "error with `{`" seen when a tab failed to load). bdtui now parses that body and surfaces just the human-readable `error` field, collapsing newlines and escaping tag markup so the status bar stays a clean single line.
- Tag-escaping no longer mangles text containing a literal `}`. The two-step escape (`replace('{')` then `replace('}')`) re-processed the `}` it had just inserted into `{open}`, turning any `}` in a bead description (e.g. JSON/code snippets) or in a `/` search query into a stray `{open}` token. Escaping is now a single pass in both the detail pane and the status bar.

### Changed

- npm package metadata: expanded `description` and added `keywords` for discoverability; normalized the repository URL to the `git+https://` form.
- Removed internal agent-workflow tooling (`.beads/`, `.claude/` agents and skills, `CLAUDE.md`, `BEADS_WORKFLOW.md`, `docs/TROUBLESHOOTING.md`) from the repository.

## [0.7.1] - 2026-06-21

### Fixed

- The **Keybindings** (`?`) help can now be dismissed after a mouse click moves focus to the Beads list or Detail pane. Its close keys were bound to the help box itself, so once a click stole focus the modal became unclosable (every global key is suppressed while a modal is open). `q`/`Esc`/`h` are now bound at the screen level and dismiss it regardless of which pane holds focus.
- Reopening the Keybindings help with `?` works again. `?` is now a single open/close toggle, fixing a re-entrancy where the freshly-registered `?` close handler fired on the very keypress that opened the modal and slammed it shut.
- The boot status bar no longer shows the `? help` hint twice. `setStatus` already appends it, so the redundant hint baked into the "Ready" message was removed.

## [0.7.0] - 2026-06-21

### Added

- `Shift+r`: reset all narrowing filters (title search, epic scope, type) and reload fresh.
- The status bar now summarizes every active narrowing filter together — e.g. `"login"  ·  epic: bd-12  ·  type: task — 3 results | Shift+r to reset` — instead of only the most recent one. The epic filter now shows the same result-count/reset hint that title search did.
- The tab bar gains a persistent `search:` indicator for the active title filter, alongside the existing `type:` and `epic:` indicators.

### Changed

- `r` (reload) now **keeps** active filters instead of clearing the epic filter; use `Shift+r` to clear filters. This reverses the `0.5.0` behavior where `r` cleared the epic filter.
- The `/` title filter is now persistent state: it survives a reload (`r`) and composes with the epic and type filters. The prompt pre-fills with the current search, and submitting an empty value clears just the title filter.

### Fixed

- `Shift+c` (claim) and `Shift+g` (jump to bottom) now actually fire. They were registered as bare uppercase `C`/`G`, but blessed reports a shifted letter as `S-<lower>`, so the handlers were dead — claim did nothing and `Shift+g` only reached the last *loaded* page instead of revealing all rows and jumping to the true bottom.
- Reloading or filtering while scoped to an epic on the **All**/**Closed** tabs no longer caps the fetch at bd's default 50 rows, which could drop an epic's children from the scoped view.
- The title search is now tag-escaped before it reaches the status bar, so a query containing `{`/`}` no longer corrupts the status line.
- Reparenting with `h` no longer throws `Unexpected token '✓' … is not valid JSON`. `bd dep add`/`bd dep remove` print a human-readable line rather than JSON, so their output is no longer parsed as JSON.
- `h` (change parent) now **detaches every existing parent first, then attaches** the chosen one — previously it added the new parent before removing the old, so the JSON error above left the bead with two parents. It also clears *all* existing parent-child links (not just the first), repairing beads that already ended up with multiple parents.

## [0.6.0] - 2026-06-14

### Fixed

- The **Closed** and **All** tabs now render the epic→children tree like the other tabs; previously they showed a flat, ungrouped list with every bead at the top level. Closed children nest under their epic (parent epics that aren't themselves closed are pulled in as the grouping anchor).

### Changed

- Tree views now build from the `parent` field that `bd` embeds in each `bd list`/`bd ready` row instead of fetching one `bd dep list` per bead. The Closed/All tabs gain the tree at no extra per-bead subprocess cost (lazy "load more" pagination is unchanged), and the Ready/Blocked/In-progress tabs load with fewer `bd` calls. The Blocked tab keeps a per-row `bd dep list` fallback for the derived-blocked rows `bd blocked` returns without a `parent` field.

## [0.5.1] - 2026-06-14

### Fixed

- Blocked tab now also lists beads whose status was explicitly set to `blocked`. Previously it ran only `bd blocked` (which returns *derived*-blocked beads — open beads with unclosed blockers), so explicitly-blocked beads were missing from the tab; the filter now merges `bd blocked` with `bd list --status blocked`.
- List rows for open beads that are derived-blocked now show the `blocked` status label and color, matching the detail view's effective-status logic.

## [0.5.0] - 2026-06-13

### Added

- `h` key: dedicated parent-picker to reparent a bead under a different epic or detach it as standalone (epics listed newest-updated-first; current parent excluded).
- `chore` and `bug` added to the `t` type-filter cycle (`all → epic → task → chore → bug → all`).
- `x` key in the epic-filter picker clears the filter immediately (same as selecting ✗ Clear).

### Changed

- All tabs now sort beads by `updated_at` DESC (most-recently-touched first), preserving the epic→children tree grouping for tree tabs and ordering children within each epic the same way.
- `r` (reload) now also clears any active epic filter before reloading; status bar shows "Epic filter cleared" when it does.

### Removed

- `D` dependency menu — replaced by the focused `h` reparent picker.

## [0.4.0] - 2026-06-07

### Added

- Lazy pagination for the `all` and `closed` tabs: every bead loads in a single `bd` call (flat, no per-bead dependency fetch) and rows are revealed in batches as you scroll to the bottom, with a "showing X of Y" count. This lifts the previous silent 50-row cap so the full history is reachable. `G` jumps to the true bottom; `/` searches the whole list.

### Changed

- Epic filter picker now lists the most recently created epics first.

### Fixed

- `stdout maxBuffer length exceeded` error when a `bd list` payload exceeded 1 MB (e.g. the `all` tab on a large repo) — the output buffer is now 64 MB.
- Epic filter picker could miss epics beyond the first 50 results; it now enumerates all epics.

## [0.3.2] - 2026-05-24

### Changed

- Detail-pane dependency rows redesigned: status-colored icons (○ open, ◐ in_progress, ● blocked, ✓ closed, ❄ deferred) with the whole row tinted by effective status. Open beads whose blockers aren't all closed now render as blocked, mirroring how `bd blocked` derives the Blocked tab.

## [0.3.1] - 2026-05-16

### Added

- Auto-start Dolt on launch: `bdtui` runs `bd dolt test` and falls back to `bd dolt start` if the project's Dolt server is down, so the TUI no longer opens against a dead backend. Skipped for `-v`/`--version`.

## [0.3.0] - 2026-05-15

### Added

- `e` shortcut: filter the list by epic via a modal picker; selecting an epic scopes the view to that epic and its children, with an option to clear the filter

## [0.2.3] - 2026-05-13

### Added

- `bdtui -v` / `bdtui --version` prints the current version and exits

## [0.2.2] - 2026-05-11

### Added

- `repository`, `homepage`, and `bugs` fields in package.json — GitHub link now visible on npmjs.com

## [0.2.1] - 2026-05-11

### Fixed

- Screenshot not rendering on npmjs.com — switched to absolute GitHub raw URL

## [0.2.0] - 2026-05-11

### Fixed

- Clipboard action stuck at "Copying" after the first use — now resolves on stdin flush instead of waiting for daemon processes (`wl-copy`, `xclip`) to exit

### Changed

- `blocked` tab now uses `bd blocked` (dependency-blocked issues) instead of `bd list --status blocked`
- Workflow skill picker renamed to "Copy workflow command" and positioned on the left side of the screen
- Detail pane field rows use a `│` column separator with consistent alignment across all rows

### Added

- Screenshot in README

## [0.1.0] - 2026-04-28

### Added

- Initial MVP: blessed two-pane TUI (list + detail) for `bd`
- Tree view grouping tasks under their parent epic
- Status and type filter tabs with keyboard cycling
- Rich color scheme for status, priority, and dependency lines
- Inline markdown rendering in description, acceptance, and notes fields
- Mutation keys: change status, close, claim, reopen, change priority, manage deps
- `y` to yank bead ID to clipboard, `w` to copy a workflow skill command
- In-memory title filter (`/`)
- Help overlay (`?`)
