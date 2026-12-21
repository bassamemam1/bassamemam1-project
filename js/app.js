/* ============================================================
   1. CONSTANTS
   ============================================================ */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const PRIORITIES = { urgent:'Urgent', high:'High', medium:'Medium', low:'Low' };
const PRIORITY_RANK = { urgent:0, high:1, medium:2, low:3 };

const LABELS = [
  { name:'Design',   color:'#6C5CE7', bg:'#EFECFF' },
  { name:'Frontend', color:'#3C8DF0', bg:'#E7F1FE' },
  { name:'Backend',  color:'#00B894', bg:'#E1F7F1' },
  { name:'Bug',      color:'#FF5C68', bg:'#FFE8EA' },
  { name:'Research', color:'#F0A93B', bg:'#FDF1DF' },
  { name:'Content',  color:'#E84393', bg:'#FDE9F3' },
  { name:'QA',       color:'#00A8B5', bg:'#E0F5F7' }
];
const labelStyle = n => LABELS.find(l => l.name === n) || { color:'#5A5F73', bg:'#F5F6FA' };

let MEMBERS = [   // starting team; replaced by the members table once signed in
  { id:'u1', name:'Ahmed Zaki',   color:'#6C5CE7' },
  { id:'u2', name:'Sara Nabil',   color:'#00B894' },
  { id:'u3', name:'Omar Hassan',  color:'#3C8DF0' },
  { id:'u4', name:'Lina Farouk',  color:'#E84393' },
  { id:'u5', name:'Yusuf Adel',   color:'#F0A93B' }
];
const member = id => MEMBERS.find(m => m.id === id) || null;
const initials = n => n.split(' ').map(w => w[0]).join('').slice(0,2).toUpperCase();
const COL_DOTS = ['#9096AB','#3C8DF0','#00B894','#6C5CE7','#F0A93B','#E84393'];

/* ============================================================
   3. STATE
   ============================================================ */
let state = null;
let ui = { page:'home', search:'', priority:'', assignee:'', label:'', due:'', status:'', sort:'manual' };
let undoStack = [];
let saveTimer = null;

const board  = () => state.boards.find(b => b.id === state.activeBoardId) || state.boards[0];
const uid    = p => (p||'id') + '_' + Math.random().toString(36).slice(2,9) + Date.now().toString(36).slice(-3);
const task   = id => board().tasks.find(t => t.id === id);
const column = id => board().columns.find(c => c.id === id);

function seed(){
  const bId = uid('b');
  const c1 = uid('c'), c2 = uid('c'), c3 = uid('c');
  const now = Date.now(), day = 864e5;
  const d = off => new Date(now + off*day).toISOString().slice(0,10);
  const mk = (o) => Object.assign({
    id: uid('t'), colId:c1, title:'', desc:'', priority:'medium', assignee:null, due:'',
    labels:[], checklist:[], comments:[], attachments:[], archived:false,
    createdAt: now, updatedAt: now
  }, o);
  return {
    activeBoardId: bId,
    theme: 'light',
    me: 'u1',
    boards: [{
      id: bId, name: 'Product Launch',
      columns: [ {id:c1,title:'To Do',collapsed:false}, {id:c2,title:'In Progress',collapsed:false}, {id:c3,title:'Done',collapsed:false} ],
      tasks: [
        mk({ colId:c1, title:'Design the empty states', desc:'Cover boards with no tasks and search with no results.', priority:'high', assignee:'u2', due:d(3), labels:['Design'],
             checklist:[{id:uid('k'),text:'Sketch three variants',done:true},{id:uid('k'),text:'Pick copy for each',done:false}] }),
        mk({ colId:c1, title:'Write the launch announcement', desc:'Short post for the changelog plus an email version.', priority:'medium', assignee:'u4', due:d(9), labels:['Content'] }),
        mk({ colId:c1, title:'Fix overflow on long task titles', priority:'urgent', assignee:'u3', due:d(-2), labels:['Bug','Frontend'],
             comments:[{id:uid('m'),author:'u1',text:'Reproduced on Safari 17 as well.',at:now-36e5}] }),
        mk({ colId:c2, title:'Build the drag-and-drop engine', desc:'Reorder inside a column and move across columns with a live drop indicator.', priority:'high', assignee:'u1', due:d(1), labels:['Frontend'],
             checklist:[{id:uid('k'),text:'Card reorder',done:true},{id:uid('k'),text:'Cross-column move',done:true},{id:uid('k'),text:'Column reorder',done:false}],
             attachments:[{id:uid('a'),name:'dnd-spec.pdf',size:184320}] }),
        mk({ colId:c2, title:'Interview five beta customers', priority:'medium', assignee:'u5', due:d(5), labels:['Research'] }),
        mk({ colId:c3, title:'Set up the design tokens', desc:'Colour, spacing and radius scale shared across the app.', priority:'low', assignee:'u2', due:d(-6), labels:['Design','Frontend'], updatedAt: now - 2*day }),
        mk({ colId:c3, title:'Ship the dashboard statistics', priority:'medium', assignee:'u1', due:d(-1), labels:['Backend'], updatedAt: now - day })
      ],
      activity: [
        { id:uid('a'), who:'u1', text:'moved <b>Ship the dashboard statistics</b> to <b>Done</b>', at: now - 36e5 },
        { id:uid('a'), who:'u2', text:'created <b>Design the empty states</b>', at: now - 7*36e5 },
        { id:uid('a'), who:'u3', text:'edited <b>Fix overflow on long task titles</b>', at: now - 26*36e5 }
      ]
    }]
  };
}

/* ============================================================
   4. UTILITIES
   ============================================================ */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const todayStr = () => new Date().toISOString().slice(0,10);

function fmtDate(d){
  if (!d) return '';
  const dt = new Date(d + 'T00:00:00');
  const opts = { month:'short', day:'numeric' };
  if (dt.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return dt.toLocaleDateString(undefined, opts);
}
function dueState(t){
  if (!t.due || isDone(t)) return '';
  const diff = (new Date(t.due+'T00:00:00') - new Date(todayStr()+'T00:00:00')) / 864e5;
  if (diff < 0) return 'due-over';
  if (diff <= 2) return 'due-soon';
  return '';
}
function relTime(ts){
  const s = (Date.now() - ts)/1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s/60) + 'm ago';
  if (s < 86400) return Math.floor(s/3600) + 'h ago';
  if (s < 604800) return Math.floor(s/86400) + 'd ago';
  return new Date(ts).toLocaleDateString(undefined,{month:'short',day:'numeric'});
}
/** Buckets a column into todo / progress / done for the dashboard. */
function kindOf(col){
  const cols = board().columns, i = cols.indexOf(col), t = (col.title||'').toLowerCase();
  if (/done|complete|shipped|finish/.test(t)) return 'done';
  if (/progress|doing|review|active/.test(t)) return 'progress';
  if (/to.?do|backlog|todo|inbox|new/.test(t)) return 'todo';
  return i === 0 ? 'todo' : (i === cols.length-1 ? 'done' : 'progress');
}
const isDone = t => { const c = column(t.colId); return c ? kindOf(c) === 'done' : false; };
const progressOf = t => t.checklist.length ? Math.round(t.checklist.filter(k=>k.done).length / t.checklist.length * 100) : 0;

/* ============================================================
   5. PERSISTENCE + UNDO
   ============================================================ */
function save(){
  clearTimeout(saveTimer);
  Cloud.seq++;
  saveTimer = setTimeout(() => Cloud.flush(), 400);
}
function pushUndo(){
  undoStack.push(JSON.stringify(state));
  if (undoStack.length > 30) undoStack.shift();
}
function undo(){
  if (!undoStack.length) return toast('Nothing left to undo');
  state = JSON.parse(undoStack.pop());
  applyTheme(); renderAll(); save();
  toast('Change undone');
}
function log(text){
  const b = board();
  b.activity.unshift({ id:uid('a'), who:state.me, text, at:Date.now() });
  b.activity = b.activity.slice(0, 40);
}
/** commit(description) — snapshot, log, persist and repaint in one step. */
function commit(activityText){
  if (activityText) log(activityText);
  save(); renderAll();
}

/* ============================================================
   6. TOASTS
   ============================================================ */
function toast(msg, actionLabel, onAction, ms = 5000){
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = '<span class="msg">' + msg + '</span>';
  if (actionLabel){
    const b = document.createElement('button');
    b.textContent = actionLabel;
    b.onclick = () => { onAction(); close(); };
    el.appendChild(b);
  }
  const x = document.createElement('button');
  x.innerHTML = '<svg class="icon icon-sm" style="color:#fff;opacity:.6"><use href="#i-x"/></svg>';
  x.onclick = close;
  el.appendChild(x);
  $('#toasts').appendChild(el);
  const timer = setTimeout(close, ms);
  function close(){ clearTimeout(timer); el.classList.add('out'); setTimeout(()=>el.remove(), 240); }
  return close;
}

/* ============================================================
   7. FILTERING / SORTING
   ============================================================ */
function matchesFilters(t){
  const q = ui.search.trim().toLowerCase();
  if (q){
    const who = member(t.assignee)?.name.toLowerCase() || '';
    const hay = [t.title, t.desc, who, t.labels.join(' ')].join(' ').toLowerCase();
    if (!hay.includes(q)) return false;
  }
  if (ui.priority && t.priority !== ui.priority) return false;
  if (ui.assignee && (t.assignee || 'none') !== ui.assignee) return false;
  if (ui.label && !t.labels.includes(ui.label)) return false;
  if (ui.status && t.colId !== ui.status) return false;
  if (ui.due){
    const today = todayStr();
    if (ui.due === 'none' && t.due) return false;
    if (ui.due !== 'none'){
      if (!t.due) return false;
      const diff = (new Date(t.due+'T00:00:00') - new Date(today+'T00:00:00')) / 864e5;
      if (ui.due === 'overdue' && !(diff < 0)) return false;
      if (ui.due === 'today'   && diff !== 0)  return false;
      if (ui.due === 'week'    && !(diff >= 0 && diff <= 7)) return false;
    }
  }
  return true;
}
function tasksIn(colId){
  let list = board().tasks.filter(t => t.colId === colId && !t.archived && matchesFilters(t));
  const s = ui.sort;
  if (s === 'due')      list = [...list].sort((a,b) => (a.due||'9999').localeCompare(b.due||'9999'));
  if (s === 'priority') list = [...list].sort((a,b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  if (s === 'created')  list = [...list].sort((a,b) => b.createdAt - a.createdAt);
  if (s === 'alpha')    list = [...list].sort((a,b) => a.title.localeCompare(b.title));
  return list;
}
const filtersActive = () => !!(ui.search || ui.priority || ui.assignee || ui.label || ui.due || ui.status);

/* ============================================================
   8. RENDERING
   ============================================================ */
function renderAll(){
  renderChrome();
  renderDashboard();
  renderBoard();
}

/** Narrow screens have no room in the header, so the switcher moves into the page. */
const NARROW = window.matchMedia('(max-width:860px)');
function placeSwitcher(){
  const sw = $('#boardSwitcher');
  if (!sw) return;
  if (NARROW.matches){
    const slot = $('#page-' + ui.page + ' [data-slot]');
    if (slot && sw.parentElement !== slot) slot.appendChild(sw);
  } else {
    const bar = $('.top-actions');
    if (sw.parentElement !== bar) bar.insertBefore(sw, bar.firstElementChild);
  }
}
NARROW.addEventListener('change', placeSwitcher);

function renderChrome(){
  const b = board();
  $('#navCount').textContent = b.tasks.filter(t => !t.archived).length;
  $$('.nav-item[data-page]').forEach(n => n.classList.toggle('active', n.dataset.page === ui.page));
  $('#page-home').classList.toggle('active', ui.page === 'home');
  $('#page-board').classList.toggle('active', ui.page === 'board');

  const sw = $('#boardSwitcher');
  sw.innerHTML = state.boards.map(x => '<option value="'+x.id+'"'+(x.id===b.id?' selected':'')+'>'+esc(x.name)+'</option>').join('')
               + '<option value="__new">+ New board</option>';

  $('#teamAvatars').innerHTML = MEMBERS.map(m =>
    '<span class="avatar" title="'+esc(m.name)+'" style="background:'+m.color+'">'+initials(m.name)+'</span>').join('');

  const me = member(state.me);
  $('#meAvatar').textContent = initials(me.name);
  $('#meAvatar').style.background = me.color;
  $('#meName').textContent = me.name;
  $('#dashGreeting').textContent = 'Hello, ' + me.name.split(' ')[0];
  $('#themeLabel').textContent = state.theme === 'dark' ? 'Light mode' : 'Dark mode';
  $('#btnTheme').querySelector('use').setAttribute('href', state.theme === 'dark' ? '#i-sun' : '#i-moon');

  const arch = b.tasks.filter(t => t.archived).length;
  $('#archiveCount').textContent = arch ? ' · ' + arch : '';

  // filter dropdown options that depend on data
  const keep = (sel, v) => { sel.value = v; };
  const fa = $('#fAssignee');
  fa.innerHTML = '<option value="">Anyone</option>' + MEMBERS.map(m => '<option value="'+m.id+'">'+esc(m.name)+'</option>').join('') + '<option value="none">Unassigned</option>';
  keep(fa, ui.assignee);
  const fl = $('#fLabel');
  fl.innerHTML = '<option value="">Any label</option>' + LABELS.map(l => '<option value="'+l.name+'">'+l.name+'</option>').join('');
  keep(fl, ui.label);
  const fs = $('#fStatus');
  fs.innerHTML = '<option value="">Any status</option>' + b.columns.map(c => '<option value="'+c.id+'">'+esc(c.title)+'</option>').join('');
  keep(fs, ui.status);
  [['#fPriority','priority'],['#fDue','due'],['#fSort','sort']].forEach(([s,k]) => $(s).value = ui[k]);
  $$('.toolbar .select').forEach(s => s.classList.toggle('on', !!s.value && s.value !== 'manual'));
  $('#btnClearFilters').hidden = !filtersActive();
  placeSwitcher();
}

function renderDashboard(){
  const b = board();
  const live = b.tasks.filter(t => !t.archived);
  const counts = { todo:0, progress:0, done:0 };
  live.forEach(t => { const c = column(t.colId); if (c) counts[kindOf(c)]++; });
  const overdue = live.filter(t => t.due && !isDone(t) && t.due < todayStr()).length;
  const week = Date.now() - 7*864e5;
  const doneWeek = live.filter(t => isDone(t) && t.updatedAt >= week).length;

  const cards = [
    { t:'Total tasks',        n:live.length,     i:'i-layers',   c:'var(--purple)', bg:'var(--purple-soft)', f:b.columns.length + ' columns' },
    { t:'To Do',              n:counts.todo,     i:'i-board',    c:'var(--text-2)', bg:'var(--gray)',        f:'waiting to start' },
    { t:'In Progress',        n:counts.progress, i:'i-clock',    c:'var(--blue)',   bg:'var(--blue-soft)',   f:'being worked on' },
    { t:'Done',               n:counts.done,     i:'i-check',    c:'var(--green)',  bg:'var(--green-soft)',  f:'finished' },
    { t:'Overdue tasks',      n:overdue,         i:'i-alert',    c:'var(--red)',    bg:'var(--red-soft)',    f:overdue ? 'needs attention' : 'nothing late' },
    { t:'Completed this week',n:doneWeek,        i:'i-trend',    c:'var(--amber)',  bg:'var(--amber-soft)',  f:'last 7 days' }
  ];
  $('#statGrid').innerHTML = cards.map(c => `
    <div class="stat">
      <div class="top"><span class="badge" style="background:${c.bg};color:${c.c}"><svg class="icon icon-sm"><use href="#${c.i}"/></svg></span>${c.t}</div>
      <div class="num">${c.n}</div>
      <div class="foot">${c.f}</div>
    </div>`).join('');

  $('#dashSub').textContent = live.length
    ? overdue ? overdue + (overdue === 1 ? ' task is overdue.' : ' tasks are overdue.') + ' The rest is on track.'
              : 'Everything is on schedule across ' + b.columns.length + ' columns.'
    : 'The board is empty. Create your first task to get started.';

  const acts = b.activity.slice(0, 8);
  $('#activityHint').textContent = acts.length ? 'last ' + acts.length : '';
  $('#activityList').innerHTML = acts.length ? acts.map(a => {
    const m = member(a.who) || { name:'Someone', color:'#9096AB' };
    return `<li>
      <span class="avatar sm" style="background:${m.color}">${initials(m.name)}</span>
      <span class="txt"><b>${esc(m.name.split(' ')[0])}</b> ${a.text.replace(/<(?!\/?b>)[^>]*>?/g, '')}<time>${relTime(a.at)}</time></span>
    </li>`;
  }).join('') : '<div class="empty"><h4>No activity yet</h4>Changes you make to the board show up here.</div>';

  const total = counts.todo + counts.progress + counts.done || 1;
  const rows = [
    { n:'To Do', v:counts.todo, c:'#9096AB' },
    { n:'In Progress', v:counts.progress, c:'var(--blue)' },
    { n:'Done', v:counts.done, c:'var(--green)' }
  ];
  $('#distribution').innerHTML = rows.map(r => `
    <div class="dist-row">
      <div class="lab"><span>${r.n}</span><span>${r.v} · ${Math.round(r.v/total*100)}%</span></div>
      <div class="track"><div class="fill" style="width:${r.v/total*100}%;background:${r.c}"></div></div>
    </div>`).join('');
}

function taskHTML(t){
  const m = member(t.assignee);
  const done = t.checklist.filter(k=>k.done).length;
  const ds = dueState(t);
  return `<article class="task" draggable="true" data-id="${t.id}" tabindex="0">
    ${t.labels.length ? '<div class="labels">' + t.labels.map(l => {
        const s = labelStyle(l);
        return '<span class="tag" style="background:'+s.bg+';color:'+s.color+'">'+esc(l)+'</span>';
      }).join('') + '</div>' : ''}
    <h4 data-title spellcheck="false">${esc(t.title)}</h4>
    ${t.desc ? '<p class="desc">'+esc(t.desc)+'</p>' : ''}
    ${t.checklist.length ? '<div class="mini-track" title="'+done+' of '+t.checklist.length+' done"><i style="width:'+progressOf(t)+'%"></i></div>' : ''}
    <div class="task-foot">
      <span class="prio p-${t.priority}"><i></i>${PRIORITIES[t.priority]}</span>
      ${t.due ? '<span class="meta '+ds+'"><svg class="icon icon-sm" style="width:13px;height:13px"><use href="#i-calendar"/></svg>'+fmtDate(t.due)+'</span>' : ''}
      <span class="right">
        ${t.checklist.length ? '<span class="meta"><svg class="icon icon-sm" style="width:13px;height:13px"><use href="#i-check"/></svg>'+done+'/'+t.checklist.length+'</span>' : ''}
        ${t.comments.length ? '<span class="meta"><svg class="icon icon-sm" style="width:13px;height:13px"><use href="#i-msg"/></svg>'+t.comments.length+'</span>' : ''}
        ${t.attachments.length ? '<span class="meta"><svg class="icon icon-sm" style="width:13px;height:13px"><use href="#i-clip"/></svg>'+t.attachments.length+'</span>' : ''}
        ${m ? '<span class="avatar sm" title="'+esc(m.name)+'" style="background:'+m.color+'">'+initials(m.name)+'</span>'
            : '<span class="avatar sm" title="Unassigned" style="background:var(--gray);color:var(--text-3)"><svg class="icon" style="width:12px;height:12px"><use href="#i-user"/></svg></span>'}
      </span>
    </div>
  </article>`;
}

function renderBoard(){
  const b = board();
  $('#boardTitle').textContent = b.name;
  const shown = b.columns.reduce((n,c) => n + tasksIn(c.id).length, 0);
  const live = b.tasks.filter(t => !t.archived).length;
  $('#boardSub').textContent = filtersActive()
    ? 'Showing ' + shown + ' of ' + live + ' tasks'
    : live + (live === 1 ? ' task' : ' tasks') + ' across ' + b.columns.length + ' columns';

  $('#board').innerHTML = b.columns.map((c, i) => {
    const list = tasksIn(c.id);
    const all = b.tasks.filter(t => t.colId === c.id && !t.archived).length;
    return `<section class="column${c.collapsed ? ' collapsed' : ''}" data-id="${c.id}">
      <header class="col-head">
        <span class="col-title-wrap">
          <span class="col-dot" style="background:${COL_DOTS[i % COL_DOTS.length]}"></span>
          <span class="col-title" contenteditable="true" spellcheck="false" data-col-title>${esc(c.title)}</span>
          <span class="col-count">${all}</span>
        </span>
        <span class="col-actions">
          <button class="icon-btn" data-col-add title="Add task"><svg class="icon icon-sm"><use href="#i-plus"/></svg></button>
          <button class="icon-btn" data-col-menu title="Column options"><svg class="icon icon-sm"><use href="#i-dots"/></svg></button>
        </span>
        ${c.collapsed ? '<button class="icon-btn" data-col-expand title="Expand"><svg class="icon icon-sm"><use href="#i-chev-r"/></svg></button>' : ''}
      </header>
      <div class="col-body" data-col-body>
        ${list.map(taskHTML).join('') || '<div class="col-empty">'+(all ? 'No tasks match the current filters.' : 'Drop a task here or add one below.')+'</div>'}
      </div>
      <div class="col-add"><button class="btn" data-col-add><svg class="icon icon-sm"><use href="#i-plus"/></svg>Add task</button></div>
    </section>`;
  }).join('') + '<button class="add-column" id="btnAddColumn"><svg class="icon icon-sm"><use href="#i-plus"/></svg>Add column</button>';
}

function applyTheme(){
  document.documentElement.dataset.theme = state.theme;
}
/* ============================================================
   9. FLOATING MENU
   ============================================================ */
const menuEl = $('#menu');
function openMenu(x, y, items){
  menuEl.innerHTML = items.map((it, i) => {
    if (it.sep) return '<div class="sep"></div>';
    if (it.header) return '<div class="menu-label">'+esc(it.header)+'</div>';
    if (it.note)   return '<div class="menu-note">'+esc(it.note)+'</div>';
    return '<button data-i="'+i+'"'+(it.danger?' class="danger"':'')+'>'
      + (it.icon ? '<svg class="icon icon-sm"><use href="#'+it.icon+'"/></svg>' : '<span style="width:15px"></span>')
      + esc(it.label) + (it.check ? '<svg class="icon icon-sm" style="margin-left:auto;color:var(--purple)"><use href="#i-check"/></svg>' : '') + '</button>';
  }).join('');
  menuEl.classList.add('open');
  const r = menuEl.getBoundingClientRect();
  menuEl.style.left = Math.max(12, Math.min(x, innerWidth - r.width - 12)) + 'px';
  menuEl.style.top  = Math.max(12, Math.min(y, innerHeight - r.height - 12)) + 'px';
  menuEl.onclick = e => {
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    closeMenu();
    items[+b.dataset.i].onClick?.();
  };
}
const closeMenu = () => menuEl.classList.remove('open');
document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu')) closeMenu(); }, true);
addEventListener('resize', closeMenu);

/* ============================================================
   10. TASK MODAL
   ============================================================ */
let draft = null;        // working copy while a modal is open
let draftIsNew = true;

function blankTask(colId){
  return { id:uid('t'), colId: colId || board().columns[0]?.id, title:'', desc:'', priority:'medium',
           assignee:null, due:'', labels:[], checklist:[], comments:[], attachments:[],
           archived:false, createdAt:Date.now(), updatedAt:Date.now() };
}
function openTaskModal(id, colId){
  const b = board();
  if (!b.columns.length){ toast('Add a column before creating tasks'); return; }
  const existing = id ? task(id) : null;
  draftIsNew = !existing;
  draft = existing ? JSON.parse(JSON.stringify(existing)) : blankTask(colId);

  $('#taskModalTitle').textContent = draftIsNew ? 'Create task' : 'Task details';
  $('#btnSaveTask').textContent = draftIsNew ? 'Create task' : 'Save changes';
  ['#btnDuplicate','#btnArchiveTask','#btnDeleteTask'].forEach(s => $(s).hidden = draftIsNew);
  $('#editOnly').hidden = draftIsNew;

  $('#tTitle').value = draft.title;
  $('#tDesc').value  = draft.desc;
  $('#tPriority').value = draft.priority;
  $('#tDue').value = draft.due || '';
  $('#tAssignee').innerHTML = '<option value="">Unassigned</option>' +
    MEMBERS.map(m => '<option value="'+m.id+'">'+esc(m.name)+'</option>').join('');
  $('#tAssignee').value = draft.assignee || '';
  $('#tColumn').innerHTML = b.columns.map(c => '<option value="'+c.id+'">'+esc(c.title)+'</option>').join('');
  $('#tColumn').value = draft.colId;

  renderLabelPicker(); renderChecklist(); renderAttachments(); renderComments();
  openOverlay('#taskOverlay');
  setTimeout(() => $('#tTitle').focus(), 60);
}
function renderLabelPicker(){
  $('#tLabels').innerHTML = LABELS.map(l => {
    const on = draft.labels.includes(l.name);
    return '<button type="button" class="label-opt'+(on?' on':'')+'" data-label="'+l.name+'"'
      + (on ? ' style="background:'+l.bg+';color:'+l.color+'"' : '') + '>'+l.name+'</button>';
  }).join('');
}
function renderChecklist(){
  const done = draft.checklist.filter(k=>k.done).length;
  $('#checkProgress').textContent = draft.checklist.length ? '· ' + done + ' of ' + draft.checklist.length + ' done' : '';
  $('#tChecklist').innerHTML = draft.checklist.map(k =>
    `<label class="check-item${k.done?' done':''}">
      <input type="checkbox" data-check="${k.id}"${k.done?' checked':''} />
      <span contenteditable="true" data-check-text="${k.id}" spellcheck="false">${esc(k.text)}</span>
      <button type="button" class="icon-btn plain" style="width:26px;height:26px" data-check-del="${k.id}"><svg class="icon icon-sm"><use href="#i-x"/></svg></button>
    </label>`).join('') || '<div class="col-empty" style="border-style:dashed">No checklist items yet.</div>';
}
function renderAttachments(){
  $('#tAttachments').innerHTML = draft.attachments.map(a =>
    `<div class="attach"><svg class="icon icon-sm"><use href="#i-clip"/></svg>${esc(a.name)}
      <span style="color:var(--text-3)">${a.size ? Math.max(1,Math.round(a.size/1024))+' KB' : ''}</span>
      <button type="button" data-attach-del="${a.id}"><svg class="icon icon-sm"><use href="#i-trash"/></svg></button></div>`
  ).join('') || '<div class="col-empty" style="border-style:dashed">No files attached.</div>';
}
function renderComments(){
  $('#commentCount').textContent = draft.comments.length ? '· ' + draft.comments.length : '';
  $('#tComments').innerHTML = draft.comments.map(c => {
    const m = member(c.author) || { name:'Someone', color:'#9096AB' };
    return `<div class="comment"><span class="avatar sm" style="background:${m.color}">${initials(m.name)}</span>
      <div class="body"><b>${esc(m.name)}</b><time>${relTime(c.at)}</time><div>${esc(c.text)}</div></div></div>`;
  }).join('') || '<div class="col-empty" style="border-style:dashed">No comments yet.</div>';
}
function readDraft(){
  draft.title    = $('#tTitle').value.trim();
  draft.desc     = $('#tDesc').value.trim();
  draft.priority = $('#tPriority').value;
  draft.assignee = $('#tAssignee').value || null;
  draft.due      = $('#tDue').value;
  draft.colId    = $('#tColumn').value;
}
function saveTaskModal(){
  readDraft();
  if (!draft.title){ $('#tTitle').focus(); toast('Give the task a title first'); return; }
  pushUndo();
  const b = board();
  draft.updatedAt = Date.now();
  if (draftIsNew){
    b.tasks.push(draft);
    commit('created <b>' + esc(draft.title) + '</b>');
    toast('Task created');
  } else {
    const i = b.tasks.findIndex(t => t.id === draft.id);
    const before = b.tasks[i];
    const movedTo = before.colId !== draft.colId ? column(draft.colId) : null;
    b.tasks[i] = draft;
    commit(movedTo ? 'moved <b>'+esc(draft.title)+'</b> to <b>'+esc(movedTo.title)+'</b>'
                   : 'edited <b>'+esc(draft.title)+'</b>');
    toast('Changes saved');
  }
  closeOverlays();
}

/* ============================================================
   11. TASK ACTIONS
   ============================================================ */
function deleteTask(id){
  const t = task(id); if (!t) return;
  pushUndo();
  const b = board(), i = b.tasks.indexOf(t);
  b.tasks.splice(i, 1);
  commit('deleted <b>' + esc(t.title) + '</b>');
  toast('Deleted “' + esc(t.title) + '”', 'Undo', () => { undoStack.pop(); b.tasks.splice(i, 0, t); commit(); });
}
function duplicateTask(id){
  const t = task(id); if (!t) return;
  pushUndo();
  const copy = JSON.parse(JSON.stringify(t));
  copy.id = uid('t'); copy.title = t.title + ' (copy)'; copy.createdAt = copy.updatedAt = Date.now();
  copy.checklist.forEach(k => k.id = uid('k'));
  copy.comments.forEach(c => c.id = uid('m'));
  copy.attachments.forEach(a => a.id = uid('a'));
  board().tasks.splice(board().tasks.indexOf(t) + 1, 0, copy);
  commit('duplicated <b>' + esc(t.title) + '</b>');
  toast('Task duplicated');
}
function archiveTask(id, on = true){
  const t = task(id); if (!t) return;
  pushUndo(); t.archived = on; t.updatedAt = Date.now();
  commit((on ? 'archived ' : 'restored ') + '<b>' + esc(t.title) + '</b>');
  toast(on ? 'Task archived' : 'Task restored', 'Undo', undo);
}
function setField(id, key, value, label){
  const t = task(id); if (!t) return;
  pushUndo(); t[key] = value; t.updatedAt = Date.now();
  commit('changed ' + label + ' on <b>' + esc(t.title) + '</b>');
}
function moveTask(id, toColId, index){
  const b = board(), t = task(id); if (!t) return;
  pushUndo();
  const from = column(t.colId), to = column(toColId);
  const arr = b.tasks;
  arr.splice(arr.indexOf(t), 1);
  const colTasks = arr.filter(x => x.colId === toColId && !x.archived);
  t.colId = toColId; t.updatedAt = Date.now();
  const ref = (index === null || index === undefined) ? null : colTasks[index];
  if (ref) arr.splice(arr.indexOf(ref), 0, t);
  else if (colTasks.length) arr.splice(arr.indexOf(colTasks[colTasks.length-1]) + 1, 0, t);
  else arr.push(t);
  if (from && to && from.id !== to.id) commit('moved <b>'+esc(t.title)+'</b> to <b>'+esc(to.title)+'</b>');
  else commit();
}

/* ============================================================
   12. COLUMN ACTIONS
   ============================================================ */
function addColumn(){
  pushUndo();
  const c = { id:uid('c'), title:'New column', collapsed:false };
  board().columns.push(c);
  commit('added the column <b>New column</b>');
  const el = $('.column[data-id="'+c.id+'"] [data-col-title]');
  if (el){ el.focus(); document.getSelection().selectAllChildren(el); el.scrollIntoView({behavior:'smooth',inline:'center'}); }
}
function deleteColumn(id){
  const b = board(), c = column(id); if (!c) return;
  pushUndo();
  const idx = b.columns.indexOf(c);
  const removed = b.tasks.filter(t => t.colId === id);
  b.columns.splice(idx, 1);
  b.tasks = b.tasks.filter(t => t.colId !== id);
  commit('deleted the column <b>' + esc(c.title) + '</b>');
  toast('Column “'+esc(c.title)+'” deleted with ' + removed.length + ' task' + (removed.length===1?'':'s'), 'Undo', undo);
}
function moveColumn(id, dir){
  const b = board(), i = b.columns.findIndex(c => c.id === id), j = i + dir;
  if (j < 0 || j >= b.columns.length) return;
  pushUndo();
  const [c] = b.columns.splice(i, 1);
  b.columns.splice(j, 0, c);
  commit();
}

/* ============================================================
   13. DRAG AND DROP
   ============================================================ */
const boardEl = $('#board');
let dragTaskId = null, dragColId = null;
const placeholder = document.createElement('div');
placeholder.className = 'placeholder';

function afterElement(container, y){
  const els = [...container.querySelectorAll('.task:not(.dragging)')];
  let best = { off: -Infinity, el: null };
  els.forEach(el => {
    const box = el.getBoundingClientRect();
    const off = y - box.top - box.height/2;
    if (off < 0 && off > best.off) best = { off, el };
  });
  return best.el;
}
boardEl.addEventListener('dragstart', e => {
  const card = e.target.closest('.task');
  if (card){
    dragTaskId = card.dataset.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragTaskId);
    setTimeout(() => card.classList.add('dragging'), 0);
    return;
  }
  const col = e.target.closest('.column');
  if (col){
    dragColId = col.dataset.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragColId);
    setTimeout(() => col.classList.add('col-dragging'), 0);
  }
});
boardEl.addEventListener('dragover', e => {
  if (dragTaskId){
    const colEl = e.target.closest('.column');
    const body = colEl && !colEl.classList.contains('collapsed') ? colEl.querySelector('.col-body') : null;
    if (!body) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    body.classList.add('over');
    $$('.col-body.over').forEach(b => { if (b !== body) b.classList.remove('over'); });
    const empty = body.querySelector('.col-empty');
    if (empty) empty.style.display = 'none';
    const after = afterElement(body, e.clientY);
    if (after) body.insertBefore(placeholder, after); else body.appendChild(placeholder);
  } else if (dragColId){
    e.preventDefault();
    const over = e.target.closest('.column');
    const dragged = $('.column.col-dragging');
    if (over && dragged && over !== dragged){
      const r = over.getBoundingClientRect();
      boardEl.insertBefore(dragged, e.clientX < r.left + r.width/2 ? over : over.nextSibling);
    }
  }
});
boardEl.addEventListener('drop', e => {
  e.preventDefault();
  if (dragTaskId){
    const id = dragTaskId;
    const body = placeholder.parentElement;
    if (body){
      const colId = body.closest('.column').dataset.id;
      const index = [...body.children]
        .filter(c => c === placeholder || (c.classList.contains('task') && !c.classList.contains('dragging')))
        .indexOf(placeholder);
      cleanupDrag();
      moveTask(id, colId, index);
      const el = $('.task[data-id="'+id+'"]');
      if (el) el.classList.add('flash');
      if (ui.sort !== 'manual') toast('Sorting is on, so the manual order is not shown');
    }
  } else if (dragColId){
    const order = $$('.column', boardEl).map(c => c.dataset.id);
    pushUndo();
    board().columns.sort((a,b) => order.indexOf(a.id) - order.indexOf(b.id));
    commit();
  }
  cleanupDrag();
});
boardEl.addEventListener('dragend', cleanupDrag);
boardEl.addEventListener('dragleave', e => {
  const body = e.target.closest?.('.col-body');
  if (body && !body.contains(e.relatedTarget)) body.classList.remove('over');
});
function cleanupDrag(){
  placeholder.remove();
  $$('.task.dragging').forEach(el => el.classList.remove('dragging'));
  $$('.column.col-dragging').forEach(el => { el.classList.remove('col-dragging'); el.draggable = false; });
  $$('.col-body.over').forEach(el => el.classList.remove('over'));
  $$('.col-empty').forEach(el => el.style.display = '');
  dragTaskId = null; dragColId = null;
}
addEventListener('pointerup', () => $$('.column[draggable="true"]').forEach(c => { if (!c.classList.contains('col-dragging')) c.draggable = false; }));
// the column header doubles as the drag handle
boardEl.addEventListener('pointerdown', e => {
  const head = e.target.closest('.col-head');
  const col = e.target.closest('.column');
  if (head && col && !e.target.closest('[contenteditable="true"], button')) col.draggable = true;
});

/* ============================================================
   14. OVERLAYS
   ============================================================ */
function openOverlay(sel){ closeOverlays(); $(sel).classList.add('open'); document.body.style.overflow = 'hidden'; }
function closeOverlays(){ $$('.overlay.open').forEach(o => o.classList.remove('open')); document.body.style.overflow = ''; if (Cloud.stale) Cloud.refreshSoon(); }
$$('.overlay').forEach(o => {
  o.addEventListener('click', e => { if (e.target === o || e.target.closest('[data-close]')) closeOverlays(); });
});

function openArchive(){
  const items = board().tasks.filter(t => t.archived);
  $('#archiveBody').innerHTML = items.length ? items.map(t =>
    `<div class="attach" style="padding:12px"><svg class="icon icon-sm"><use href="#i-archive"/></svg>
      <span style="flex:1">${esc(t.title)}</span>
      <button class="btn btn-ghost" data-restore="${t.id}">Restore</button>
      <button class="icon-btn plain" data-purge="${t.id}"><svg class="icon icon-sm"><use href="#i-trash"/></svg></button></div>`
  ).join('') : '<div class="empty"><h4>The archive is empty</h4>Archived tasks are kept here until you restore or delete them.</div>';
  openOverlay('#archiveOverlay');
}
$('#archiveBody').addEventListener('click', e => {
  const r = e.target.closest('[data-restore]'), p = e.target.closest('[data-purge]');
  if (r){ archiveTask(r.dataset.restore, false); openArchive(); }
  if (p){ deleteTask(p.dataset.purge); openArchive(); }
});

/* ============================================================
   15. IMPORT / EXPORT
   No control calls these at the moment — the header buttons were removed.
   Hook them up to any button (or call them from the console) to use them.
   ============================================================ */
function exportBoard(){
  const data = JSON.stringify({ type:'flowlane-board', version:1, board: board() }, null, 2);
  const url = URL.createObjectURL(new Blob([data], { type:'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = board().name.toLowerCase().replace(/[^a-z0-9]+/g,'-') + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Board exported as JSON');
}
function importBoard(file){
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      const b = parsed.board || parsed;
      if (!b.columns || !b.tasks) throw new Error('shape');
      pushUndo();
      b.id = uid('b');
      b.name = (b.name || 'Imported board');
      normaliseBoard(b);
      state.boards.push(b);
      uniqueIds(state.boards);
      state.activeBoardId = b.id;
      commit('imported the board <b>' + esc(b.name) + '</b>');
      toast('Board imported', 'Undo', undo);
    } catch(err){
      toast('That file is not a Flowlane board export');
    }
  };
  reader.readAsText(file);
}

/* ============================================================
   16. EVENT WIRING
   ============================================================ */
function go(page){ ui.page = page; renderChrome(); $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('open'); }

$$('.nav-item[data-page]').forEach(n => n.onclick = () => go(n.dataset.page));
$('#btnGoBoard').onclick = e => {
  // one board: go straight there. More than one: pick which board to open.
  if (state.boards.length < 2) return go('board');
  const r = e.currentTarget.getBoundingClientRect();
  openMenu(r.right - 250, r.bottom + 8, [
    { header:'Open board' },
    ...state.boards.map(bd => {
      const n = bd.tasks.filter(t => !t.archived).length;
      return {
        label: bd.name + ' · ' + n + (n === 1 ? ' task' : ' tasks'),
        icon:'i-board',
        check: bd.id === state.activeBoardId,
        onClick: () => { state.activeBoardId = bd.id; save(); renderAll(); go('board'); }
      };
    })
  ]);
};
$('#btnMenu').onclick = () => { $('#sidebar').classList.toggle('open'); $('#scrim').classList.toggle('open'); };
$('#scrim').onclick = () => { $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('open'); };
$('#btnNewTask').onclick = () => openTaskModal(null, null);
$('#btnNewTaskTop').onclick = () => { go('board'); openTaskModal(null, null); };
$('#btnArchive').onclick = openArchive;
$('#btnTheme').onclick = () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; applyTheme(); renderChrome(); save(); };

$('#btnWhoami').onclick = e => {
  const r = e.currentTarget.getBoundingClientRect();
  openMenu(r.left, r.top - 8 - MEMBERS.length*36 - 80, MEMBERS.map(m => ({
    label:m.name, icon:'i-user', check: m.id === state.me,
    onClick: () => { state.me = m.id; save(); renderChrome(); }
  })).concat([
    { header:'Activity is recorded under this name' },
    { sep:true },
    { note:'Signed in as ' + Cloud.email },
    { label:'Sign out', icon:'i-x', onClick: () => signOut() }
  ]));
};

$('#search').addEventListener('input', e => { ui.search = e.target.value; renderBoard(); renderChrome(); });
[['#fPriority','priority'],['#fAssignee','assignee'],['#fLabel','label'],['#fDue','due'],['#fStatus','status'],['#fSort','sort']]
  .forEach(([sel,key]) => $(sel).addEventListener('change', e => { ui[key] = e.target.value; renderBoard(); renderChrome(); }));
$('#btnClearFilters').onclick = () => {
  Object.assign(ui, { search:'', priority:'', assignee:'', label:'', due:'', status:'' });
  $('#search').value = '';
  renderBoard(); renderChrome();
};
function renameBoardInline(){
  go('board');
  const t = $('#boardTitle');
  t.focus(); document.getSelection().selectAllChildren(t);
  t.scrollIntoView({ behavior:'smooth', block:'center' });
}
function blankBoard(){
  return { id:uid('b'), name:'Untitled board', activity:[], tasks:[],
    columns:['To Do','In Progress','Done'].map(title => ({ id:uid('c'), title, collapsed:false })) };
}
function newBoard(){
  pushUndo();
  const nb = blankBoard();
  state.boards.push(nb); state.activeBoardId = nb.id;
  commit(); go('board'); renameBoardInline();
  toast('Board created — name it above');
}
function deleteBoard(){
  if (state.boards.length < 2){
    toast('This is your only board. Create another one before deleting it.');
    return;
  }
  pushUndo();
  const b = board(), i = state.boards.indexOf(b);
  state.boards.splice(i, 1);
  state.activeBoardId = state.boards[Math.max(0, i-1)].id;
  commit('deleted the board <b>' + esc(b.name) + '</b>');
  toast('Board “' + esc(b.name) + '” deleted', 'Undo', undo, 9000);
}
$('#btnBoardMenu').onclick = e => {
  const r = e.currentTarget.getBoundingClientRect();
  const b = board();
  const n = b.tasks.length;
  const short = b.name.length > 22 ? b.name.slice(0,22) + '…' : b.name;
  openMenu(r.right - 190, r.bottom + 8, [
    { label:'Delete board…', icon:'i-trash', danger:true, onClick: () => {
        if (state.boards.length < 2) return deleteBoard();
        openMenu(r.right - 250, r.bottom + 8, [
          { note:'Delete “'+short+'” and its '+n+' task'+(n===1?'':'s')+'? You can undo this straight after.' },
          { label:'Yes, delete this board', icon:'i-trash', danger:true, onClick: deleteBoard },
          { label:'Keep the board', icon:'i-x' }
        ]);
      } }
  ]);
};
$('#boardSwitcher').onchange = e => {
  if (e.target.value === '__new') return newBoard();
  state.activeBoardId = e.target.value;
  save(); renderAll();
};

/* board name inline edit */
const btitle = $('#boardTitle');
btitle.addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); btitle.blur(); } });
btitle.addEventListener('blur', () => {
  const v = btitle.textContent.trim();
  if (!v){ btitle.textContent = board().name; return; }
  if (v !== board().name){ pushUndo(); board().name = v; commit('renamed the board to <b>'+esc(v)+'</b>'); }
});

/* board delegation: clicks */
boardEl.addEventListener('click', e => {
  const col = e.target.closest('.column');
  if (e.target.closest('#btnAddColumn')) return addColumn();
  if (e.target.closest('[data-col-add]')) return openTaskModal(null, col.dataset.id);
  if (e.target.closest('[data-col-expand]')){ pushUndo(); column(col.dataset.id).collapsed = false; return commit(); }
  if (e.target.closest('[data-col-menu]')){
    const r = e.target.closest('[data-col-menu]').getBoundingClientRect();
    const c = column(col.dataset.id);
    return openMenu(r.left - 150, r.bottom + 6, [
      { label:'Rename column', icon:'i-pencil', onClick: () => {
          const el = col.querySelector('[data-col-title]'); el.focus(); document.getSelection().selectAllChildren(el); } },
      { label:'Add task', icon:'i-plus', onClick: () => openTaskModal(null, c.id) },
      { label:c.collapsed ? 'Expand column' : 'Collapse column', icon:c.collapsed ? 'i-chev-r' : 'i-chev-l',
        onClick: () => { pushUndo(); c.collapsed = !c.collapsed; commit(); } },
      { sep:true },
      { label:'Move left',  icon:'i-chev-l', onClick: () => moveColumn(c.id, -1) },
      { label:'Move right', icon:'i-chev-r', onClick: () => moveColumn(c.id, 1) },
      { sep:true },
      { label:'Delete column', icon:'i-trash', danger:true, onClick: () => deleteColumn(c.id) }
    ]);
  }
  const card = e.target.closest('.task');
  if (!card || e.target.closest('[contenteditable="true"]')) return;
  // a click on the title waits a beat: a second click means "rename" instead of "open"
  if (e.target.closest('[data-title]')){
    clearTimeout(openTimer);
    openTimer = setTimeout(() => openTaskModal(card.dataset.id), 200);
  } else openTaskModal(card.dataset.id);
});
let openTimer = null;

/* board delegation: right-click context menu on a card */
boardEl.addEventListener('contextmenu', e => {
  const card = e.target.closest('.task');
  if (!card) return;
  e.preventDefault();
  const id = card.dataset.id, t = task(id);
  openMenu(e.clientX, e.clientY, [
    { label:'Open details', icon:'i-board', onClick: () => openTaskModal(id) },
    { label:'Rename', icon:'i-pencil', onClick: () => startInlineTitle(card) },
    { label:'Duplicate', icon:'i-copy', onClick: () => duplicateTask(id) },
    { sep:true },
    { header:'Priority' },
    ...Object.entries(PRIORITIES).map(([k,v]) => ({ label:v, icon:'i-flag', check:t.priority===k, onClick: () => setField(id,'priority',k,'priority') })),
    { sep:true },
    { header:'Assignee' },
    ...MEMBERS.map(m => ({ label:m.name, icon:'i-user', check:t.assignee===m.id, onClick: () => setField(id,'assignee',m.id,'the assignee') })),
    { label:'Unassigned', icon:'i-user', check:!t.assignee, onClick: () => setField(id,'assignee',null,'the assignee') },
    { sep:true },
    { header:'Move to' },
    ...board().columns.filter(c => c.id !== t.colId).map(c => ({ label:c.title, icon:'i-board', onClick: () => moveTask(id, c.id, null) })),
    { sep:true },
    { label:'Archive', icon:'i-archive', onClick: () => archiveTask(id) },
    { label:'Delete task', icon:'i-trash', danger:true, onClick: () => deleteTask(id) }
  ]);
});

/* inline title editing on cards */
function startInlineTitle(card){
  const h = card.querySelector('[data-title]');
  card.draggable = false;
  h.setAttribute('contenteditable','true');
  h.focus();
  document.getSelection().selectAllChildren(h);
}
boardEl.addEventListener('dblclick', e => {
  const h = e.target.closest('[data-title]');
  if (!h) return;
  clearTimeout(openTimer);
  startInlineTitle(h.closest('.task'));
});
boardEl.addEventListener('keydown', e => {
  const h = e.target.closest('[data-title], [data-col-title]');
  if (!h) return;
  if (e.key === 'Enter'){ e.preventDefault(); h.blur(); }
  if (e.key === 'Escape'){ e.preventDefault(); renderBoard(); }
}, true);
boardEl.addEventListener('blur', e => {
  const h = e.target;
  if (h.matches?.('[data-title]')){
    const card = h.closest('.task'), t = task(card.dataset.id);
    const v = h.textContent.trim();
    h.setAttribute('contenteditable','false'); card.draggable = true;
    if (v && t && v !== t.title){ pushUndo(); t.title = v; t.updatedAt = Date.now(); commit('renamed a task to <b>'+esc(v)+'</b>'); }
    else h.textContent = t ? t.title : v;
  }
  if (h.matches?.('[data-col-title]')){
    const c = column(h.closest('.column').dataset.id);
    const v = h.textContent.trim();
    if (v && c && v !== c.title){ pushUndo(); c.title = v; commit('renamed a column to <b>'+esc(v)+'</b>'); }
    else if (c) h.textContent = c.title;
  }
}, true);

/* task modal wiring */
$('#tLabels').addEventListener('click', e => {
  const b = e.target.closest('[data-label]'); if (!b) return;
  const n = b.dataset.label;
  const i = draft.labels.indexOf(n);
  i > -1 ? draft.labels.splice(i,1) : draft.labels.push(n);
  renderLabelPicker();
});
$('#btnAddCheck').onclick = addCheckItem;
$('#checkInput').addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); addCheckItem(); } });
function addCheckItem(){
  const v = $('#checkInput').value.trim(); if (!v) return;
  draft.checklist.push({ id:uid('k'), text:v, done:false });
  $('#checkInput').value = '';
  renderChecklist(); $('#checkInput').focus();
}
$('#tChecklist').addEventListener('change', e => {
  const c = e.target.closest('[data-check]'); if (!c) return;
  const k = draft.checklist.find(k => k.id === c.dataset.check);
  k.done = c.checked; renderChecklist();
});
$('#tChecklist').addEventListener('click', e => {
  const d = e.target.closest('[data-check-del]'); if (!d) return;
  e.preventDefault();
  draft.checklist = draft.checklist.filter(k => k.id !== d.dataset.checkDel);
  renderChecklist();
});
$('#tChecklist').addEventListener('blur', e => {
  const s = e.target.closest?.('[data-check-text]'); if (!s) return;
  const k = draft.checklist.find(k => k.id === s.dataset.checkText);
  if (k) k.text = s.textContent.trim() || k.text;
}, true);
$('#btnAttach').onclick = () => $('#fileAttach').click();
$('#fileAttach').onchange = e => {
  [...e.target.files].forEach(f => draft.attachments.push({ id:uid('a'), name:f.name, size:f.size }));
  e.target.value = ''; renderAttachments();
  toast('Files are linked by name — nothing is uploaded');
};
$('#tAttachments').addEventListener('click', e => {
  const d = e.target.closest('[data-attach-del]'); if (!d) return;
  draft.attachments = draft.attachments.filter(a => a.id !== d.dataset.attachDel);
  renderAttachments();
});
$('#btnAddComment').onclick = addComment;
$('#commentInput').addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); addComment(); } });
function addComment(){
  const v = $('#commentInput').value.trim(); if (!v) return;
  draft.comments.push({ id:uid('m'), author:state.me, text:v, at:Date.now() });
  $('#commentInput').value = ''; renderComments();
}
$('#btnSaveTask').onclick = saveTaskModal;
$('#btnDuplicate').onclick   = () => { const id = draft.id; closeOverlays(); duplicateTask(id); };
$('#btnArchiveTask').onclick = () => { const id = draft.id; closeOverlays(); archiveTask(id, true); };
$('#btnDeleteTask').onclick  = () => { const id = draft.id; closeOverlays(); deleteTask(id); };

/* ============================================================
   17. KEYBOARD SHORTCUTS
   ============================================================ */
addEventListener('keydown', e => {
  if (document.body.classList.contains('locked')) return;
  const typing = e.target.matches('input, textarea, select, [contenteditable="true"]');
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && $('#taskOverlay').classList.contains('open')){
    e.preventDefault(); return saveTaskModal();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing){ e.preventDefault(); return undo(); }
  if (e.key === 'Escape'){ closeMenu(); closeOverlays(); if (typing) e.target.blur(); return; }
  if (typing) return;
  if (e.key === '/'){ e.preventDefault(); $('#search').focus(); return; }
  if (e.key === '?'){ openOverlay('#kbdOverlay'); return; }
  const k = e.key.toLowerCase();
  if (k === 'n'){ e.preventDefault(); go('board'); openTaskModal(null, null); }
  if (k === 'c' && ui.page === 'board') addColumn();
  if (k === 'd') $('#btnTheme').click();
  if (e.key === '1') go('home');
  if (e.key === '2') go('board');
});
