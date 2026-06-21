/* ============================================================
   SMART PRODUCTIVITY HUB — APPLICATION LOGIC
   Vanilla JS, no dependencies, localStorage persistence
   ============================================================ */

(() => {
'use strict';

/* ============================================================
   1. STORAGE LAYER
   ============================================================ */
const STORAGE_KEY = 'sph_state_v1';

const DEFAULT_STATE = {
  tasks: [],            // {id, title, description, priority, dueDate, dueTime, completed, completedAt, createdAt, reminderEnabled, reminderFired}
  alarms: [],           // {id, label, date, time, fired}
  points: 0,
  level: 1,
  streak: 0,
  bestStreak: 0,
  lastActiveDate: null, // yyyy-mm-dd of last day user completed something
  pomodoro: { sessionsToday: 0, focusMinutesToday: 0, totalFocusMinutes: 0, lastSessionDate: null },
  achievements: {},     // {badgeId: true}
  dailyChallenge: { date: null, id: null, progress: 0, target: 0, completed: false, reward: 0 },
  history: [],          // {date: 'yyyy-mm-dd', completed: n, points: n, focusMinutes: n}
  theme: 'light',
  totalSessionsAllTime: 0,
  pomodoroSettings: { focus: 25, short: 5, long: 15 }, // minutes, user-editable
};

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return Object.assign(structuredClone(DEFAULT_STATE), parsed);
  } catch (e) {
    console.warn('Failed to load state, resetting.', e);
    return structuredClone(DEFAULT_STATE);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('Failed to save state', e);
  }
}

let state = loadState();

/* ============================================================
   2. UTILITIES
   ============================================================ */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function todayStr() {
  const d = new Date();
  return formatDateISO(d);
}
function formatDateISO(d) {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function parseISO(dateStr) {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function isPastDue(task) {
  if (!task.dueDate || task.completed) return false;
  const now = new Date();
  const due = parseISO(task.dueDate);
  if (task.dueTime) {
    const [h, m] = task.dueTime.split(':').map(Number);
    due.setHours(h, m, 0, 0);
  } else {
    due.setHours(23, 59, 59, 999);
  }
  return due.getTime() < now.getTime();
}
function friendlyDate(dateStr) {
  if (!dateStr) return '';
  const d = parseISO(dateStr);
  const today = new Date(); today.setHours(0,0,0,0);
  const tmr = new Date(today); tmr.setDate(tmr.getDate() + 1);
  const dd = new Date(d); dd.setHours(0,0,0,0);
  if (dd.getTime() === today.getTime()) return 'Today';
  if (dd.getTime() === tmr.getTime()) return 'Tomorrow';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
function formatTime12(timeStr) {
  if (!timeStr) return '';
  let [h, m] = timeStr.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ampm}`;
}
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}
function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }

/* ============================================================
   3. THEME
   ============================================================ */
function initTheme() {
  const saved = state.theme || 'light';
  document.documentElement.classList.toggle('dark', saved === 'dark');
  updateThemeIcon(saved);
}
function updateThemeIcon(theme) {
  const icon = $('#themeIconMoon');
  if (!icon) return;
  icon.innerHTML = theme === 'dark'
    ? '<circle cx="12" cy="12" r="5" stroke="currentColor" stroke-width="2"/><path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
    : '<path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>';
}
$('#themeToggle').addEventListener('click', () => {
  const isDark = document.documentElement.classList.toggle('dark');
  state.theme = isDark ? 'dark' : 'light';
  updateThemeIcon(state.theme);
  saveState();
});

/* ============================================================
   4. NAVIGATION / ROUTER
   ============================================================ */
function showView(viewName) {
  $$('.view').forEach(v => v.classList.remove('active'));
  $(`#view-${viewName}`)?.classList.add('active');
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === viewName));
  $('#sidebar').classList.remove('open');
  if (viewName === 'analytics') renderAnalytics();
  if (viewName === 'calendar') renderCalendar();
  if (viewName === 'achievements') renderAchievements();
  if (viewName === 'tasks') renderTaskListFull();
  if (viewName === 'reminders') renderReminders();
}
$$('.nav-item').forEach(btn => btn.addEventListener('click', () => showView(btn.dataset.view)));
$$('[data-goto]').forEach(btn => btn.addEventListener('click', () => showView(btn.dataset.goto)));

$('#menuToggle').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
$('#mobileQuickAdd').addEventListener('click', () => openTaskModal());

/* ============================================================
   5. TOASTS
   ============================================================ */
function showToast(icon, title, subtitle = '', duration = 3200) {
  const container = $('#toastContainer');
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `
    <div class="toast-icon">${icon}</div>
    <div class="toast-text"><strong>${escapeHtml(title)}</strong>${subtitle ? `<span>${escapeHtml(subtitle)}</span>` : ''}</div>
  `;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('leaving');
    setTimeout(() => toast.remove(), 250);
  }, duration);
}

/* ============================================================
   6. CONFETTI
   ============================================================ */
const confettiCanvas = $('#confettiCanvas');
const confettiCtx = confettiCanvas.getContext('2d');
let confettiParticles = [];
let confettiRAF = null;

function resizeConfettiCanvas() {
  confettiCanvas.width = window.innerWidth;
  confettiCanvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeConfettiCanvas);
resizeConfettiCanvas();

function fireConfetti(count = 120) {
  const colors = ['#8b5cf6', '#6366f1', '#3b82f6', '#f59e0b', '#10b981', '#ec4899'];
  confettiCanvas.style.display = 'block';
  for (let i = 0; i < count; i++) {
    confettiParticles.push({
      x: Math.random() * confettiCanvas.width,
      y: -20 - Math.random() * 200,
      vx: (Math.random() - 0.5) * 6,
      vy: 2 + Math.random() * 4,
      size: 5 + Math.random() * 6,
      color: colors[Math.floor(Math.random() * colors.length)],
      rotation: Math.random() * 360,
      vr: (Math.random() - 0.5) * 10,
      shape: Math.random() > 0.5 ? 'rect' : 'circle',
      life: 0,
    });
  }
  if (!confettiRAF) confettiRAF = requestAnimationFrame(animateConfetti);
}

function animateConfetti() {
  confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
  confettiParticles.forEach(p => {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.05;
    p.rotation += p.vr;
    p.life++;
    confettiCtx.save();
    confettiCtx.translate(p.x, p.y);
    confettiCtx.rotate((p.rotation * Math.PI) / 180);
    confettiCtx.fillStyle = p.color;
    confettiCtx.globalAlpha = clamp(1 - p.life / 220, 0, 1);
    if (p.shape === 'rect') {
      confettiCtx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
    } else {
      confettiCtx.beginPath();
      confettiCtx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
      confettiCtx.fill();
    }
    confettiCtx.restore();
  });
  confettiParticles = confettiParticles.filter(p => p.y < confettiCanvas.height + 40 && p.life < 220);
  if (confettiParticles.length > 0) {
    confettiRAF = requestAnimationFrame(animateConfetti);
  } else {
    confettiRAF = null;
    confettiCanvas.style.display = 'none';
  }
}

/* ============================================================
   7. SOUND EFFECTS (WebAudio beeps — no external files needed)
   ============================================================ */
let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}
function playTone(freq = 660, duration = 0.15, type = 'sine', delay = 0, vol = 0.18) {
  try {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = vol;
    osc.connect(gain);
    gain.connect(ctx.destination);
    const startTime = ctx.currentTime + delay;
    osc.start(startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.stop(startTime + duration + 0.02);
  } catch (e) { /* audio not available */ }
}
function playSuccessChime() {
  playTone(523.25, 0.12, 'sine', 0);
  playTone(659.25, 0.12, 'sine', 0.1);
  playTone(783.99, 0.18, 'sine', 0.2);
}
function playAlarmSound() {
  for (let i = 0; i < 4; i++) playTone(880, 0.2, 'square', i * 0.3, 0.12);
}
function playClickTone() { playTone(440, 0.08, 'sine', 0, 0.08); }

/* ============================================================
   8. LEVEL SYSTEM
   ============================================================ */
const LEVELS = [
  { num: 1, name: 'Beginner',             min: 0,    max: 100 },
  { num: 2, name: 'Productive Learner',   min: 101,  max: 300 },
  { num: 3, name: 'Productivity Expert',  min: 301,  max: 600 },
  { num: 4, name: 'Productivity Master',  min: 601,  max: 1000 },
  { num: 5, name: 'Productivity Legend',  min: 1001, max: Infinity },
];

function getLevelInfo(points) {
  return LEVELS.find(l => points >= l.min && points <= l.max) || LEVELS[LEVELS.length - 1];
}

function refreshLevel() {
  const info = getLevelInfo(state.points);
  const leveledUp = info.num > state.level;
  state.level = info.num;
  return leveledUp ? info : null;
}

/* ============================================================
   9. ACHIEVEMENT BADGES
   ============================================================ */
const BADGES = [
  { id: 'first_task',   name: 'First Task Completed', desc: 'Complete your very first task', icon: '🌱',
    check: () => state.tasks.filter(t => t.completed).length >= 1 },
  { id: 'task_crusher',  name: 'Task Crusher', desc: 'Complete 10 tasks', icon: '💪',
    check: () => state.tasks.filter(t => t.completed).length >= 10 },
  { id: 'focused_mind',  name: 'Focused Mind', desc: 'Complete 10 Pomodoro sessions', icon: '🧠',
    check: () => totalPomodoroSessionsCompleted() >= 10 },
  { id: 'consistency',   name: 'Consistency Champion', desc: 'Reach a 7-day streak', icon: '🔥',
    check: () => state.streak >= 7 },
  { id: 'prod_master',   name: 'Productivity Master', desc: 'Complete 100 tasks', icon: '👑',
    check: () => state.tasks.filter(t => t.completed).length >= 100 },
];

function totalPomodoroSessionsCompleted() {
  return state.totalSessionsAllTime || 0;
}

function checkAchievements() {
  const newlyUnlocked = [];
  BADGES.forEach(badge => {
    if (!state.achievements[badge.id] && badge.check()) {
      state.achievements[badge.id] = true;
      newlyUnlocked.push(badge);
    }
  });
  if (newlyUnlocked.length) {
    saveState();
    newlyUnlocked.forEach((badge, i) => {
      setTimeout(() => {
        showToast('🏅', 'Achievement Unlocked!', badge.name);
        fireConfetti(90);
        playSuccessChime();
      }, i * 600);
    });
    renderAchievements();
  }
}

/* ============================================================
   10. STREAK SYSTEM
   ============================================================ */
function registerActivityToday() {
  const today = todayStr();
  if (state.lastActiveDate === today) return; // already counted today
  const yesterday = formatDateISO(new Date(Date.now() - 86400000));
  if (state.lastActiveDate === yesterday) {
    state.streak += 1;
  } else {
    state.streak = 1;
  }
  state.lastActiveDate = today;
  state.bestStreak = Math.max(state.bestStreak, state.streak);
}

/* ============================================================
   11. POINTS ENGINE
   ============================================================ */
const POINTS = { low: 10, medium: 20, high: 30, fiveTasksBonus: 50, allDailyBonus: 100, pomodoroBonus: 15 };

function awardPoints(amount, reason) {
  state.points += amount;
  const leveledUp = refreshLevel();
  saveState();
  updateAllStatDisplays();
  if (leveledUp) {
    setTimeout(() => {
      showToast('🎉', `Level Up! Level ${leveledUp.num}`, leveledUp.name);
      fireConfetti(160);
      playSuccessChime();
    }, 400);
  }
  return leveledUp;
}

function recordHistoryToday(patch) {
  const today = todayStr();
  let entry = state.history.find(h => h.date === today);
  if (!entry) {
    entry = { date: today, completed: 0, points: 0, focusMinutes: 0, sessions: 0 };
    state.history.push(entry);
    // keep history bounded to last 90 days
    if (state.history.length > 90) state.history.shift();
  }
  Object.keys(patch).forEach(k => { entry[k] = (entry[k] || 0) + patch[k]; });
}

/* ============================================================
   12. DAILY CHALLENGE SYSTEM
   ============================================================ */
const CHALLENGE_POOL = [
  { id: 'complete3', text: 'Complete 3 tasks today', target: 3, reward: 25, type: 'completedToday' },
  { id: 'complete5', text: 'Complete 5 tasks today', target: 5, reward: 40, type: 'completedToday' },
  { id: 'highPriority', text: 'Complete one high priority task', target: 1, reward: 30, type: 'highCompletedToday' },
  { id: 'twoPomodoro', text: 'Finish two Pomodoro sessions', target: 2, reward: 35, type: 'sessionsToday' },
];

function ensureDailyChallenge() {
  const today = todayStr();
  if (state.dailyChallenge.date !== today) {
    const pick = CHALLENGE_POOL[Math.floor(Math.random() * CHALLENGE_POOL.length)];
    state.dailyChallenge = { date: today, id: pick.id, type: pick.type, text: pick.text, target: pick.target, reward: pick.reward, progress: 0, completed: false };
    saveState();
  }
}

function updateChallengeProgress() {
  const ch = state.dailyChallenge;
  if (!ch || ch.completed) return;
  let progress = 0;
  if (ch.type === 'completedToday') {
    progress = state.tasks.filter(t => t.completed && t.completedAt && t.completedAt.startsWith(todayStr())).length;
  } else if (ch.type === 'highCompletedToday') {
    progress = state.tasks.filter(t => t.completed && t.priority === 'high' && t.completedAt && t.completedAt.startsWith(todayStr())).length;
  } else if (ch.type === 'sessionsToday') {
    progress = state.pomodoro.sessionsToday;
  }
  ch.progress = Math.min(progress, ch.target);
  if (ch.progress >= ch.target && !ch.completed) {
    ch.completed = true;
    awardPoints(ch.reward, 'challenge');
    showToast('🎯', 'Daily Challenge Complete!', `+${ch.reward} bonus points`);
  }
  saveState();
}

/* ============================================================
   13. TASK MANAGEMENT SYSTEM
   ============================================================ */
let currentTaskTab = 'pending';

function getTaskCategory(task) {
  if (task.completed) return 'completed';
  if (isPastDue(task)) return 'overdue';
  return 'pending';
}

function addOrUpdateTask(data) {
  if (data.id) {
    const task = state.tasks.find(t => t.id === data.id);
    if (task) {
      const dueChanged = task.dueDate !== data.dueDate || task.dueTime !== data.dueTime;
      Object.assign(task, data);
      if (dueChanged || data.reminderEnabled) task.reminderFired = false;
    }
  } else {
    state.tasks.push({
      id: uid(),
      title: data.title,
      description: data.description || '',
      priority: data.priority || 'medium',
      dueDate: data.dueDate || '',
      dueTime: data.dueTime || '',
      completed: false,
      completedAt: null,
      createdAt: new Date().toISOString(),
      reminderEnabled: !!data.reminderEnabled,
      reminderFired: false,
    });
  }
  saveState();
  renderEverything();
}

function deleteTask(id) {
  state.tasks = state.tasks.filter(t => t.id !== id);
  saveState();
  renderEverything();
}

function toggleTaskComplete(id) {
  const task = state.tasks.find(t => t.id === id);
  if (!task) return;

  if (!task.completed) {
    task.completed = true;
    task.completedAt = new Date().toISOString();

    const pts = POINTS[task.priority] || POINTS.medium;
    awardPoints(pts, 'task');
    showToast('✅', 'Task completed!', `+${pts} points · ${task.title}`);
    playSuccessChime();
    fireConfetti(60);

    registerActivityToday();
    recordHistoryToday({ completed: 1, points: pts });

    // Bonus: 5 tasks in one day
    const completedToday = state.tasks.filter(t => t.completed && t.completedAt && t.completedAt.startsWith(todayStr())).length;
    if (completedToday === 5) {
      awardPoints(POINTS.fiveTasksBonus, 'bonus');
      recordHistoryToday({ points: POINTS.fiveTasksBonus });
      setTimeout(() => showToast('🌟', '5 Tasks Bonus!', `+${POINTS.fiveTasksBonus} points`), 500);
    }

    // Bonus: all tasks due today completed
    const dueTodayTasks = state.tasks.filter(t => t.dueDate === todayStr());
    if (dueTodayTasks.length > 0 && dueTodayTasks.every(t => t.completed)) {
      awardPoints(POINTS.allDailyBonus, 'bonus');
      recordHistoryToday({ points: POINTS.allDailyBonus });
      setTimeout(() => showToast('🏆', 'All Daily Tasks Done!', `+${POINTS.allDailyBonus} points`), 900);
    }

    updateChallengeProgress();
    checkAchievements();
  } else {
    task.completed = false;
    task.completedAt = null;
  }

  saveState();
  renderEverything();
}

function autoMoveOverdue() {
  // Overdue is computed on render via isPastDue(); nothing to mutate, kept for clarity/extensibility.
}

/* ---------- Rendering: Task Card ---------- */
function taskCardHTML(task) {
  const category = getTaskCategory(task);
  const overdue = category === 'overdue';
  let metaBits = [];
  if (task.dueDate) {
    metaBits.push(`<span class="${overdue ? 'overdue-text' : ''}">📅 ${friendlyDate(task.dueDate)}${task.dueTime ? ' · ' + formatTime12(task.dueTime) : ''}</span>`);
  }
  if (overdue) metaBits.push(`<span class="overdue-text">⚠️ Overdue</span>`);

  return `
  <div class="task-card ${task.completed ? 'completed' : ''} ${overdue ? 'is-overdue' : ''}" data-id="${task.id}">
    <button class="task-check ${task.completed ? 'checked' : ''}" data-action="toggle" data-id="${task.id}" aria-label="Toggle complete">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M20 6L9 17l-5-5" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <div class="task-body">
      <div class="task-title-row">
        <span class="task-title">${escapeHtml(task.title)}</span>
        <span class="priority-tag ${task.priority}">${task.priority}</span>
      </div>
      ${task.description ? `<p class="task-desc">${escapeHtml(task.description)}</p>` : ''}
      ${metaBits.length ? `<div class="task-meta">${metaBits.join('')}</div>` : ''}
    </div>
    <div class="task-actions">
      <button data-action="edit" data-id="${task.id}" aria-label="Edit task">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M18.5 2.5a2.12 2.12 0 013 3L12 15l-4 1 1-4 9.5-9.5z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <button class="delete-btn" data-action="delete" data-id="${task.id}" aria-label="Delete task">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6h14z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      </button>
    </div>
  </div>`;
}

function attachTaskListEvents(container) {
  container.querySelectorAll('[data-action="toggle"]').forEach(btn =>
    btn.addEventListener('click', () => toggleTaskComplete(btn.dataset.id)));
  container.querySelectorAll('[data-action="edit"]').forEach(btn =>
    btn.addEventListener('click', () => openTaskModal(btn.dataset.id)));
  container.querySelectorAll('[data-action="delete"]').forEach(btn =>
    btn.addEventListener('click', () => {
      if (confirm('Delete this task?')) deleteTask(btn.dataset.id);
    }));
}

function renderTaskListFull() {
  const search = ($('#taskSearch').value || '').toLowerCase().trim();
  const filterStatus = $('#filterStatus').value;
  const filterPriority = $('#filterPriority').value;

  let filtered = state.tasks.filter(t => {
    const category = getTaskCategory(t);
    if (category !== currentTaskTab) return false;
    if (filterStatus !== 'all' && category !== filterStatus) return false;
    if (filterPriority !== 'all' && t.priority !== filterPriority) return false;
    if (search && !t.title.toLowerCase().includes(search) && !(t.description || '').toLowerCase().includes(search)) return false;
    return true;
  });

  // sort: overdue/pending by due date asc, completed by completedAt desc
  filtered.sort((a, b) => {
    if (currentTaskTab === 'completed') return new Date(b.completedAt) - new Date(a.completedAt);
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return (a.dueDate + (a.dueTime||'')).localeCompare(b.dueDate + (b.dueTime||''));
  });

  const counts = {
    pending: state.tasks.filter(t => getTaskCategory(t) === 'pending').length,
    completed: state.tasks.filter(t => getTaskCategory(t) === 'completed').length,
    overdue: state.tasks.filter(t => getTaskCategory(t) === 'overdue').length,
  };
  $('#tabCountPending').textContent = counts.pending;
  $('#tabCountCompleted').textContent = counts.completed;
  $('#tabCountOverdue').textContent = counts.overdue;

  const listEl = $('#taskListFull');
  const emptyEl = $('#taskEmptyState');
  if (filtered.length === 0) {
    listEl.innerHTML = '';
    emptyEl.hidden = false;
  } else {
    emptyEl.hidden = true;
    listEl.innerHTML = filtered.map(taskCardHTML).join('');
    attachTaskListEvents(listEl);
  }
}

function renderRecentTasks() {
  const recent = [...state.tasks]
    .filter(t => !t.completed)
    .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'))
    .slice(0, 4);
  const el = $('#recentTasksList');
  if (recent.length === 0) {
    el.innerHTML = `<div class="empty-state"><div class="empty-icon">🗒️</div><p>All clear!</p><span>Add a task to get started</span></div>`;
    return;
  }
  el.innerHTML = recent.map(taskCardHTML).join('');
  attachTaskListEvents(el);
}

$('#taskSearch').addEventListener('input', renderTaskListFull);
$('#filterStatus').addEventListener('change', renderTaskListFull);
$('#filterPriority').addEventListener('change', renderTaskListFull);
$$('.tab').forEach(tab => tab.addEventListener('click', () => {
  $$('.tab').forEach(t => t.classList.remove('active'));
  tab.classList.add('active');
  currentTaskTab = tab.dataset.tab;
  renderTaskListFull();
}));

/* ---------- Task Modal ---------- */
function openTaskModal(taskId = null) {
  const overlay = $('#taskModalOverlay');
  const form = $('#taskForm');
  form.reset();
  if (taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) return;
    $('#taskModalTitle').textContent = 'Edit Task';
    $('#taskId').value = task.id;
    $('#taskTitle').value = task.title;
    $('#taskDescription').value = task.description || '';
    $('#taskPriority').value = task.priority;
    $('#taskDueDate').value = task.dueDate || '';
    $('#taskDueTime').value = task.dueTime || '';
    $('#taskReminderToggle').checked = !!task.reminderEnabled;
  } else {
    $('#taskModalTitle').textContent = 'Add Task';
    $('#taskId').value = '';
  }
  overlay.classList.add('open');
  setTimeout(() => $('#taskTitle').focus(), 50);
}
function closeTaskModal() { $('#taskModalOverlay').classList.remove('open'); }

$('#addTaskBtn').addEventListener('click', () => openTaskModal());
$('#quickAddBtn').addEventListener('click', () => openTaskModal());
$('#closeTaskModal').addEventListener('click', closeTaskModal);
$('#cancelTaskBtn').addEventListener('click', closeTaskModal);
$('#taskModalOverlay').addEventListener('click', (e) => { if (e.target.id === 'taskModalOverlay') closeTaskModal(); });

$('#taskForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const data = {
    id: $('#taskId').value || null,
    title: $('#taskTitle').value.trim(),
    description: $('#taskDescription').value.trim(),
    priority: $('#taskPriority').value,
    dueDate: $('#taskDueDate').value,
    dueTime: $('#taskDueTime').value,
    reminderEnabled: $('#taskReminderToggle').checked,
  };
  if (!data.title) return;
  addOrUpdateTask(data);
  closeTaskModal();
  showToast('📝', data.id ? 'Task updated' : 'Task added', data.title);
});

/* ============================================================
   14. POMODORO TIMER
   ============================================================ */
const DEFAULT_TIMER_MINUTES = { focus: 25, short: 5, long: 15 };
function getTimerDurations() {
  const s = state.pomodoroSettings || DEFAULT_TIMER_MINUTES;
  return { focus: s.focus * 60, short: s.short * 60, long: s.long * 60 };
}
const RING_CIRCUMFERENCE = 2 * Math.PI * 100; // r=100

let timerMode = 'focus';
let timerRemaining = getTimerDurations().focus;
let timerTotal = getTimerDurations().focus;
let timerRunning = false;
let timerInterval = null;

function resetTodayPomodoroIfNewDay() {
  const today = todayStr();
  if (state.pomodoro.lastSessionDate !== today) {
    state.pomodoro.sessionsToday = 0;
    state.pomodoro.focusMinutesToday = 0;
    state.pomodoro.lastSessionDate = today;
    saveState();
  }
}

function setTimerMode(mode) {
  timerMode = mode;
  timerTotal = getTimerDurations()[mode];
  timerRemaining = timerTotal;
  timerRunning = false;
  clearInterval(timerInterval);
  $$('.mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  $('#timerStateLabel').textContent = mode === 'focus' ? 'Focus Session' : mode === 'short' ? 'Short Break' : 'Long Break';
  $('#startPauseBtn').textContent = 'Start';
  const nextLabel = mode === 'focus' ? 'Short Break' : 'Focus Session';
  $('#upNextNote').textContent = `After this session: ${nextLabel}`;
  updateTimerDisplay();
}

function updateTimerDisplay() {
  const m = Math.floor(timerRemaining / 60);
  const s = timerRemaining % 60;
  $('#timerDisplay').textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  const progressFrac = 1 - timerRemaining / timerTotal;
  const offset = RING_CIRCUMFERENCE * (1 - progressFrac);
  $('#ringProgress').style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
  $('#ringProgress').style.strokeDashoffset = `${offset}`;
}

function startPauseTimer() {
  if (timerRunning) {
    timerRunning = false;
    clearInterval(timerInterval);
    $('#startPauseBtn').textContent = 'Resume';
  } else {
    timerRunning = true;
    $('#startPauseBtn').textContent = 'Pause';
    timerInterval = setInterval(tickTimer, 1000);
  }
}

function tickTimer() {
  timerRemaining--;
  updateTimerDisplay();
  if (timerRemaining <= 0) {
    clearInterval(timerInterval);
    timerRunning = false;
    completeTimerSession();
  }
}

function resetTimer() {
  clearInterval(timerInterval);
  timerRunning = false;
  timerRemaining = timerTotal;
  $('#startPauseBtn').textContent = 'Start';
  updateTimerDisplay();
}

function skipTimer() {
  clearInterval(timerInterval);
  timerRunning = false;
  completeTimerSession(true);
}

function completeTimerSession(skipped = false) {
  resetTodayPomodoroIfNewDay();
  playAlarmSound();

  if (timerMode === 'focus') {
    const minutes = skipped ? Math.round((timerTotal - timerRemaining) / 60) : Math.round(timerTotal / 60);
    state.pomodoro.sessionsToday += 1;
    state.pomodoro.focusMinutesToday += minutes;
    state.pomodoro.totalFocusMinutes += minutes;
    state.totalSessionsAllTime = (state.totalSessionsAllTime || 0) + 1;
    recordHistoryToday({ focusMinutes: minutes, sessions: 1 });

    if (!skipped) {
      awardPoints(POINTS.pomodoroBonus, 'pomodoro');
      showToast('⏱️', 'Focus session complete!', `+${POINTS.pomodoroBonus} points`);
      fireConfetti(70);
    }
    registerActivityToday();
    updateChallengeProgress();
    checkAchievements();
    saveState();

    // Auto-suggest break
    const nextMode = state.pomodoro.sessionsToday % 4 === 0 ? 'long' : 'short';
    setTimerMode(nextMode);
  } else {
    showToast('☕', 'Break complete!', 'Ready for another focus session?');
    setTimerMode('focus');
  }

  updateAllStatDisplays();
  renderPomodoroStats();
}

$$('.mode-btn').forEach(btn => btn.addEventListener('click', () => setTimerMode(btn.dataset.mode)));
$('#startPauseBtn').addEventListener('click', startPauseTimer);
$('#resetTimerBtn').addEventListener('click', resetTimer);
$('#skipTimerBtn').addEventListener('click', skipTimer);

/* ---------- Custom Timer Duration Settings ---------- */
function openTimerSettings() {
  const s = state.pomodoroSettings || DEFAULT_TIMER_MINUTES;
  $('#settingFocusMin').value = s.focus;
  $('#settingShortMin').value = s.short;
  $('#settingLongMin').value = s.long;
  $('#timerSettingsOverlay').classList.add('open');
}
function closeTimerSettings() { $('#timerSettingsOverlay').classList.remove('open'); }

$('#editTimerBtn').addEventListener('click', openTimerSettings);
$('#closeTimerSettings').addEventListener('click', closeTimerSettings);
$('#timerSettingsOverlay').addEventListener('click', (e) => { if (e.target.id === 'timerSettingsOverlay') closeTimerSettings(); });

$('#resetTimerSettingsBtn').addEventListener('click', () => {
  $('#settingFocusMin').value = DEFAULT_TIMER_MINUTES.focus;
  $('#settingShortMin').value = DEFAULT_TIMER_MINUTES.short;
  $('#settingLongMin').value = DEFAULT_TIMER_MINUTES.long;
});

$('#timerSettingsForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const focus = clamp(parseInt($('#settingFocusMin').value, 10) || 25, 1, 180);
  const short = clamp(parseInt($('#settingShortMin').value, 10) || 5, 1, 60);
  const long = clamp(parseInt($('#settingLongMin').value, 10) || 15, 1, 90);

  state.pomodoroSettings = { focus, short, long };
  saveState();
  closeTimerSettings();
  showToast('⏱️', 'Timer durations updated', `Focus ${focus}m · Short ${short}m · Long ${long}m`);

  // If the timer isn't mid-countdown, refresh immediately to reflect new duration.
  // If a session is actively running, let it finish on the original duration to avoid
  // confusing jumps, but apply new durations starting next session.
  if (!timerRunning) {
    setTimerMode(timerMode);
  }
});

function renderPomodoroStats() {
  resetTodayPomodoroIfNewDay();
  $('#sessionCount').textContent = state.pomodoro.sessionsToday;
  $('#focusMinutesToday').textContent = state.pomodoro.focusMinutesToday;
  $('#focusHoursTotal').textContent = (state.pomodoro.totalFocusMinutes / 60).toFixed(1);
  $('#focusTodayMin').textContent = state.pomodoro.focusMinutesToday;
  $('#focusTotalHrs').textContent = (state.pomodoro.totalFocusMinutes / 60).toFixed(1);
}

/* ============================================================
   15. ALARMS & REMINDERS SYSTEM
   ============================================================ */
function requestNotificationPermission() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

function showReminderPopup(title, text) {
  $('#reminderPopupTitle').textContent = title;
  $('#reminderPopupText').textContent = text;
  $('#reminderPopup').hidden = false;
  playAlarmSound();
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification(title, { body: text, icon: '' }); } catch (e) {}
  }
  clearTimeout(showReminderPopup._t);
  showReminderPopup._t = setTimeout(() => { $('#reminderPopup').hidden = true; }, 8000);
}
$('#dismissReminderPopup').addEventListener('click', () => { $('#reminderPopup').hidden = true; });

function addAlarm(data) {
  state.alarms.push({ id: uid(), label: data.label, date: data.date, time: data.time, fired: false });
  saveState();
  renderReminders();
}
function deleteAlarm(id) {
  state.alarms = state.alarms.filter(a => a.id !== id);
  saveState();
  renderReminders();
}

function openAlarmModal() {
  $('#alarmForm').reset();
  $('#alarmDate').value = todayStr();
  $('#alarmModalOverlay').classList.add('open');
}
function closeAlarmModal() { $('#alarmModalOverlay').classList.remove('open'); }

$('#addAlarmBtn').addEventListener('click', openAlarmModal);
$('#closeAlarmModal').addEventListener('click', closeAlarmModal);
$('#cancelAlarmBtn').addEventListener('click', closeAlarmModal);
$('#alarmModalOverlay').addEventListener('click', (e) => { if (e.target.id === 'alarmModalOverlay') closeAlarmModal(); });
$('#alarmForm').addEventListener('submit', (e) => {
  e.preventDefault();
  addAlarm({ label: $('#alarmLabel').value.trim(), date: $('#alarmDate').value, time: $('#alarmTime').value });
  closeAlarmModal();
  showToast('⏰', 'Alarm set', $('#alarmLabel').value.trim());
});

function renderReminders() {
  const now = new Date();
  const items = [];

  state.alarms.forEach(a => {
    items.push({ kind: 'alarm', id: a.id, label: a.label, date: a.date, time: a.time, dt: new Date(`${a.date}T${a.time || '00:00'}`) });
  });
  state.tasks.filter(t => !t.completed && t.dueDate && t.dueTime && t.reminderEnabled).forEach(t => {
    items.push({ kind: 'task', id: t.id, label: t.title, date: t.dueDate, time: t.dueTime, dt: new Date(`${t.dueDate}T${t.dueTime}`) });
  });

  items.sort((a, b) => a.dt - b.dt);
  const upcoming = items.filter(i => i.dt >= new Date(now.getTime() - 60000));

  const el = $('#reminderList');
  const emptyEl = $('#reminderEmptyState');
  if (upcoming.length === 0) {
    el.innerHTML = '';
    emptyEl.hidden = false;
    return;
  }
  emptyEl.hidden = true;
  el.innerHTML = upcoming.map(item => {
    const d = parseISO(item.date);
    const monthShort = d.toLocaleDateString('en-US', { month: 'short' });
    return `
    <div class="reminder-card">
      <div class="reminder-time-badge"><span>${monthShort}</span><span>${d.getDate()}</span></div>
      <div class="reminder-info">
        <p>${escapeHtml(item.label)}</p>
        <span>${item.kind === 'alarm' ? '⏰ Alarm' : '📋 Task'} · ${friendlyDate(item.date)} at ${formatTime12(item.time)}</span>
      </div>
      ${item.kind === 'alarm' ? `<button data-id="${item.id}" aria-label="Delete alarm">✕</button>` : ''}
    </div>`;
  }).join('');
  el.querySelectorAll('button[data-id]').forEach(btn => btn.addEventListener('click', () => deleteAlarm(btn.dataset.id)));
}

function checkDueReminders() {
  const now = new Date();
  let changed = false;

  state.alarms.forEach(a => {
    if (a.fired) return;
    const dt = new Date(`${a.date}T${a.time || '00:00'}`);
    if (dt <= now && dt > new Date(now.getTime() - 90000)) {
      a.fired = true;
      changed = true;
      showReminderPopup('Alarm', a.label);
      showToast('⏰', 'Alarm', a.label);
    }
  });

  state.tasks.forEach(t => {
    if (t.completed || !t.reminderEnabled || t.reminderFired || !t.dueDate || !t.dueTime) return;
    const dt = new Date(`${t.dueDate}T${t.dueTime}`);
    if (dt <= now && dt > new Date(now.getTime() - 90000)) {
      t.reminderFired = true;
      changed = true;
      showReminderPopup('Task Reminder', t.title);
      showToast('📋', 'Task due now', t.title);
    }
  });

  if (changed) {
    saveState();
    renderReminders();
  }
}

/* ============================================================
   16. ANALYTICS — lightweight canvas charts (no external libs)
   ============================================================ */
function getLastNDaysHistory(n) {
  const days = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const iso = formatDateISO(d);
    const entry = state.history.find(h => h.date === iso) || { date: iso, completed: 0, points: 0, focusMinutes: 0, sessions: 0 };
    days.push({ ...entry, label: d.toLocaleDateString('en-US', { weekday: 'short' }) });
  }
  return days;
}

function getCssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function drawBarChart(canvas, data, valueKey, color) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.height;
  canvas.width = w * dpr; canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const max = Math.max(1, ...data.map(d => d[valueKey]));
  const padding = 28;
  const barAreaW = w - padding * 2;
  const barW = barAreaW / data.length * 0.5;
  const gap = barAreaW / data.length;
  const textColor = getCssVar('--text-muted') || '#8a86ab';

  data.forEach((d, i) => {
    const val = d[valueKey];
    const barH = (val / max) * (h - 50);
    const x = padding + i * gap + (gap - barW) / 2;
    const y = h - 28 - barH;

    const grad = ctx.createLinearGradient(0, y, 0, h - 28);
    grad.addColorStop(0, color[0]);
    grad.addColorStop(1, color[1]);
    ctx.fillStyle = grad;
    roundRectPath(ctx, x, y, barW, Math.max(barH, 3), 6);
    ctx.fill();

    ctx.fillStyle = textColor;
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(d.label, x + barW / 2, h - 10);
    if (val > 0) {
      ctx.fillStyle = getCssVar('--text-primary') || '#1e1b3a';
      ctx.font = '600 11px Inter, sans-serif';
      ctx.fillText(val, x + barW / 2, y - 6);
    }
  });
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawLineChart(canvas, data, valueKey, color) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.height;
  canvas.width = w * dpr; canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const max = Math.max(1, ...data.map(d => d[valueKey]));
  const padding = 28;
  const stepX = (w - padding * 2) / (data.length - 1 || 1);
  const textColor = getCssVar('--text-muted') || '#8a86ab';

  // gridline
  ctx.strokeStyle = 'rgba(124,92,255,0.08)';
  ctx.lineWidth = 1;
  for (let g = 0; g < 4; g++) {
    const gy = 20 + g * ((h - 50) / 3);
    ctx.beginPath(); ctx.moveTo(padding, gy); ctx.lineTo(w - padding, gy); ctx.stroke();
  }

  const points = data.map((d, i) => ({
    x: padding + i * stepX,
    y: 20 + (h - 50) * (1 - d[valueKey] / max),
    val: d[valueKey],
    label: d.label,
  }));

  // filled area
  const grad = ctx.createLinearGradient(0, 0, 0, h - 28);
  grad.addColorStop(0, color + '55');
  grad.addColorStop(1, color + '05');
  ctx.beginPath();
  ctx.moveTo(points[0].x, h - 28);
  points.forEach(p => ctx.lineTo(p.x, p.y));
  ctx.lineTo(points[points.length - 1].x, h - 28);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // line
  ctx.beginPath();
  points.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // dots + labels
  points.forEach(p => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = textColor;
    ctx.font = '10.5px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.label, p.x, h - 10);
  });
}

function drawDonutChart(canvas, segments) {
  const ctx = canvas.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.height;
  canvas.width = w * dpr; canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const cx = w / 2, cy = h / 2 - 8, radius = Math.min(w, h) / 2 - 30, innerRadius = radius * 0.62;
  let startAngle = -Math.PI / 2;

  segments.forEach(seg => {
    const angle = (seg.value / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, startAngle + angle);
    ctx.arc(cx, cy, innerRadius, startAngle + angle, startAngle, true);
    ctx.closePath();
    ctx.fillStyle = seg.color;
    ctx.fill();
    startAngle += angle;
  });

  ctx.fillStyle = getCssVar('--text-primary') || '#1e1b3a';
  ctx.font = '700 20px Sora, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${Math.round((segments[0].value / total) * 100) || 0}%`, cx, cy + 6);
  ctx.font = '11px Inter, sans-serif';
  ctx.fillStyle = getCssVar('--text-muted') || '#8a86ab';
  ctx.fillText('Done', cx, cy + 22);

  // legend
  let ly = h - 14;
  let lx = 14;
  ctx.textAlign = 'left';
  ctx.font = '11px Inter, sans-serif';
  segments.forEach(seg => {
    ctx.fillStyle = seg.color;
    ctx.fillRect(lx, ly - 8, 8, 8);
    ctx.fillStyle = getCssVar('--text-secondary') || '#5b5780';
    ctx.fillText(seg.name, lx + 12, ly);
    lx += ctx.measureText(seg.name).width + 36;
  });
}

function renderAnalytics() {
  const last7 = getLastNDaysHistory(7);
  const last30 = getLastNDaysHistory(30);

  // top stat cards
  const totalTasks = state.tasks.length;
  const completedTasks = state.tasks.filter(t => t.completed).length;
  const completionPct = totalTasks ? Math.round((completedTasks / totalTasks) * 100) : 0;
  $('#analyticsCompletionPct').textContent = `${completionPct}%`;

  const avgFocus = last7.reduce((s, d) => s + d.focusMinutes, 0) / 7;
  $('#analyticsAvgFocus').textContent = `${Math.round(avgFocus)}m`;

  const weekDone = last7.reduce((s, d) => s + d.completed, 0);
  $('#analyticsWeekDone').textContent = weekDone;
  $('#analyticsBestStreak').textContent = state.bestStreak;

  // charts
  drawBarChart($('#chartDaily'), last7, 'completed', [getCssVar('--purple-500') || '#7c5cff', getCssVar('--blue-500') || '#3b82f6']);

  const weeklyBuckets = [];
  for (let w = 3; w >= 0; w--) {
    const weekDays = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - (w * 7 + i) * 86400000);
      weekDays.push(formatDateISO(d));
    }
    const sum = weekDays.reduce((s, iso) => {
      const entry = state.history.find(h => h.date === iso);
      return s + (entry ? entry.completed : 0);
    }, 0);
    weeklyBuckets.push({ label: `Wk ${4 - w}`, completed: sum });
  }
  drawLineChart($('#chartWeekly'), weeklyBuckets, 'completed', getCssVar('--purple-500') || '#7c5cff');

  drawDonutChart($('#chartDonut'), [
    { name: 'Completed', value: completedTasks, color: getCssVar('--c-green') || '#10b981' },
    { name: 'Remaining', value: Math.max(totalTasks - completedTasks, 0), color: 'rgba(124,92,255,0.18)' },
  ]);

  drawLineChart($('#chartFocus'), last7, 'focusMinutes', getCssVar('--blue-500') || '#3b82f6');
}
window.addEventListener('resize', () => {
  if ($('#view-analytics').classList.contains('active')) renderAnalytics();
});

/* ============================================================
   17. CALENDAR VIEW
   ============================================================ */
let calViewDate = new Date();
let calSelectedDate = null;

function renderCalendar() {
  const head = $('#calGridHead');
  if (!head.dataset.built) {
    head.innerHTML = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => `<div class="cal-head-cell">${d}</div>`).join('');
    head.dataset.built = '1';
  }

  const year = calViewDate.getFullYear();
  const month = calViewDate.getMonth();
  $('#calMonthLabel').textContent = calViewDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const firstDay = new Date(year, month, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayIso = todayStr();

  const tasksByDate = {};
  state.tasks.forEach(t => {
    if (!t.dueDate) return;
    (tasksByDate[t.dueDate] = tasksByDate[t.dueDate] || []).push(t);
  });

  let cells = [];
  for (let i = 0; i < startOffset; i++) cells.push('<div class="cal-day muted"></div>');
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = formatDateISO(new Date(year, month, day));
    const hasTasks = tasksByDate[iso];
    const isToday = iso === todayIso;
    const isSelected = iso === calSelectedDate;
    cells.push(`
      <div class="cal-day ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}" data-date="${iso}">
        <span>${day}</span>
        ${hasTasks ? `<div class="cal-day-dots">${hasTasks.slice(0,3).map(() => '<span class="cal-dot"></span>').join('')}</div>` : ''}
      </div>`);
  }
  $('#calGridBody').innerHTML = cells.join('');

  $$('#calGridBody .cal-day[data-date]').forEach(cell => {
    cell.addEventListener('click', () => {
      calSelectedDate = cell.dataset.date;
      renderCalendar();
      showCalSelectedTasks(calSelectedDate, tasksByDate[calSelectedDate] || []);
    });
  });

  if (calSelectedDate) {
    showCalSelectedTasks(calSelectedDate, tasksByDate[calSelectedDate] || []);
  }
}

function showCalSelectedTasks(iso, tasks) {
  const panel = $('#calSelectedPanel');
  panel.hidden = false;
  $('#calSelectedDateLabel').textContent = parseISO(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const el = $('#calSelectedTasks');
  if (tasks.length === 0) {
    el.innerHTML = `<p class="muted-note">No tasks on this date.</p>`;
    return;
  }
  el.innerHTML = tasks.map(taskCardHTML).join('');
  attachTaskListEvents(el);
}

$('#calPrev').addEventListener('click', () => { calViewDate.setMonth(calViewDate.getMonth() - 1); renderCalendar(); });
$('#calNext').addEventListener('click', () => { calViewDate.setMonth(calViewDate.getMonth() + 1); renderCalendar(); });

/* ============================================================
   18. ACHIEVEMENTS RENDER
   ============================================================ */
function renderAchievements() {
  $('#badgeGrid').innerHTML = BADGES.map(b => {
    const unlocked = !!state.achievements[b.id];
    return `
    <div class="badge-card ${unlocked ? '' : 'locked'}">
      <div class="badge-icon-ring">${b.icon}</div>
      <span class="badge-name">${b.name}</span>
      <span class="badge-desc">${b.desc}</span>
      ${unlocked ? '<span class="badge-status">✓ Unlocked</span>' : '<span class="badge-status" style="color:var(--text-muted);">Locked</span>'}
    </div>`;
  }).join('');
}

/* ============================================================
   19. MOTIVATION SYSTEM
   ============================================================ */
const QUOTES = [
  "Small progress is still progress.",
  "Focus on consistency, not perfection.",
  "Done is better than perfect.",
  "One task at a time builds momentum.",
  "Discipline is choosing what you want most over what you want now.",
  "Your future is built by what you do today.",
  "Progress, not perfection, is the goal.",
  "A little each day adds up to a lot.",
  "Start where you are. Use what you have.",
  "The secret of getting ahead is getting started.",
];
function setDailyQuote() {
  const dayIndex = new Date().getDate() + new Date().getMonth();
  $('#todayQuote').textContent = `"${QUOTES[dayIndex % QUOTES.length]}"`;
}

/* ============================================================
   20. STAT DISPLAY ORCHESTRATION
   ============================================================ */
function computeProductivityScore() {
  const total = state.tasks.length;
  const completed = state.tasks.filter(t => t.completed).length;
  const overdue = state.tasks.filter(t => getTaskCategory(t) === 'overdue').length;
  if (total === 0) return 0;
  const base = (completed / total) * 100;
  const penalty = Math.min(overdue * 4, 30);
  return clamp(Math.round(base - penalty), 0, 100);
}

function updateAllStatDisplays() {
  const total = state.tasks.length;
  const completed = state.tasks.filter(t => t.completed).length;
  const overdue = state.tasks.filter(t => getTaskCategory(t) === 'overdue').length;
  const pending = state.tasks.filter(t => getTaskCategory(t) === 'pending').length;
  const score = computeProductivityScore();
  const levelInfo = getLevelInfo(state.points);

  $('#statTotal').textContent = total;
  $('#statCompleted').textContent = completed;
  $('#statPending').textContent = pending;
  $('#statOverdue').textContent = overdue;
  $('#statPoints').textContent = state.points;
  $('#statScore').textContent = `${score}%`;
  $('#statLevel').textContent = state.level;
  $('#statStreak').textContent = state.streak;

  $('#pointsCount').textContent = state.points;
  $('#streakCount').textContent = state.streak;

  // level progress bar
  const span = levelInfo.max === Infinity ? (state.points - levelInfo.min) + 1 : (levelInfo.max - levelInfo.min + 1);
  const progressInLevel = state.points - levelInfo.min;
  const pct = levelInfo.max === Infinity ? 100 : clamp((progressInLevel / span) * 100, 0, 100);

  $('#levelMiniName').textContent = levelInfo.name;
  $('#levelMiniNum').textContent = `Lv.${levelInfo.num}`;
  $('#levelMiniBar').style.width = `${pct}%`;
  $('#levelBarLg').style.width = `${pct}%`;
  $('#levelTagName').textContent = levelInfo.name;

  const nextLevel = LEVELS.find(l => l.num === levelInfo.num + 1);
  if (nextLevel) {
    $('#levelProgressText').textContent = `${state.points} / ${nextLevel.min - 1} XP`;
    $('#levelNextNote').textContent = `${nextLevel.min - state.points} points to ${nextLevel.name}`;
  } else {
    $('#levelProgressText').textContent = `${state.points} XP · Max Level`;
    $('#levelNextNote').textContent = `You've reached the highest level — Productivity Legend!`;
  }

  // daily challenge box
  ensureDailyChallenge();
  updateChallengeProgress();
  const ch = state.dailyChallenge;
  $('#challengeText').textContent = ch.completed ? `✓ ${ch.text}` : ch.text;
  $('#challengeReward').textContent = ch.completed ? 'Done!' : `+${ch.reward}`;
  $('#challengeBar').style.width = `${clamp((ch.progress / ch.target) * 100, 0, 100)}%`;

  // welcome heading with time-of-day
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  $('#welcomeHeading').textContent = `${greeting} 👋`;
}

function renderEverything() {
  updateAllStatDisplays();
  renderTaskListFull();
  renderRecentTasks();
  renderPomodoroStats();
  renderReminders();
  if ($('#view-analytics').classList.contains('active')) renderAnalytics();
  if ($('#view-calendar').classList.contains('active')) renderCalendar();
  if ($('#view-achievements').classList.contains('active')) renderAchievements();
}

/* ============================================================
   21. EXPORT PRODUCTIVITY REPORT
   ============================================================ */
function exportReport() {
  const completed = state.tasks.filter(t => t.completed);
  const pending = state.tasks.filter(t => getTaskCategory(t) === 'pending');
  const overdue = state.tasks.filter(t => getTaskCategory(t) === 'overdue');
  const levelInfo = getLevelInfo(state.points);
  const lines = [];

  lines.push('SMART PRODUCTIVITY HUB — REPORT');
  lines.push(`Generated: ${new Date().toLocaleString()}`);
  lines.push('='.repeat(50));
  lines.push('');
  lines.push('SUMMARY');
  lines.push(`Total Tasks: ${state.tasks.length}`);
  lines.push(`Completed: ${completed.length}`);
  lines.push(`Pending: ${pending.length}`);
  lines.push(`Overdue: ${overdue.length}`);
  lines.push(`Productivity Score: ${computeProductivityScore()}%`);
  lines.push(`Reward Points: ${state.points}`);
  lines.push(`Level: ${levelInfo.num} — ${levelInfo.name}`);
  lines.push(`Current Streak: ${state.streak} days`);
  lines.push(`Best Streak: ${state.bestStreak} days`);
  lines.push(`Total Focus Hours: ${(state.pomodoro.totalFocusMinutes / 60).toFixed(1)}`);
  lines.push(`Total Pomodoro Sessions: ${state.totalSessionsAllTime || 0}`);
  lines.push('');
  lines.push('ACHIEVEMENTS UNLOCKED');
  BADGES.forEach(b => { if (state.achievements[b.id]) lines.push(`✓ ${b.name}`); });
  lines.push('');
  lines.push('COMPLETED TASKS');
  completed.forEach(t => lines.push(`[x] ${t.title} (${t.priority}) — completed ${new Date(t.completedAt).toLocaleDateString()}`));
  lines.push('');
  lines.push('PENDING TASKS');
  pending.forEach(t => lines.push(`[ ] ${t.title} (${t.priority})${t.dueDate ? ' — due ' + t.dueDate : ''}`));
  lines.push('');
  lines.push('OVERDUE TASKS');
  overdue.forEach(t => lines.push(`[!] ${t.title} (${t.priority}) — was due ${t.dueDate}`));

  const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `productivity-report-${todayStr()}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('📤', 'Report exported', 'Saved to your downloads');
}
$('#exportBtn').addEventListener('click', exportReport);

/* ============================================================
   22. APP INITIALIZATION
   ============================================================ */
function init() {
  initTheme();
  setDailyQuote();
  resetTodayPomodoroIfNewDay();
  ensureDailyChallenge();
  setTimerMode('focus');

  // recover any tasks whose category changed (overdue) and refresh challenge progress
  renderEverything();
  renderAchievements();

  requestNotificationPermission();

  // periodic background checks
  setInterval(checkDueReminders, 15000);
  setInterval(() => {
    // keep overdue/pending counts fresh even without user interaction
    updateAllStatDisplays();
    if ($('#view-tasks').classList.contains('active')) renderTaskListFull();
    if ($('#view-reminders').classList.contains('active')) renderReminders();
  }, 30000);

  checkDueReminders();
}

document.addEventListener('DOMContentLoaded', init);
if (document.readyState !== 'loading') init();

})();
