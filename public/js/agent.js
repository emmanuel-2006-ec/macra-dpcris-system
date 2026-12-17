const QUEUE_KEY = 'dpcris_offline_queue_v1';

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, s => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[s]));
}

function getQueue() {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch { return []; }
}

function saveQueue(q) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  renderQueue();
}

function updateOnlineBadge() {
  const el = document.getElementById('net-status');
  if (!el) return;
  if (navigator.onLine) {
    el.textContent = 'ONLINE — Ready to sync';
    el.style.background = '#dcfce7';
    el.style.color = '#166534';
  } else {
    el.textContent = 'OFFLINE — Saves locally to queue';
    el.style.background = '#fee2e2';
    el.style.color = '#991b1b';
  }
}

function renderQueue() {
  const q = getQueue();
  const badge = document.getElementById('pending-count');
  if (badge) badge.textContent = q.length;
  const box = document.getElementById('queue-list');
  if (!box) return;
  if (!q.length) {
    box.innerHTML = '<p>No pending offline records.</p>';
    return;
  }
  box.innerHTML = q.map((item, idx) => `
    <div class="card" style="padding:12px;margin-bottom:10px;">
      <strong>#${idx + 1} • ${esc(item.parcel_id)}</strong> — ${esc(item.status)}
      <div style="font-size:12px;color:#475569;">
        Event ID: ${esc(item.client_event_id)}<br/>
        Occurred: ${esc(item.occurred_at)} • Location: ${esc(item.location)}<br/>
        GPS: ${item.lat ? `${item.lat}, ${item.lng}` : 'N/A'}
      </div>
    </div>
  `).join('');
}

async function syncQueue() {
  const msg = document.getElementById('sync-msg');
  const q = getQueue();
  if (!q.length) {
    if (msg) { msg.className = 'msg ok'; msg.textContent = 'Queue is empty.'; }
    return;
  }
  if (msg) { msg.className = 'msg'; msg.textContent = 'Syncing ' + q.length + ' record(s)...'; }

  try {
    const res = await fetch('/api/capture/sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ events: q })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Sync failed');

    // Remove only records that succeeded (including duplicates ignored)
    const failedIds = new Set((data.results || []).filter(r => r.error).map(r => r.client_event_id));
    const remaining = q.filter(item => failedIds.has(item.client_event_id));
    saveQueue(remaining);

    if (msg) {
      msg.className = 'msg ok';
      msg.textContent = `Synced ${data.processed} event(s). Duplicates ignored: ${data.duplicates_ignored || 0}. Remaining: ${remaining.length}`;
    }
  } catch (e) {
    if (msg) {
      msg.className = 'msg error';
      msg.textContent = 'Offline or server unreachable. Saved in queue. (' + e.message + ')';
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (!window.location.pathname.startsWith('/agent/')) return;

  updateOnlineBadge();
  renderQueue();

  window.addEventListener('online', () => {
    updateOnlineBadge();
    syncQueue();
  });
  window.addEventListener('offline', updateOnlineBadge);

  const gpsBtn = document.getElementById('gps-btn');
  if (gpsBtn) {
    gpsBtn.addEventListener('click', () => {
      if (!navigator.geolocation) return alert('Geolocation not supported');
      navigator.geolocation.getCurrentPosition(
        pos => {
          document.getElementById('c-lat').value = pos.coords.latitude.toFixed(5);
          document.getElementById('c-lng').value = pos.coords.longitude.toFixed(5);
        },
        () => alert('Could not get GPS location')
      );
    });
  }

  const saveBtn = document.getElementById('save-offline-btn');
  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      const parcelId = document.getElementById('c-parcel').value.trim() || `CAP${Date.now().toString().slice(-6)}`;
      const status = document.getElementById('c-status').value;
      const location = document.getElementById('c-location').value.trim() || 'Malawi';
      const sender = document.getElementById('c-sender').value.trim();
      const receiver = document.getElementById('c-receiver').value.trim();
      const note = document.getElementById('c-note').value.trim();
      const lat = document.getElementById('c-lat').value.trim();
      const lng = document.getElementById('c-lng').value.trim();

      const clientEventId = (crypto.randomUUID ? crypto.randomUUID() : `EV-${Date.now()}-${Math.random()}`);

      const item = {
        client_event_id: clientEventId,
        parcel_id: parcelId,
        status,
        location,
        sender_name: sender,
        receiver_name: receiver,
        note,
        lat: lat ? Number(lat) : null,
        lng: lng ? Number(lng) : null,
        occurred_at: new Date().toISOString()
      };

      const q = getQueue();
      q.push(item);
      saveQueue(q);

      const msg = document.getElementById('save-msg');
      if (msg) {
        msg.className = 'msg ok';
        msg.textContent = `Saved offline: ${parcelId} (Pending sync)`;
      }
      document.getElementById('c-parcel').value = '';
    });
  }

  const syncBtn = document.getElementById('sync-now-btn');
  if (syncBtn) syncBtn.addEventListener('click', syncQueue);

  const clearBtn = document.getElementById('clear-queue-btn');
  if (clearBtn) clearBtn.addEventListener('click', () => {
    if (confirm('Clear all pending offline records?')) saveQueue([]);
  });
});
