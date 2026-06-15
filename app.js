(function () {
  'use strict';

  var STORAGE_KEY = 'wtrim_state';
  var SETTINGS_KEY = 'wtrim_settings';
  var PENDING_KEY = 'wtrim_pending';

  var STATE = { NOT_STARTED: 'not_started', WORKING: 'working', ON_BREAK: 'on_break', ENDED: 'ended' };

  var timerState = {
    state: STATE.NOT_STARTED,
    dayStartTime: null,
    segmentStartTime: null,
    accumulatedWork: 0,
    accumulatedBreak: 0
  };

  var settings = { appsScriptUrl: '' };
  var pendingPayload = null;
  var timerInterval = null;
  var currentPeriod = 7;
  var chartInstance = null;

  function el(id) { return document.getElementById(id); }
  function show(id) { var e = el(id); if (e) e.classList.remove('hidden'); }
  function hide(id) { var e = el(id); if (e) e.classList.add('hidden'); }
  function qsa(sel) { return document.querySelectorAll(sel); }

  function loadSettings() {
    var raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      try { var p = JSON.parse(raw); if (p.appsScriptUrl) settings.appsScriptUrl = p.appsScriptUrl; } catch (e) {}
    }
  }

  function saveSettingsToStorage() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
  }

  function loadState() {
    var raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        var p = JSON.parse(raw);
        if (p && typeof p.state === 'string') {
          timerState.state = p.state;
          timerState.dayStartTime = p.dayStartTime || null;
          timerState.segmentStartTime = p.segmentStartTime || null;
          timerState.accumulatedWork = typeof p.accumulatedWork === 'number' ? p.accumulatedWork : 0;
          timerState.accumulatedBreak = typeof p.accumulatedBreak === 'number' ? p.accumulatedBreak : 0;
        }
      } catch (e) {}
    }

    pendingPayload = null;
    var raw2 = localStorage.getItem(PENDING_KEY);
    if (raw2) {
      try { pendingPayload = JSON.parse(raw2); } catch (e) {}
    }
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(timerState)); } catch (e) {}
  }

  function savePending() {
    try {
      if (pendingPayload) {
        localStorage.setItem(PENDING_KEY, JSON.stringify(pendingPayload));
      } else {
        localStorage.removeItem(PENDING_KEY);
      }
    } catch (e) {}
  }

  function clearAllLocal() {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(PENDING_KEY);
    timerState = { state: STATE.NOT_STARTED, dayStartTime: null, segmentStartTime: null, accumulatedWork: 0, accumulatedBreak: 0 };
    pendingPayload = null;
    stopTimerInterval();
    updateUI();
    toast('Local data cleared', 'info');
  }

  function elapsedSince(iso) {
    if (!iso) return 0;
    return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  }

  function currentWorkSeconds() {
    var base = timerState.accumulatedWork;
    if (timerState.state === STATE.WORKING && timerState.segmentStartTime) {
      base += elapsedSince(timerState.segmentStartTime);
    }
    return base;
  }

  function currentBreakSeconds() {
    var base = timerState.accumulatedBreak;
    if (timerState.state === STATE.ON_BREAK && timerState.segmentStartTime) {
      base += elapsedSince(timerState.segmentStartTime);
    }
    return base;
  }

  function fmtDuration(s) {
    if (s < 0) s = 0;
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
  }

  function fmtTime(iso) {
    if (!iso) return '--:--:--';
    return new Date(iso).toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function fmtHoursMinutes(s) {
    if (s < 0) s = 0;
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    return h + 'h ' + m + 'm';
  }

  function startTimerInterval() {
    stopTimerInterval();
    updateTimerDisplays();
    timerInterval = setInterval(updateTimerDisplays, 1000);
  }

  function stopTimerInterval() {
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  }

  function updateTimerDisplays() {
    var workEl = el('work-timer');
    var breakEl = el('break-timer');
    if (workEl) workEl.textContent = fmtDuration(currentWorkSeconds());
    if (breakEl) breakEl.textContent = fmtDuration(currentBreakSeconds());

    if (timerState.state === STATE.WORKING) {
      if (workEl) { workEl.classList.remove('timer-glow-amber'); workEl.classList.add('timer-glow'); }
    } else if (timerState.state === STATE.ON_BREAK) {
      if (workEl) { workEl.classList.remove('timer-glow'); workEl.classList.add('timer-glow-amber'); }
    } else {
      if (workEl) { workEl.classList.remove('timer-glow', 'timer-glow-amber'); }
    }
  }

  function updateUI() {
    var btnStart = el('btn-start-day');
    var btnBreak = el('btn-take-break');
    var btnResume = el('btn-resume-work');
    var btnEnd = el('btn-end-day');
    var btnNew = el('btn-start-new');
    var statusDot = el('status-dot');
    var statusLabel = el('status-label');
    var dayStartDisplay = el('day-start-display');
    var dayStartTime = el('day-start-time');
    var breakContainer = el('break-timer-container');
    var summary = el('day-summary');
    var summaryWork = el('summary-work');
    var summaryBreak = el('summary-break');
    var syncBanner = el('sync-error-banner');

    [btnStart, btnBreak, btnResume, btnEnd, btnNew].forEach(function (b) { if (b) b.classList.add('hidden'); });
    if (breakContainer) breakContainer.classList.add('hidden');
    if (summary) summary.classList.add('hidden');
    if (syncBanner) syncBanner.classList.add('hidden');
    if (dayStartDisplay) dayStartDisplay.classList.add('hidden');

    if (dayStartTime) dayStartTime.textContent = fmtTime(timerState.dayStartTime);

    var s = timerState.state;

    if (s === STATE.NOT_STARTED) {
      statusDot.className = 'w-2.5 h-2.5 rounded-full bg-gray-600';
      statusLabel.textContent = 'Not Started';
      statusLabel.className = 'text-sm font-medium text-gray-500';
      if (btnStart) btnStart.classList.remove('hidden');
      if (el('work-timer')) el('work-timer').textContent = '00:00:00';
      if (el('break-timer')) el('break-timer').textContent = '00:00:00';
      if (pendingPayload) {
        if (btnStart) btnStart.classList.add('hidden');
        if (btnNew) btnNew.classList.remove('hidden');
        if (summary) summary.classList.remove('hidden');
        if (summaryWork) summaryWork.textContent = fmtHoursMinutes((pendingPayload.totalWorkMinutes || 0) * 60);
        if (summaryBreak) summaryBreak.textContent = fmtHoursMinutes((pendingPayload.totalBreakMinutes || 0) * 60);
        if (syncBanner) syncBanner.classList.remove('hidden');
      }
    }

    if (s === STATE.WORKING) {
      statusDot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 pulse-dot';
      statusLabel.textContent = 'Working';
      statusLabel.className = 'text-sm font-medium text-emerald-400';
      if (dayStartDisplay) dayStartDisplay.classList.remove('hidden');
      if (btnBreak) btnBreak.classList.remove('hidden');
      if (btnEnd) btnEnd.classList.remove('hidden');
    }

    if (s === STATE.ON_BREAK) {
      statusDot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 pulse-dot';
      statusLabel.textContent = 'On Break';
      statusLabel.className = 'text-sm font-medium text-amber-400';
      if (dayStartDisplay) dayStartDisplay.classList.remove('hidden');
      if (breakContainer) breakContainer.classList.remove('hidden');
      if (btnResume) btnResume.classList.remove('hidden');
      if (btnEnd) btnEnd.classList.remove('hidden');
    }

    if (s === STATE.ENDED) {
      statusDot.className = 'w-2.5 h-2.5 rounded-full bg-blue-400';
      statusLabel.textContent = 'Day Complete';
      statusLabel.className = 'text-sm font-medium text-blue-400';
      if (dayStartDisplay) dayStartDisplay.classList.remove('hidden');
      if (summary) summary.classList.remove('hidden');
      if (summaryWork) summaryWork.textContent = fmtHoursMinutes(currentWorkSeconds());
      if (summaryBreak) summaryBreak.textContent = fmtHoursMinutes(currentBreakSeconds());
      if (btnNew) btnNew.classList.remove('hidden');
      if (pendingPayload && syncBanner) syncBanner.classList.remove('hidden');
    }

    updateTimerDisplays();
  }

  window.startDay = function () {
    var now = new Date().toISOString();
    timerState.state = STATE.WORKING;
    timerState.dayStartTime = now;
    timerState.segmentStartTime = now;
    timerState.accumulatedWork = 0;
    timerState.accumulatedBreak = 0;
    saveState();
    updateUI();
    startTimerInterval();
  };

  window.takeBreak = function () {
    if (timerState.state !== STATE.WORKING) return;
    timerState.accumulatedWork += elapsedSince(timerState.segmentStartTime);
    timerState.segmentStartTime = new Date().toISOString();
    timerState.state = STATE.ON_BREAK;
    saveState();
    updateUI();
    startTimerInterval();
  };

  window.resumeWork = function () {
    if (timerState.state !== STATE.ON_BREAK) return;
    timerState.accumulatedBreak += elapsedSince(timerState.segmentStartTime);
    timerState.segmentStartTime = new Date().toISOString();
    timerState.state = STATE.WORKING;
    saveState();
    updateUI();
    startTimerInterval();
  };

  window.endDay = function () {
    if (timerState.state !== STATE.WORKING && timerState.state !== STATE.ON_BREAK) return;

    if (timerState.state === STATE.WORKING) {
      timerState.accumulatedWork += elapsedSince(timerState.segmentStartTime);
    } else if (timerState.state === STATE.ON_BREAK) {
      timerState.accumulatedBreak += elapsedSince(timerState.segmentStartTime);
    }

    timerState.state = STATE.ENDED;
    timerState.segmentStartTime = null;
    saveState();
    stopTimerInterval();

    pendingPayload = buildPayload();
    savePending();
    updateUI();
    syncToSheets();
  };

  window.resetDay = function () {
    timerState.state = STATE.NOT_STARTED;
    timerState.dayStartTime = null;
    timerState.segmentStartTime = null;
    timerState.accumulatedWork = 0;
    timerState.accumulatedBreak = 0;
    pendingPayload = null;
    savePending();
    saveState();
    stopTimerInterval();
    updateUI();
  };

  function buildPayload() {
    return {
      date: timerState.dayStartTime ? new Date(timerState.dayStartTime).toISOString().split('T')[0] : new Date().toISOString().split('T')[0],
      timeStarted: fmtTime(timerState.dayStartTime),
      timeEnded: fmtTime(new Date().toISOString()),
      totalWorkMinutes: Math.round(currentWorkSeconds() / 60),
      totalBreakMinutes: Math.round(currentBreakSeconds() / 60)
    };
  }

  window.retrySync = function () {
    if (!pendingPayload) return;
    syncToSheets();
  };

  function syncToSheets() {
    var url = settings.appsScriptUrl;
    if (!url) {
      toast('No Google Apps Script URL configured. Open Settings to add one.', 'warning');
      return;
    }
    if (!pendingPayload) return;

    el('sync-error-banner').classList.add('hidden');

    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(pendingPayload)
    })
      .then(function (r) { return r.json(); })
      .then(function (json) {
        if (json && json.success) {
          pendingPayload = null;
          savePending();
          updateUI();
          toast('Day saved successfully', 'success');
        } else {
          updateUI();
          toast('Server error: ' + ((json && json.error) || 'Unknown'), 'error');
        }
      })
      .catch(function () {
        updateUI();
        toast('Failed to save. Check your connection and URL.', 'error');
      });
  }

  function doGetRequest(limit) {
    var base = settings.appsScriptUrl;
    var sep = base.indexOf('?') === -1 ? '?' : '&';
    return fetch(base + sep + 'limit=' + limit, { method: 'GET' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      });
  }

  function processAnalyticsData(raw, days) {
    if (!raw || !raw.data || !Array.isArray(raw.data)) return [];

    var cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    cutoff.setHours(0, 0, 0, 0);

    var map = {};
    raw.data.forEach(function (row) {
      var d = row[0];
      var workMin = Number(row[3]) || 0;
      var breakMin = Number(row[4]) || 0;
      if (!d) return;
      var dateKey = typeof d === 'string' ? d.split('T')[0] : new Date(d).toISOString().split('T')[0];
      if (new Date(dateKey) < cutoff) return;
      if (!map[dateKey]) map[dateKey] = { work: 0, break: 0 };
      map[dateKey].work += workMin;
      map[dateKey].break += breakMin;
    });

    return Object.entries(map)
      .map(function (e) { return { date: e[0], workHours: +(e[1].work / 60).toFixed(1), breakHours: +(e[1].break / 60).toFixed(1) }; })
      .sort(function (a, b) { return a.date.localeCompare(b.date); });
  }

  function renderChart(data) {
    var canvas = el('analytics-chart');
    var ctx = canvas.getContext('2d');

    if (chartInstance) { chartInstance.destroy(); chartInstance = null; }

    if (!data || data.length === 0) {
      hide('analytics-chart');
      show('chart-empty');
      hide('chart-spinner');
      return;
    }

    show('analytics-chart');
    hide('chart-empty');
    hide('chart-spinner');

    var labels = data.map(function (d) { return d.date; });

    chartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          {
            label: 'Work Hours',
            data: data.map(function (d) { return d.workHours; }),
            backgroundColor: 'rgba(6, 182, 212, 0.65)',
            borderColor: 'rgba(6, 182, 212, 0.9)',
            borderWidth: 1,
            borderRadius: 6,
            borderSkipped: false
          },
          {
            label: 'Break Hours',
            data: data.map(function (d) { return d.breakHours; }),
            backgroundColor: 'rgba(139, 92, 246, 0.5)',
            borderColor: 'rgba(139, 92, 246, 0.8)',
            borderWidth: 1,
            borderRadius: 6,
            borderSkipped: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            labels: { color: 'rgba(255,255,255,0.6)', usePointStyle: true, pointStyleWidth: 8, padding: 20, font: { size: 12 } }
          },
          tooltip: {
            backgroundColor: 'rgba(15,18,25,0.95)',
            titleColor: '#fff',
            bodyColor: 'rgba(255,255,255,0.8)',
            borderColor: 'rgba(255,255,255,0.1)',
            borderWidth: 1,
            cornerRadius: 8,
            padding: 12
          }
        },
        scales: {
          x: {
            ticks: { color: 'rgba(255,255,255,0.4)', font: { size: 11 }, maxRotation: 45, minRotation: 45 },
            grid: { color: 'rgba(255,255,255,0.04)' },
            border: { color: 'rgba(255,255,255,0.08)' }
          },
          y: {
            beginAtZero: true,
            ticks: { color: 'rgba(255,255,255,0.4)', font: { size: 11 }, callback: function (v) { return v + 'h'; } },
            grid: { color: 'rgba(255,255,255,0.04)' },
            border: { color: 'rgba(255,255,255,0.08)' },
            title: { display: true, text: 'Hours', color: 'rgba(255,255,255,0.4)' }
          }
        }
      }
    });

    var totalWork = data.reduce(function (s, d) { return s + d.workHours; }, 0);
    var totalBreak = data.reduce(function (s, d) { return s + d.breakHours; }, 0);
    var n = data.filter(function (d) { return d.workHours > 0 || d.breakHours > 0; }).length || 1;

    el('avg-work').textContent = (totalWork / n).toFixed(1) + 'h';
    el('avg-break').textContent = (totalBreak / n).toFixed(1) + 'h';
  }

  function loadAnalytics() {
    if (!settings.appsScriptUrl) {
      show('analytics-no-url');
      hide('analytics-content');
      return;
    }
    hide('analytics-no-url');
    show('analytics-content');
    hide('analytics-chart');
    hide('chart-empty');
    show('chart-spinner');

    doGetRequest(Math.max(currentPeriod, 30))
      .then(function (raw) {
        var processed = processAnalyticsData(raw, currentPeriod);
        renderChart(processed);
      })
      .catch(function () {
        hide('chart-spinner');
        show('chart-empty');
        toast('Failed to load analytics data.', 'error');
      });
  }

  window.setAnalyticsPeriod = function (days) {
    currentPeriod = days;
    qsa('.period-btn').forEach(function (b) {
      b.classList.remove('bg-brand-500/15', 'text-brand-400');
      b.classList.add('text-gray-500');
    });
    var active = document.querySelector('.period-btn[data-period="' + days + '"]');
    if (active) { active.classList.add('bg-brand-500/15', 'text-brand-400'); active.classList.remove('text-gray-500'); }
    loadAnalytics();
  };

  window.switchTab = function (tab) {
    var timerTab = el('tab-timer');
    var analyticsTab = el('tab-analytics');
    var timerView = el('view-timer');
    var analyticsView = el('view-analytics');

    if (tab === 'timer') {
      timerTab.classList.add('tab-active', 'text-white');
      timerTab.classList.remove('text-gray-500');
      analyticsTab.classList.remove('tab-active', 'text-white');
      analyticsTab.classList.add('text-gray-500');
      timerView.classList.remove('hidden');
      analyticsView.classList.add('hidden');
    } else {
      analyticsTab.classList.add('tab-active', 'text-white');
      analyticsTab.classList.remove('text-gray-500');
      timerTab.classList.remove('tab-active', 'text-white');
      timerTab.classList.add('text-gray-500');
      analyticsView.classList.remove('hidden');
      timerView.classList.add('hidden');
      loadAnalytics();
    }
  };

  window.toggleSettings = function () {
    var modal = el('settings-modal');
    var backdrop = el('settings-backdrop');
    var isHidden = modal.classList.contains('hidden');
    if (isHidden) {
      el('apps-script-url-input').value = settings.appsScriptUrl;
      modal.classList.remove('hidden');
      backdrop.classList.remove('hidden');
    } else {
      modal.classList.add('hidden');
      backdrop.classList.add('hidden');
    }
  };

  window.saveSettings = function () {
    var input = el('apps-script-url-input');
    settings.appsScriptUrl = (input.value || '').trim();
    saveSettingsToStorage();
    toggleSettings();
    toast('Settings saved', 'success');
  };

  window.clearAllData = function () {
    if (confirm('Clear all local timer data and pending sync? This cannot be undone.')) {
      clearAllLocal();
    }
  };

  function toast(message, type) {
    var container = el('toast-container');
    var colors = {
      success: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
      error: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
      warning: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
      info: 'border-brand-500/30 bg-brand-500/10 text-brand-300'
    };
    var cls = colors[type] || colors.info;
    var div = document.createElement('div');
    div.className = 'pointer-events-auto glass-subtle border px-4 py-3 rounded-xl text-sm font-medium animate-slide-down max-w-xs ' + cls;
    div.textContent = message;
    container.appendChild(div);
    setTimeout(function () {
      div.style.opacity = '0';
      div.style.transition = 'opacity 0.3s ease';
      setTimeout(function () { if (div.parentNode) div.parentNode.removeChild(div); }, 300);
    }, 3500);
  }

  function init() {
    loadSettings();
    loadState();

    if (timerState.state === STATE.WORKING || timerState.state === STATE.ON_BREAK) {
      startTimerInterval();
    }

    updateUI();

    if (el('apps-script-url-input')) {
      el('apps-script-url-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') saveSettings();
      });
    }

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var modal = el('settings-modal');
        if (modal && !modal.classList.contains('hidden')) toggleSettings();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
