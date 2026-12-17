function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, s => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[s]));
}

function renderKV(obj) {
  if (!obj) return '<p>No data</p>';
  const rows = Object.entries(obj).map(([k, v]) =>
    `<div>${esc(k)}</div><div>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</div>`
  ).join('');
  return `<div class="kv">${rows}</div>`;
}

function renderTrackResult(data, target) {
  if (!data) { target.innerHTML = '<p class="msg error">Parcel not found</p>'; return; }
  const events = Array.isArray(data.events) ? data.events : [];
  let html = `<h3>Parcel Details</h3>${renderKV(data.parcel)}`;
  html += `<h3 style="margin-top:18px;">Tracking Timeline (${events.length} events)</h3>`;
  if (!events.length) html += '<p>No tracking events recorded.</p>';
  else {
    html += events.map(ev => `<div class="card" style="padding:12px;margin-bottom:10px;">${renderKV(ev)}</div>`).join('');
  }
  target.innerHTML = html;
}

async function fetchTrack(tracking, target) {
  target.innerHTML = 'Searching...';
  try {
    const res = await fetch('/api/public/track/' + encodeURIComponent(tracking));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Parcel not found');
    renderTrackResult(data, target);
  } catch (e) {
    target.innerHTML = `<p class="msg error">${esc(e.message)}</p>`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const quickForm = document.getElementById('quick-track-form');
  if (quickForm) {
    quickForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('quick-track-input').value.trim();
      if (val) fetchTrack(val, document.getElementById('quick-track-result'));
    });
  }

  const trackForm = document.getElementById('track-form');
  if (trackForm) {
    trackForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('track-input').value.trim();
      if (val) fetchTrack(val, document.getElementById('track-result'));
    });
  }

  const dir = document.getElementById('directory-result');
  if (dir) {
    fetch('/api/public/directory')
      .then(r => r.json())
      .then(rows => {
        if (!Array.isArray(rows) || !rows.length) {
          dir.innerHTML = '<p>No operators found.</p>';
          return;
        }
        const cols = Object.keys(rows[0]).filter(c => !c.startsWith('_row_id')).slice(0, 7);
        const head = cols.map(c => `<th>${esc(c)}</th>`).join('');
        const body = rows.map(r => `<tr>${cols.map(c => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('');
        dir.innerHTML = `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
      })
      .catch(e => { dir.innerHTML = `<p class="msg error">${esc(e.message)}</p>`; });
  }
});
