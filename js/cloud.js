/* ============================================================
   CLOUD — keeps the app's state and the Supabase tables in step.

   toRows()   state  -> table rows
   fromRows() table rows -> state
   Saving compares the current rows with the last ones the server
   confirmed and sends only the columns that changed.
   ============================================================ */
const TABLES = ['members','boards','board_columns','tasks','checklist_items','comments','attachments','activity'];   // parents first
const sb = window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY) : null;

const iso = ms => new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString();

function toRows(s){
  const rows = new Map();
  const put = (table, id, values) => rows.set(table + ':' + id, { table, id, values });
  const person = id => member(id) ? id : null;
  MEMBERS.forEach((m, position) => put('members', m.id, { name:m.name, color:m.color, position }));
  s.boards.forEach((b, position) => {
    put('boards', b.id, { name:b.name, position });
    b.columns.forEach((c, position) => put('board_columns', c.id, { board_id:b.id, title:c.title, position, collapsed:!!c.collapsed }));
    const next = {};
    b.tasks.forEach(t => {
      const position = next[t.colId] = (next[t.colId] ?? -1) + 1;
      put('tasks', t.id, {
        board_id:b.id, column_id:t.colId, title:t.title, description:t.desc || '', priority:t.priority,
        assignee_id:person(t.assignee), due_date:t.due || null, labels:t.labels, archived:!!t.archived,
        position, created_at:iso(t.createdAt), updated_at:iso(t.updatedAt)
      });
      t.checklist.forEach((k, position) => put('checklist_items', k.id, { task_id:t.id, text:k.text, done:!!k.done, position }));
      t.comments.forEach(c => put('comments', c.id, { task_id:t.id, author_id:person(c.author), body:c.text, created_at:iso(c.at) }));
      t.attachments.forEach((a, position) => put('attachments', a.id, { task_id:t.id, name:a.name, size_bytes:a.size || 0, position }));
    });
    b.activity.forEach(a => put('activity', a.id, { board_id:b.id, member_id:person(a.who), message:a.text, created_at:iso(a.at) }));
  });
  return rows;
}

/** Returns the boards. Team members go into MEMBERS, which the whole app reads. */
function fromRows(d){
  if (d.members.length) MEMBERS = d.members.map(m => ({ id:m.id, name:m.name, color:m.color }));
  const group = (list, key) => list.reduce((g, r) => { (g[r[key]] ||= []).push(r); return g; }, {});
  const cols = group(d.board_columns, 'board_id'), tasks = group(d.tasks, 'board_id'), acts = group(d.activity, 'board_id');
  const checks = group(d.checklist_items, 'task_id'), notes = group(d.comments, 'task_id'), files = group(d.attachments, 'task_id');
  const ms = v => Date.parse(v);
  return d.boards.map(b => ({
    id:b.id, name:b.name,
    columns: (cols[b.id] || []).map(c => ({ id:c.id, title:c.title, collapsed:c.collapsed })),
    tasks: (tasks[b.id] || []).map(t => ({
      id:t.id, colId:t.column_id, title:t.title, desc:t.description, priority:t.priority,
      assignee:t.assignee_id, due:t.due_date || '', labels:t.labels, archived:t.archived,
      createdAt:ms(t.created_at), updatedAt:ms(t.updated_at),
      checklist: (checks[t.id] || []).map(k => ({ id:k.id, text:k.text, done:k.done })),
      comments: (notes[t.id] || []).map(c => ({ id:c.id, author:c.author_id, text:c.body, at:ms(c.created_at) })),
      attachments: (files[t.id] || []).map(a => ({ id:a.id, name:a.name, size:a.size_bytes }))
    })),
    activity: (acts[b.id] || []).map(a => ({ id:a.id, who:a.member_id, text:a.message, at:ms(a.created_at) }))
  }));
}

/** The changes that turn the rows in `from` into the rows in `to`. */
function diffRows(from, to){
  const changes = [];
  const rank = r => TABLES.indexOf(r.table);
  [...to.entries()].sort((a, b) => rank(a[1]) - rank(b[1])).forEach(([key, r]) => {
    const old = from.get(key);
    if (!old){ changes.push({ op:'insert', table:r.table, id:r.id, values:r.values }); return; }
    const values = {};
    Object.keys(r.values).forEach(k => {
      if (JSON.stringify(r.values[k]) !== JSON.stringify(old.values[k])) values[k] = r.values[k];
    });
    if (Object.keys(values).length) changes.push({ op:'update', table:r.table, id:r.id, values });
  });
  [...from.entries()].filter(([key]) => !to.has(key)).sort((a, b) => rank(b[1]) - rank(a[1]))
    .forEach(([, r]) => changes.push({ op:'delete', table:r.table, id:r.id }));
  return changes;
}

const Cloud = {
  uid: null, lastUid: null, email: '',
  synced: new Map(),        // rows as last confirmed by the server
  settings: '',
  seq: 0, savedSeq: 0,      // edits made / edits stored
  running: null, retryTimer: null, retryMs: 2000,
  channel: null, refreshTimer: null, stale: false, ownChange: 0,
  get dirty(){ return this.seq !== this.savedSeq; },

  async fetch(){
    const { data, error } = await sb.rpc('load_workspace');
    if (error) throw error;
    return data;
  },
  /** The stored workspace, or null for a brand-new account. */
  async load(){
    const d = await this.fetch();
    this.synced = new Map(); this.settings = '';
    if (!d.settings && !d.boards.length) return null;
    const boards = fromRows(d), s = d.settings || {};
    // MEMBERS falls back to the defaults if the table is empty, so note only what is really stored
    this.synced = toRows({ boards });
    if (!d.members.length) MEMBERS.forEach(m => this.synced.delete('members:' + m.id));
    if (d.settings) this.settings = JSON.stringify([s.active_board_id, s.theme, s.me]);
    return { boards, activeBoardId:s.active_board_id, theme:s.theme, me:s.me };
  },

  /** Stores pending edits. Resolves true once nothing is left to save. */
  flush(){
    if (!this.uid || !state) return Promise.resolve(!this.dirty);
    if (!this.running) this.running = this.run().finally(() => {
      this.running = null;
      if (this.stale) this.refreshSoon();
    });
    return this.running;
  },
  async run(){
    clearTimeout(this.retryTimer);
    try {
      while (this.dirty){
        setSync('Saving…');
        const seq = this.seq;
        await this.push();
        this.savedSeq = seq;
      }
      this.retryMs = 2000;
      setSync('Saved online');
      return true;
    } catch(e){
      console.error('Flowlane could not save:', e.message || e);
      setSync('Not saved — retrying', true);
      this.retryTimer = setTimeout(() => this.flush(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, 60000);
      return false;
    }
  },
  async push(){
    const target = toRows(state);
    const s = JSON.stringify([state.activeBoardId, state.theme, state.me]);
    const row = { user_id:this.uid, active_board_id:state.activeBoardId, theme:state.theme, me:state.me, updated_at:iso() };
    const changes = diffRows(this.synced, target);
    if (changes.length){
      const { data, error } = await sb.rpc('save_changes', { changes });
      if (error && error.code === '23503') return this.restoreDeleted();
      if (error) throw error;
      this.synced = target;
      this.ownChange = Date.parse(data.at);
      if (data.missing.length){                 // edited here, deleted elsewhere: store them again
        data.missing.forEach(key => this.synced.delete(key));
        this.seq++;
      }
    }
    if (s !== this.settings){
      const { error } = await sb.from('user_settings').upsert(row, { onConflict:'user_id' });
      if (error) throw error;
      this.settings = s;
    }
  },
  /** An edit belongs to something deleted elsewhere. Forget what is gone, so it is stored again in full. */
  async restoreDeleted(){
    const d = await this.fetch();
    const stored = new Set(TABLES.flatMap(t => d[t].map(r => t + ':' + r.id)));
    let gone = 0;
    [...this.synced.keys()].forEach(key => { if (!stored.has(key)){ this.synced.delete(key); gone++; } });
    if (!gone) throw new Error('The database rejected a change that refers to a missing row');
    this.seq++;
  },

  /** Listens for changes made on other devices or directly in the Supabase tables. */
  listen(){
    this.unlisten();
    this.channel = sb.channel('flowlane-' + this.uid)
      .on('postgres_changes', { event:'*', schema:'public', table:'sync_state', filter:'user_id=eq.' + this.uid },
          p => { if (Date.parse(p.new?.changed_at) !== this.ownChange) this.refreshSoon(); })
      .subscribe();
  },
  unlisten(){
    if (this.channel) sb.removeChannel(this.channel);
    this.channel = null;
  },
  refreshSoon(){
    clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => this.refresh(), 300);
  },
  get busy(){
    return !this.uid || !state || this.dirty || !!this.running || !!dragTaskId || !!dragColId
      || !!$('.overlay.open') || !!document.activeElement?.matches('[contenteditable="true"]');
  },
  /** Brings in the stored data, but never while something is being edited here. */
  async refresh(){
    if (!this.uid || !state) return;
    this.stale = true;
    if (this.busy) return;
    const seq = this.seq, who = this.uid;
    let d;
    try { d = await this.fetch(); } catch(e){ return; }
    if (who !== this.uid || this.busy || seq !== this.seq) return;
    this.stale = false;
    if (!d.boards.length){                      // every board was deleted elsewhere
      this.synced = new Map(); this.settings = '';
      d.members.length && fromRows(d);
      state.boards = [blankBoard()];
      state.activeBoardId = state.boards[0].id;
      undoStack = []; renderAll(); save();
      return;
    }
    const boards = fromRows(d), rows = toRows({ boards });
    if (!d.members.length) MEMBERS.forEach(m => rows.delete('members:' + m.id));
    if (!diffRows(this.synced, rows).length) return;
    this.synced = rows;
    state.boards = boards;
    if (!member(state.me)) state.me = MEMBERS[0].id;
    if (!boards.some(b => b.id === state.activeBoardId)) state.activeBoardId = boards[0].id;
    undoStack = [];
    renderAll();
  }
};

function setSync(text, bad){
  const el = $('#syncStatus');
  el.textContent = text;
  el.classList.toggle('bad', !!bad);
}
