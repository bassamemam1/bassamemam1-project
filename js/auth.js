/* ============================================================
   SIGN-IN + START-UP
   ============================================================ */
function normaliseBoard(b){
  b.activity = b.activity || [];
  b.columns  = b.columns  || [];
  b.tasks    = (b.tasks || []).map(t => Object.assign({
    labels:[], checklist:[], comments:[], attachments:[], archived:false,
    priority:'medium', desc:'', due:'', createdAt:Date.now(), updatedAt:Date.now()
  }, t));
  return b;
}
/** Every row needs its own id; older copies of the app could repeat some of them. */
function uniqueIds(boards, seen = new Set()){
  const own = (x, p) => { if (!x.id || seen.has(p + x.id)) x.id = uid(p); seen.add(p + x.id); };
  boards.forEach(b => {
    own(b, 'b');
    const moved = {};
    b.columns.forEach(c => { const old = c.id; own(c, 'c'); moved[old] = c.id; });
    b.tasks = b.tasks.filter(t => moved[t.colId]);
    b.tasks.forEach(t => {
      t.colId = moved[t.colId];
      if (!PRIORITIES[t.priority]) t.priority = 'medium';
      own(t, 't');
      t.checklist.forEach(k => own(k, 'k')); t.comments.forEach(c => own(c, 'm')); t.attachments.forEach(a => own(a, 'a'));
    });
    b.activity.forEach(a => own(a, 'v'));
  });
}
function normalise(s){
  if (!s || !Array.isArray(s.boards)) return seed();
  if (!s.boards.length) s.boards.push(blankBoard());
  s.theme = s.theme === 'dark' ? 'dark' : 'light';
  s.me = member(s.me) ? s.me : MEMBERS[0].id;
  s.boards.forEach(normaliseBoard);
  if (!s.boards.some(b => b.id === s.activeBoardId)) s.activeBoardId = s.boards[0].id;
  return s;
}
const LOCAL_KEY = 'flowlane:v1';                 // boards saved by the older, browser-only version
const LOCAL_IMPORTED = 'flowlane:v1:imported';
/** Boards the browser-only version left on this device, offered to one account only. */
function localBoards(){
  try {
    if (localStorage.getItem(LOCAL_IMPORTED)) return null;
    const s = JSON.parse(localStorage.getItem(LOCAL_KEY));
    if (!s || !Array.isArray(s.boards) || !s.boards.length) return null;
    s.boards.forEach(normaliseBoard);
    uniqueIds(s.boards);
    return s;
  } catch(e){ return null; }
}

let authMode = 'in';
function showAuth(message, bad){
  document.body.classList.add('locked');
  $('#authScreen').hidden = false;
  $('#authForm').hidden = false;
  authMessage(message || '', bad);
}
function authMessage(text, bad){
  $('#authMsg').textContent = text;
  $('#authMsg').classList.toggle('bad', !!bad);
}
function setAuthMode(mode){
  authMode = mode;
  const up = mode === 'up';
  $('#authTitle').textContent  = up ? 'Create your account' : 'Sign in to Flowlane';
  $('#authSubmit').textContent = up ? 'Create account' : 'Sign in';
  $('#authSwitch').textContent = up ? 'I already have an account' : 'Create an account';
  $('#authPass').autocomplete  = up ? 'new-password' : 'current-password';
  authMessage('');
}
$('#authSwitch').onclick = () => setAuthMode(authMode === 'in' ? 'up' : 'in');
$('#authForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!sb) return;
  const email = $('#authEmail').value.trim(), password = $('#authPass').value;
  const btn = $('#authSubmit');
  btn.disabled = true;
  authMessage('One moment…');
  try {
    if (authMode === 'up'){
      const { data, error } = await sb.auth.signUp({ email, password,
        options: location.protocol.startsWith('http') ? { emailRedirectTo:location.origin + location.pathname } : {} });
      if (error) throw error;
      if (!data.session){
        setAuthMode('in');
        authMessage('Check your inbox and open the confirmation link, then come back here and sign in.');
      }
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
    $('#authPass').value = '';
  } catch(err){
    authMessage(err.message || 'Could not reach the server. Try again.', true);
  } finally { btn.disabled = false; }
});

async function signOut(force){
  clearTimeout(saveTimer);
  if (!force && !(await Cloud.flush())){
    toast('Some changes are not saved online yet.', 'Sign out anyway', () => signOut(true), 9000);
    return;
  }
  Cloud.savedSeq = Cloud.seq;                     // nothing left to warn about on reload
  await sb.auth.signOut({ scope:'local' });
  location.reload();
}

async function openWorkspace(user){
  if (Cloud.uid === user.id) return;
  const resuming = Cloud.lastUid === user.id && state && Cloud.dirty;   // session expired mid-edit
  Cloud.uid = Cloud.lastUid = user.id;
  Cloud.email = user.email || '';
  if (!resuming){
    state = null; undoStack = [];
    $('#authForm').hidden = true;
    authMessage('Loading your boards…');
    try {
      const stored = await Cloud.load();
      if (Cloud.uid !== user.id) return;
      const local = stored ? null : localBoards();
      state = normalise(stored || local);
      Cloud.savedSeq = Cloud.seq;
      if (!stored) Cloud.seq++;
      if (diffRows(Cloud.synced, toRows(state)).length) Cloud.seq += stored ? 1 : 0;
      if (!stored){
        if (await Cloud.flush() && local){
          try { localStorage.setItem(LOCAL_IMPORTED, '1'); } catch(e){}
          toast('The boards saved in this browser are now in your account');
        }
      }
    } catch(err){
      console.error('Flowlane could not load', err);
      Cloud.uid = null; state = null;
      showAuth('Could not load your boards. Check your connection and reload the page.', true);
      $('#authForm').hidden = true;
      return;
    }
  }
  if (Cloud.uid !== user.id) return;
  applyTheme();
  renderAll();
  $('#authScreen').hidden = true;
  document.body.classList.remove('locked');
  if (Cloud.dirty) Cloud.flush(); else setSync('Saved online');
  Cloud.listen();
}

addEventListener('beforeunload', e => { if (Cloud.dirty) { e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('visibilitychange', () => { document.hidden ? Cloud.flush() : Cloud.refresh(); });
addEventListener('focus', () => Cloud.refresh());
const catchUp = () => { if (Cloud.stale) Cloud.refreshSoon(); };      // changes that arrived mid-edit
addEventListener('focusout', catchUp);
addEventListener('dragend', catchUp);
addEventListener('online', () => Cloud.flush().then(() => Cloud.refresh()));

if (!sb){
  showAuth('Could not load the sign-in library. Check your connection and reload the page.', true);
  $('#authForm').hidden = true;
} else {
  sb.auth.onAuthStateChange((event, session) => {
    // Supabase calls must not run inside this callback, so hand over first.
    setTimeout(() => {
      if (session) openWorkspace(session.user);
      else { Cloud.unlisten(); Cloud.uid = null; closeOverlays(); showAuth(event === 'SIGNED_OUT' ? 'You have been signed out.' : ''); }
    }, 0);
  });
}
