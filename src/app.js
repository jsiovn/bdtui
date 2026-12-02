import blessed from 'blessed';
import { execFile } from 'child_process';
import { state, loadList, loadDetail, applyMutation, applyFilters, isPaged, ensureSelectedVisible } from './state.js';
import { createList, renderList } from './views/list.js';
import { createDetail, renderDetail, depIdAt } from './views/detail.js';
import { statusPicker, priorityPicker, textPrompt, parentPicker, skillPicker, epicPicker } from './views/modals.js';
import { showHelp } from './keys.js';
import { bdUpdate, bdClose, bdClaim, bdReopen, bdDepAdd, bdDepRemove, bdDepListDown, bdEpics, bdEventsFollow, bdEnableEventsJournal } from './bd.js';

const FILTERS = ['deferred', 'blocked', 'ready', 'in_progress', 'closed', 'all'];
const TYPE_FILTERS = ['all', 'epic', 'task', 'chore', 'bug'];

// Neutralize blessed tag markup in free text before it lands in a tags:true
// box (mirrors esc() in views/detail.js). The title search is user-typed, so a
// query like "{bold}" would otherwise corrupt the status line.
// Single pass: a two-step .replace(/\{/).replace(/\}/) would re-process the "}"
// it just inserted into "{open}", corrupting any text that contains a literal
// "}" (e.g. a bd JSON error blob) into a stray "{open}" token.
const escTags = (s) => String(s ?? '').replace(/[{}]/g, (c) => (c === '{' ? '{open}' : '{close}'));

export async function run(cwd) {
  state.cwd = cwd;

  const screen = blessed.screen({ smartCSR: true, title: 'bdtui', fullUnicode: true });

  // Both bars are clickable. autoFocus:false keeps a click on them from taking
  // keyboard focus off the list / detail pane (blessed focuses any clicked
  // element otherwise), which the `screen.focused` guards below rely on.
  const tabBar = blessed.box({
    parent: screen,
    top: 0, left: 0,
    width: '100%', height: 1,
    content: '', tags: true,
    autoFocus: false,
    style: { bg: 'black', fg: 'white' },
  });

  const statusBar = blessed.box({
    parent: screen,
    bottom: 0, left: 0,
    width: '100%', height: 1,
    content: ' Loading… | {gray-fg}? help{/}',
    tags: true,
    autoFocus: false,
    style: { bg: 'black', fg: 'white' },
  });

  // Click targets of a bar: [fromCol, toCol, action] triples, rebuilt whenever
  // the bar is redrawn. Both bars start at column 0, so data.x is the column.
  const runHit = (hits, x) => hits.find(([from, to]) => x >= from && x < to)?.[2]();

  const list = createList(screen);
  const detail = createDetail(screen);

  // blessed's enableMouse() only asks xterm-like terminals for X10 + UTF-8
  // (?1005) mouse reports. X10 can't encode columns past 223 and xterm.js (the
  // VS Code terminal) ignores ?1005, so on a wide terminal every wheel/click on
  // the right part of the Detail pane is silently dropped. Also request SGR
  // (?1006): blessed parses it, and it has no coordinate limit.
  function enableMouse() {
    screen.program.enableMouse();
    screen.program.setMouse({ sgrMouse: true }, true);
  }
  enableMouse();

  let debounceTimer = null;

  let statusTimer = null;
  // True while the `bd events tail --follow` watcher is running (shown as
  // "⟳ live" in the status bar). Declared before the first setStatus() call.
  let live = false;
  // True once bd reported the journal disabled; Shift+l can then enable it.
  let journalOff = false;
  // True after the user turned live refresh off for this session (Shift+l or a
  // click on "⟳ live"); the same key / click turns it back on.
  let livePaused = false;
  let statusHits = [];
  statusBar.on('click', (data) => runHit(statusHits, data.x));
  // Describe every active narrowing filter (title search, epic scope, type) in
  // one line with the result count and reset hint. Returns null when none are
  // active so the caller can fall back to a plain "Ready".
  function filterSummary() {
    const parts = [];
    // Plain text only — setStatus() escapes the whole summary, so pre-escaping
    // textFilter here would double-escape any braces in the search query.
    if (state.textFilter) parts.push(`"${state.textFilter}"`);
    if (state.epicFilter) parts.push(`epic: ${state.epicFilter}`);
    if (state.typeFilter !== 'all') parts.push(`type: ${state.typeFilter}`);
    if (parts.length === 0) return null;
    return `${parts.join('  ·  ')} — ${state.listOrder.length} results | Shift+r to reset`;
  }
  function defaultStatus() {
    return filterSummary() || 'Ready';
  }
  function setStatus(msg, isError = false, transient = false) {
    if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
    // The status bar is a single tags:true row. Neutralize blessed tag markup
    // and collapse newlines so dynamic text — bd error messages especially,
    // which can be multi-line and contain "{" — renders as plain text instead
    // of corrupting the markup or overflowing the one-line height.
    const plain = String(msg ?? '').replace(/\s*\n\s*/g, ' ').trim();
    const safe = escTags(plain);
    const icon = isError ? '{red-fg}✗{/}' : '{green-fg}●{/}';
    const text = isError ? `{red-fg}${safe}{/}` : safe;
    // Empty when live refresh is unavailable (bd without the events journal).
    const liveLabel = live ? '⟳ live' : livePaused ? '⟳ live off' : journalOff ? 'L enable live' : '';
    const hint = `${liveLabel ? `${liveLabel} · ` : ''}? help · q quit`;
    statusBar.setContent(` ${icon} ${text}  {gray-fg}${hint}{/}`);
    // The hint starts after " ● <message>  " (5 columns plus the message).
    statusHits = [[liveLabel, toggleLive], ['? help', toggleHelp]]
      .filter(([label]) => label)
      .map(([label, action]) => {
        const from = 5 + plain.length + hint.indexOf(label);
        return [from, from + label.length, action];
      });
    screen.render();
    if (transient) {
      statusTimer = setTimeout(() => {
        statusTimer = null;
        setStatus(defaultStatus());
      }, 3000);
    }
  }

  let tabHits = [];
  function renderTabBar() {
    tabHits = [];
    let content = '';
    let col = 0;
    // Append markup that is `width` columns wide; with an action it is a
    // click target.
    const add = (markup, width, action) => {
      if (action) tabHits.push([col, col + width, action]);
      content += markup;
      col += width;
    };
    const sep = () => add('  {gray-fg}│{/}  ', 5);
    FILTERS.forEach((f, i) => {
      if (i > 0) add('{gray-fg}│{/}', 1);
      const markup = f === state.filter
        ? `{blue-bg}{white-fg}{bold} ${f} {/bold}{/}`
        : `{gray-fg} ${f} {/}`;
      add(markup, f.length + 2, () => setFilter(f));
    });
    const typeLabel = state.typeFilter === 'all' ? 'all' : `${state.typeFilter} only`;
    sep();
    // Not returned, so it is not awaited: repeated clicks cycle on, like `t`.
    add(`{yellow-fg}type:{/} ${typeLabel}`, 6 + typeLabel.length, () => { cycleTypeFilter(); });
    if (state.epicFilter) {
      sep();
      add(`{magenta-fg}epic:{/} ${state.epicFilter}`, 6 + state.epicFilter.length, pickEpic);
    }
    if (state.textFilter) {
      sep();
      add(`{green-fg}search:{/} "${escTags(state.textFilter)}"`, 10 + state.textFilter.length, promptSearch);
    }
    const count = state.listOrder.length;
    if (count > 0) add(`{gray-fg}  │  ${count} beads{/}`, 0);
    tabBar.setContent(content);
  }
  // One awaited action at a time: a double click would otherwise start two
  // tab loads, or stack two pickers.
  let tabBusy = false;
  tabBar.on('click', async (data) => {
    if (tabBusy) return;
    tabBusy = true;
    try { await runHit(tabHits, data.x); } finally { tabBusy = false; }
  });

  function setFocusBorder(focused) {
    if (focused === 'list') {
      list.style.border.fg   = 'cyan';
      detail.style.border.fg = 'gray';
    } else {
      list.style.border.fg   = 'gray';
      detail.style.border.fg = 'cyan';
    }
  }

  function render() {
    renderTabBar();
    renderList(list);
    renderDetail(detail);
    screen.render();
  }

  // Lazy "load more": the paged tabs (all / closed) load every bead but render
  // them pageSize at a time; reveal the next batch once selection reaches the
  // last visible row (infinite-scroll style).
  function maybeLoadMore() {
    if (!isPaged()) return;
    if (state.visibleCount >= state.listOrder.length) return;
    if (list.selected < state.visibleCount - 1) return;
    state.visibleCount = Math.min(state.visibleCount + state.pageSize, state.listOrder.length);
    renderList(list);
    setStatus(`Showing ${state.visibleCount} of ${state.listOrder.length}`, false, true);
    screen.render();
  }

  // When list selection changes, update selectedId and debounce detail fetch
  function onNav() {
    setImmediate(() => {
      maybeLoadMore();
      const idx = list.selected;
      const id = state.listOrder[idx];
      if (!id || id === state.selectedId) return;
      state.selectedId = id;
      renderDetail(detail);
      screen.render();

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        try {
          await loadDetail(id);
          renderDetail(detail);
          screen.render();
        } catch (err) {
          setStatus(err.message, true, true);
        }
      }, 80);
    });
  }

  // Follow every selection change on the list — keyboard nav, a mouse click on
  // a row, or a wheel scroll — not just keypresses, so clicks update Detail too.
  list.on('select item', onNav);

  // Focus border highlighting
  list.on('focus',   () => { setFocusBorder('list');   screen.render(); });
  detail.on('focus', () => { setFocusBorder('detail'); screen.render(); });

  async function refresh() {
    setStatus('Refreshing…');
    try {
      await loadList();
      if (state.selectedId && !state.listOrder.includes(state.selectedId)) {
        state.selectedId = state.listOrder[0] || null;
      }
      ensureSelectedVisible();
      render(); // list first, detail after (see setFilter)
      if (state.selectedId) await loadDetail(state.selectedId);
      render();
      setStatus(defaultStatus());
    } catch (err) {
      setStatus(err.message, true, true);
    }
  }

  function cycleFilter(dir = 1) {
    const idx = FILTERS.indexOf(state.filter);
    return setFilter(FILTERS[(idx + dir + FILTERS.length) % FILTERS.length]);
  }

  async function setFilter(name) {
    if (name === state.filter) return;
    state.filter = name;
    setStatus(`Filter: ${state.filter} — loading…`);
    try {
      await loadList();
      state.selectedId = state.listOrder[0] || null;
      // Draw the new list before the detail fetch. Until it is drawn the
      // screen still shows the old rows, and a click or j/k on one of them is
      // resolved against the new listOrder, i.e. lands on the wrong bead.
      render();
      if (state.selectedId) await loadDetail(state.selectedId);
      render();
      setStatus(defaultStatus());
    } catch (err) {
      setStatus(err.message, true, true);
    }
  }

  async function cycleTypeFilter() {
    const idx = TYPE_FILTERS.indexOf(state.typeFilter);
    state.typeFilter = TYPE_FILTERS[(idx + 1) % TYPE_FILTERS.length];
    applyFilters();
    if (state.selectedId && !state.listOrder.includes(state.selectedId)) {
      state.selectedId = state.listOrder[0] || null;
    } else if (!state.selectedId) {
      state.selectedId = state.listOrder[0] || null;
    }
    ensureSelectedVisible();
    render();
    if (state.selectedId) {
      try {
        await loadDetail(state.selectedId);
        renderDetail(detail);
        screen.render();
      } catch (err) {
        setStatus(err.message, true, true);
        return;
      }
    }
    setStatus(defaultStatus());
  }

  // ── Global keys ────────────────────────────────────────────────────────────
  // Modal open? swallow global keys so modals own their own keybindings
  // (e.g. Esc/q close the help dialog instead of quitting the app).
  let modalOpen = false;
  function key(keys, handler) {
    screen.key(keys, (...args) => {
      if (modalOpen) return;
      handler(...args);
    });
  }
  // Open a picker / prompt as a modal. blessed runs screen-level key handlers
  // before the focused widget's, so without this `q` inside a picker reaches
  // the quit binding above (and Tab / r / y / m act behind the picker) before
  // the picker sees the key.
  async function modal(open) {
    modalOpen = true;
    try { return await open(); } finally { modalOpen = false; }
  }

  key(['q', 'C-c'], () => { screen.destroy(); process.exit(0); });

  // r reloads data while preserving every active filter; Shift+r clears all
  // narrowing filters (title search, epic scope, type) and reloads fresh.
  // blessed reports a shifted letter as `S-<lower>` (never bare uppercase), so
  // the binding must be 'S-r' — 'R' would be dead. Same for S-c / S-g below.
  key(['r'], async () => {
    await refresh();
  });
  key(['S-r'], async () => {
    const had = !!(state.textFilter || state.epicFilter || state.typeFilter !== 'all');
    state.textFilter = null;
    state.epicFilter = null;
    state.typeFilter = 'all';
    await refresh();
    if (had) setStatus('Filters reset', false, true);
  });
  key(['tab'], () => cycleFilter(1));
  key(['S-tab'], () => cycleFilter(-1));
  key(['t'], cycleTypeFilter);

  key(['e'], () => { if (screen.focused === list) pickEpic(); });
  async function pickEpic() {
    setStatus('Loading epics…');
    let epics;
    try {
      epics = await bdEpics(state.cwd);
    } catch (err) {
      setStatus(err.message, true, true);
      return;
    }
    setStatus(defaultStatus());
    let picked;
    try {
      picked = await modal(() => epicPicker(screen, epics, state.epicFilter));
    } catch {
      list.focus();
      return;
    }
    list.focus();
    state.epicFilter = picked;
    if (picked) {
      state.filter = 'all';
      setStatus(`Epic: ${picked} — loading…`);
      try {
        await loadList();
      } catch (err) {
        setStatus(err.message, true, true);
        return;
      }
    } else {
      applyFilters();
    }
    state.selectedId = state.listOrder[0] || null;
    render(); // list first, detail after (see setFilter)
    if (state.selectedId) {
      try { await loadDetail(state.selectedId); } catch (err) {
        setStatus(err.message, true, true);
        return;
      }
    }
    render();
    setStatus(defaultStatus());
  }

  // '?' toggles the help modal. Registered directly (NOT through key(), which
  // swallows every global while a modal is open) so the same key that opens the
  // help can also close it. Driving open AND close from this one handler — kept
  // out of showHelp's own close keys — avoids re-entrancy: a separate '?' close
  // binding would fire on the very keypress that registered it and slam the
  // modal shut again. closeHelp is non-null exactly while the help is open.
  let closeHelp = null;
  function toggleHelp() {
    if (closeHelp) { closeHelp(); return; }
    if (modalOpen) return; // another modal (a picker) owns the screen
    modalOpen = true;
    closeHelp = showHelp(screen, () => {
      closeHelp = null;
      modalOpen = false;
      list.focus();
      screen.render();
    });
  }
  screen.key(['?'], toggleHelp);

  key(['enter', 'l'], () => {
    if (screen.focused === list) { setFocusBorder('detail'); detail.focus(); screen.render(); }
  });

  key(['escape'], () => {
    if (screen.focused !== list) { setFocusBorder('list'); list.focus(); screen.render(); }
  });

  key(['h'], async () => {
    if (screen.focused === detail) { setFocusBorder('list'); list.focus(); screen.render(); return; }
    if (screen.focused !== list) return;
    if (!state.selectedId) return;
    const id = state.selectedId;
    const bead = state.beadsById.get(id);
    if (bead?.issue_type === 'epic') {
      setStatus(`${id} is an epic — epics are top-level`, true, true);
      return;
    }
    setStatus('Loading parents…');
    let epics, downDeps;
    try {
      [epics, downDeps] = await Promise.all([bdEpics(state.cwd), bdDepListDown(id, state.cwd)]);
    } catch (err) {
      setStatus(err.message, true, true);
      return;
    }
    // A bead should have at most one parent, but a prior bug could leave it with
    // several parent-child deps — collect them all so we can clear every one.
    const currentParentIds = downDeps
      .filter((d) => d.dependency_type === 'parent-child')
      .map((d) => d.id)
      .filter(Boolean);
    let newParent;
    try {
      newParent = await modal(() => parentPicker(screen, epics, { selfId: id, currentParentIds }));
    } catch (err) {
      list.focus();
      if (err.message !== 'cancelled') setStatus(err.message, true, true);
      return;
    }
    list.focus();
    setStatus(`Reparenting ${id}…`);
    try {
      await applyMutation(id, async () => {
        // Detach every existing parent first so the bead is never left with two
        // parents, then attach the chosen one (skip if it's already a parent).
        for (const pid of currentParentIds) {
          if (pid !== newParent) await bdDepRemove(id, pid, state.cwd);
        }
        if (newParent && !currentParentIds.includes(newParent)) {
          await bdDepAdd(id, newParent, 'parent-child', state.cwd);
        }
      });
      await loadList();
      ensureSelectedVisible();
      render();
      setStatus(
        newParent ? `Reparented ${id} → ${newParent}` : `${id} is now standalone`,
        false,
        true,
      );
    } catch (err) {
      setStatus(err.message, true, true);
    }
  });

  key(['g'], () => {
    if (screen.focused !== list) return;
    list.select(0);
    onNav();
    screen.render();
  });

  key(['S-g'], () => {
    if (screen.focused !== list) return;
    // Jump to the true bottom — in paged mode reveal every remaining batch first.
    if (isPaged() && state.visibleCount < state.listOrder.length) {
      state.visibleCount = state.listOrder.length;
      renderList(list);
    }
    list.select(state.listOrder.length - 1);
    onNav();
    screen.render();
  });

  key(['/'], () => { if (screen.focused === list) promptSearch(); });
  async function promptSearch() {
    try {
      // Pre-fill with the active search so it can be edited; an empty submit
      // clears the title filter (other filters stay put).
      const query = await modal(() => textPrompt(screen, 'Filter by title', state.textFilter || ''));
      list.focus();
      state.textFilter = query || null;
      applyFilters();
      if (!state.selectedId || !state.listOrder.includes(state.selectedId)) {
        state.selectedId = state.listOrder[0] || null;
      }
      ensureSelectedVisible();
      // Full render: the tab bar's search indicator and bead count change too.
      render();
      setStatus(defaultStatus());
    } catch {
      list.focus();
    }
  }

  // Click a "Depends on" / "Needed by" row in Detail to jump to that bead.
  detail.on('click', async (data) => {
    const id = depIdAt(detail, data.y);
    if (!id) return;
    if (!state.listOrder.includes(id)) {
      setStatus(`${id} is not in this view — switch tab or reset filters`, false, true);
      return;
    }
    state.selectedId = id;
    ensureSelectedVisible();
    render();
    try {
      await loadDetail(id);
      renderDetail(detail);
      screen.render();
    } catch (err) {
      setStatus(err.message, true, true);
    }
  });

  // ── Mutation keys (list focus only) ────────────────────────────────────────

  key(['s'], async () => {
    if (screen.focused !== list || !state.selectedId) return;
    const id = state.selectedId;
    try {
      const newStatus = await modal(() => statusPicker(screen));
      list.focus();
      const oldStatus = state.beadsById.get(id)?.status;
      setStatus(`${id}: ${oldStatus} → ${newStatus}…`);
      await applyMutation(id, () => bdUpdate(id, { status: newStatus }, state.cwd));
      renderList(list);
      renderDetail(detail);
      screen.render();
      setStatus(`${id}: ${oldStatus} → ${newStatus}`, false, true);
    } catch (err) {
      list.focus();
      if (err.message !== 'cancelled') setStatus(err.message, true, true);
    }
  });

  key(['c'], async () => {
    if (screen.focused !== list || !state.selectedId) return;
    const id = state.selectedId;
    try {
      const reason = await modal(() => textPrompt(screen, 'Close reason'));
      list.focus();
      setStatus(`Closing ${id}…`);
      await applyMutation(id, () => bdClose(id, reason, state.cwd));
      await loadList();
      if (state.selectedId && !state.listOrder.includes(state.selectedId)) {
        state.selectedId = state.listOrder[0] || null;
      }
      ensureSelectedVisible();
      render();
      setStatus(`Closed ${id}`, false, true);
    } catch (err) {
      list.focus();
      if (err.message !== 'cancelled') setStatus(err.message, true, true);
    }
  });

  key(['S-c'], async () => {
    if (screen.focused !== list || !state.selectedId) return;
    const id = state.selectedId;
    setStatus(`Claiming ${id}…`);
    try {
      await applyMutation(id, () => bdClaim(id, state.cwd));
      renderList(list);
      renderDetail(detail);
      screen.render();
      setStatus(`Claimed ${id}`, false, true);
    } catch (err) {
      setStatus(err.message, true, true);
    }
  });

  key(['o'], async () => {
    if (screen.focused !== list || !state.selectedId) return;
    const id = state.selectedId;
    setStatus(`Reopening ${id}…`);
    try {
      await applyMutation(id, () => bdReopen(id, state.cwd));
      await loadList();
      if (state.selectedId && !state.listOrder.includes(state.selectedId)) {
        state.selectedId = state.listOrder[0] || null;
      }
      ensureSelectedVisible();
      render();
      setStatus(`Reopened ${id}`, false, true);
    } catch (err) {
      setStatus(err.message, true, true);
    }
  });

  key(['p'], async () => {
    if (screen.focused !== list || !state.selectedId) return;
    const id = state.selectedId;
    try {
      const priority = await modal(() => priorityPicker(screen));
      list.focus();
      setStatus(`Setting priority ${priority} on ${id}…`);
      await applyMutation(id, () => bdUpdate(id, { priority }, state.cwd));
      renderList(list);
      renderDetail(detail);
      screen.render();
      setStatus(`${id}: priority → ${priority}`, false, true);
    } catch (err) {
      list.focus();
      if (err.message !== 'cancelled') setStatus(err.message, true, true);
    }
  });

  async function copyToClipboard(text, { okMsg, busyMsg } = {}) {
    setStatus(busyMsg || `Copying…`);
    // OSC 52 asks the terminal itself to set the clipboard, so a copy made over
    // SSH (or through a multiplexer such as herdr/tmux) lands on the machine the
    // user sits at. clip/pbcopy/xclip would write the remote host's clipboard.
    screen.program._twrite(`\x1b]52;c;${Buffer.from(text, 'utf8').toString('base64')}\x07`);
    if (process.env.SSH_CONNECTION || process.env.SSH_TTY || process.env.SSH_CLIENT) {
      setStatus(`${okMsg || 'Copied'} (OSC 52)`, false, true);
      return;
    }
    const write = (cmd, args) => new Promise((resolve, reject) => {
      let settled = false;
      const finish = (err) => { if (!settled) { settled = true; err ? reject(err) : resolve(); } };
      const p = execFile(cmd, args, (err) => finish(err || null));
      p.on('error', finish);
      if (p.stdin) {
        p.stdin.once('finish', () => setTimeout(() => finish(null), 100));
        p.stdin.end(text);
      }
    });
    const candidates = process.platform === 'win32'
      ? [['clip', []]]
      : [
          ['wl-copy', []],
          ['xclip', ['-selection', 'clipboard']],
          ['xsel', ['--clipboard', '--input']],
          ['pbcopy', []],
        ];
    for (const [cmd, args] of candidates) {
      try {
        await write(cmd, args);
        setStatus(okMsg || `Copied`, false, true);
        return;
      } catch {}
    }
    const hint = process.platform === 'win32'
      ? 'clip.exe missing'
      : 'install wl-clipboard, xclip, or xsel';
    setStatus(`clipboard unavailable — ${hint}`, true, true);
  }

  key(['y'], () => {
    const id = state.selectedId;
    if (!id) return;
    copyToClipboard(id, { busyMsg: `Copying ${id}…`, okMsg: `Copied ${id}` });
  });

  key(['w'], async () => {
    if (screen.focused !== list || !state.selectedId) return;
    const id = state.selectedId;
    const bead = state.beadsById.get(id);
    try {
      const line = await modal(() => skillPicker(screen, id, bead?.issue_type));
      list.focus();
      await copyToClipboard(line, {
        busyMsg: `Copying ${line}…`,
        okMsg: `Copied: ${line}`,
      });
    } catch (err) {
      list.focus();
      if (err.message !== 'cancelled') setStatus(err.message, true, true);
    }
  });

  // Release blessed's mouse capture so the terminal can do native click-drag
  // text selection (then copy with the terminal's own copy). blessed grabs the
  // mouse process-wide the moment any element sets mouse:true, which blocks
  // native selection; toggling it off hands the mouse back to the terminal.
  // Re-enable via program.enableMouse() directly (inside enableMouse()) —
  // screen.enableMouse() is a no-op here because blessed's _listenedMouse latch
  // is already set.
  let mouseCaptured = true;
  key(['m'], () => {
    mouseCaptured = !mouseCaptured;
    if (mouseCaptured) {
      enableMouse();
      setStatus('Mouse restored — wheel scroll & click active', false, true);
    } else {
      screen.program.disableMouse();
      setStatus('Mouse released — drag to select text, copy with your terminal · press m to restore');
    }
  });

  // ── Boot ───────────────────────────────────────────────────────────────────

  setFocusBorder('list');
  list.focus();
  setStatus('Loading…');
  // Journal records are replayed from seq 0 (bd can't report the head seq), so
  // anything stamped before boot is old. `ts` has 1-second resolution: compare
  // against the start of the boot second, so a change landing in that same
  // second still triggers a refresh (at worst one redundant refresh).
  const sinceMs = Math.floor(Date.now() / 1000) * 1000;
  try {
    await loadList();
    state.selectedId = state.listOrder[0] || null;
    if (state.selectedId) await loadDetail(state.selectedId);
  } catch (err) {
    setStatus(err.message, true);
  }
  render();

  // ── Live refresh ───────────────────────────────────────────────────────────
  // Every committed bead change (any process: agents, other shells, bdtui
  // itself) schedules one debounced refresh(). Without Beads >= 1.3.0 the
  // watcher exits at once and bdtui stays on manual `r`; with the journal
  // disabled bd keeps polling forever, so stop it and show a hint.
  let liveTimer = null;
  let liveBusy = false;
  function scheduleLiveRefresh(delay = 300) {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(async () => {
      // Don't refresh under the help modal, over an in-flight refresh, or while
      // a transient status message (e.g. "Closed be-12") is still showing.
      if (modalOpen || liveBusy || statusTimer) { scheduleLiveRefresh(500); return; }
      liveBusy = true;
      try { await refresh(); } finally { liveBusy = false; }
    }, delay);
  }
  // Records stamped before `since` are the replay and are ignored. Callbacks
  // check `child === watcher` so a killed watcher's late exit can't clear the
  // state of the one Shift+l started after it.
  let watcher = null;
  function startLive(since) {
    live = true;
    const child = bdEventsFollow(state.cwd, {
      onRecord: (rec) => {
        // Truncation error lines have no issue_id; the exit handler covers them.
        if (child !== watcher || !rec?.issue_id || Date.parse(rec.ts) < since) return;
        scheduleLiveRefresh();
      },
      onNote: (text) => {
        if (child !== watcher || !live || !text.includes('events journal is disabled')) return;
        live = false;
        journalOff = true;
        child.kill();
        setStatus('Live refresh off — press Shift+l to enable the events journal (writes .beads/config.yaml)', false, true);
      },
      onExit: () => {
        if (child !== watcher || !live) return;
        live = false;
        setStatus(defaultStatus());
      },
    });
    watcher = child;
  }
  startLive(sinceMs);
  // Node doesn't kill piped children on exit; don't orphan a bd process
  // holding a Dolt connection. `q` exits via process.exit(), so this covers it.
  process.once('exit', () => watcher?.kill());

  // Shift+l, or a click on the live hint in the status bar:
  //   live          → turn it off for this session (stops the watcher only;
  //                   the workspace's journal setting is left alone)
  //   turned off    → turn it back on and reload, to catch up on what changed
  //   journal off   → opt in to the events journal for this workspace (writes
  //                   .beads/config.yaml), then start the watcher
  // Does nothing when bd has no events journal at all.
  async function toggleLive() {
    if (live) {
      live = false;
      livePaused = true;
      clearTimeout(liveTimer);
      watcher.kill();
      setStatus('Live refresh off — press Shift+l or click "live off" to turn it back on', false, true);
      return;
    }
    if (livePaused) {
      livePaused = false;
      startLive(Math.floor(Date.now() / 1000) * 1000);
      await refresh();
      return;
    }
    if (!journalOff) return;
    try {
      await bdEnableEventsJournal(state.cwd);
      journalOff = false;
      startLive(Math.floor(Date.now() / 1000) * 1000);
      setStatus('Events journal enabled — live refresh on', false, true);
    } catch (err) {
      setStatus(err.message, true, true);
    }
  }
  key(['S-l'], toggleLive);

  // After `live = true` so the indicator shows at once; the watcher callbacks
  // are async, so a disabled-journal hint still lands after this.
  // setStatus already appends "? help · q quit"; defaultStatus() yields "Ready"
  // (or the active-filter summary) without duplicating the help hint.
  setStatus(defaultStatus());
}
