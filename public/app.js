const instructionInput = document.getElementById('instruction');
const sendButton = document.getElementById('send');
const pauseButton = document.getElementById('pause');
const resumeButton = document.getElementById('resume');
const resetButton = document.getElementById('reset');
const statusEl = document.getElementById('agent-state');
const pendingEl = document.getElementById('pending-count');
const planEl = document.getElementById('last-plan');
const errorEl = document.getElementById('error-log');
const timelineEl = document.getElementById('timeline');

const timeline = [];

function appendTimeline(entry) {
  timeline.unshift({ ...entry, timestamp: new Date().toLocaleTimeString() });
  if (timeline.length > 50) {
    timeline.pop();
  }
  renderTimeline();
}

function renderTimeline() {
  timelineEl.innerHTML = '';
  for (const item of timeline) {
    const li = document.createElement('li');
    const timeSpan = document.createElement('span');
    timeSpan.className = 'timestamp';
    timeSpan.textContent = item.timestamp;
    const messageSpan = document.createElement('span');
    messageSpan.className = 'message';
    messageSpan.textContent = item.message;
    li.appendChild(timeSpan);
    li.appendChild(messageSpan);
    timelineEl.appendChild(li);
  }
}

function renderStatus(status) {
  const pendingCount = Array.isArray(status.pendingActions) ? status.pendingActions.length : 0;
  statusEl.textContent = status.paused ? 'paused' : status.running ? 'running' : 'idle';
  pendingEl.textContent = pendingCount;
  planEl.textContent = status.lastPlan ? JSON.stringify(status.lastPlan, null, 2) : '';
  errorEl.textContent = status.error || '';
  resumeButton.disabled = !status.paused;
  pauseButton.disabled = status.paused;
}

async function fetchStatus() {
  try {
    const res = await fetch('/api/status');
    if (!res.ok) {
      throw new Error('Failed to load status');
    }
    const status = await res.json();
    renderStatus(status);
  } catch (error) {
    errorEl.textContent = error.message;
  }
}

async function postJson(path, payload) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : '{}',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(data.error || 'Request failed');
  }
  return res.json();
}

sendButton.addEventListener('click', async () => {
  const instruction = instructionInput.value.trim();
  if (!instruction) {
    instructionInput.focus();
    return;
  }
  sendButton.disabled = true;
  appendTimeline({ message: `User: ${instruction}` });
  try {
    const response = await postJson('/api/instructions', { message: instruction });
    appendTimeline({ message: `Agent planned ${response.plan.actions.length} actions.` });
    renderStatus(response.status);
    instructionInput.value = '';
  } catch (error) {
    errorEl.textContent = error.message;
    appendTimeline({ message: `Error: ${error.message}` });
  } finally {
    sendButton.disabled = false;
  }
});

pauseButton.addEventListener('click', async () => {
  try {
    const status = await postJson('/api/pause');
    appendTimeline({ message: 'Agent paused. Manual control restored.' });
    renderStatus(status);
  } catch (error) {
    errorEl.textContent = error.message;
  }
});

resumeButton.addEventListener('click', async () => {
  try {
    const status = await postJson('/api/resume');
    appendTimeline({ message: 'Agent resumed.' });
    renderStatus(status);
  } catch (error) {
    errorEl.textContent = error.message;
  }
});

resetButton.addEventListener('click', async () => {
  try {
    const status = await postJson('/api/reset');
    appendTimeline({ message: 'Session reset.' });
    renderStatus(status);
  } catch (error) {
    errorEl.textContent = error.message;
  }
});

instructionInput.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    sendButton.click();
  }
});

setInterval(fetchStatus, 3000);
fetchStatus();
appendTimeline({ message: 'Interface ready.' });
