function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, s => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[s]));
}

function renderTable(rows, maxRows = 50) {
  if (!Array.isArray(rows) || !rows.length) return '<p>No records found.</p>';
  const cols = Object.keys(rows[0]).filter(c => c !== '_row_id').slice(0, 9);
  const head = cols.map(c => `<th>${esc(c)}</th>`).join('');
  const body = rows.slice(0, maxRows).map(r =>
    `<tr>${cols.map(c => `<td>${esc(r[c])}</td>`).join('')}</tr>`
  ).join('');
  return `<p style="font-size:12px;color:#64748b;">Showing ${Math.min(rows.length, maxRows)} of ${rows.length} records</p>
          <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

async function apiJSON(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function loadStats() {
  const s = await apiJSON('/api/company/stats');
  const items = [
    ['Operator ID', s.operator_id || '—'],
    ['My Parcels', s.parcels],
    ['Delivered / Collected', s.delivered_or_collected],
    ['Complaints', s.complaints],
    ['Open Complaints', s.open_complaints],
    ['Licences', s.licences],
    ['Revenue Declarations', s.declarations]
  ];
  document.getElementById('stats-grid').innerHTML = items.map(([lbl, num]) =>
    `<div class="stat-card"><div class="num">${esc(num)}</div><div class="lbl">${esc(lbl)}</div></div>`
  ).join('');
}

async function showTab(tab) {
  const box = document.getElementById('tab-content');
  box.innerHTML = 'Loading...';
  try {
    if (tab === 'parcels') {
      const rows = await apiJSON('/api/company/parcels');
      box.innerHTML = renderTable(rows, 60);
      if (rows.length) {
        const sample = rows[0];
        const parcelId = sample.parcel_id || sample.consignment_no;
        box.innerHTML += `
          <div class="card" style="margin-top:16px;">
            <h3>Update Parcel Status (Demo)</h3>
            <div class="form-inline">
              <input id="upd-parcel-id" value="${esc(parcelId)}" placeholder="Parcel ID"/>
              <select id="upd-status">
                <option value="Picked Up">Picked Up</option>
                <option value="In Transit">In Transit</option>
                <option value="Out for Delivery">Out for Delivery</option>
                <option value="Collected">Collected</option>
                <option value="Delayed">Delayed</option>
                <option value="Lost">Lost</option>
              </select>
              <input id="upd-location" placeholder="Location (e.g. Lilongwe)" value="Lilongwe"/>
              <button class="btn" id="upd-btn">Add Event</button>
            </div>
            <div id="upd-msg" class="msg"></div>
          </div>
        `;
        document.getElementById('upd-btn').addEventListener('click', async () => {
          const msg = document.getElementById('upd-msg');
          msg.className = 'msg';
          msg.textContent = 'Saving...';
          try {
            const id = document.getElementById('upd-parcel-id').value.trim();
            const status = document.getElementById('upd-status').value;
            const location = document.getElementById('upd-location').value.trim();
            await apiJSON(`/api/company/parcels/${encodeURIComponent(id)}/event`, {
              method: 'POST',
              body: JSON.stringify({ status, location, note: 'Updated via Company Portal' })
            });
            msg.className = 'msg ok';
            msg.textContent = 'Event added successfully!';
          } catch (e) {
            msg.className = 'msg error';
            msg.textContent = e.message;
          }
        });
      }
    } else if (tab === 'licences') {
      const data = await apiJSON('/api/company/licences');
      box.innerHTML = '<h3>My Licences</h3>' + renderTable(data.licences) +
                      '<h3 style="margin-top:18px;">My Renewals</h3>' + renderTable(data.renewals);
    } else if (tab === 'complaints') {
      const data = await apiJSON('/api/company/complaints');
      box.innerHTML = '<h3>My Complaints</h3>' + renderTable(data.complaints) +
                      '<h3 style="margin-top:18px;">Complaint History</h3>' + renderTable(data.history);
      if (data.complaints.length) {
        const cid = data.complaints[0].complaint_id;
        box.innerHTML += `
          <div class="card" style="margin-top:16px;">
            <h3>Reply to Complaint</h3>
            <div class="form-inline">
              <input id="rep-cid" value="${esc(cid)}" placeholder="Complaint ID"/>
              <input id="rep-msg" placeholder="Type reply..." style="max-width:260px;"/>
              <button class="btn" id="rep-btn">Send Reply</button>
            </div>
            <div id="rep-out" class="msg"></div>
          </div>
        `;
        document.getElementById('rep-btn').addEventListener('click', async () => {
          const out = document.getElementById('rep-out');
          out.className = 'msg';
          out.textContent = 'Sending...';
          try {
            await apiJSON(`/api/company/complaints/${encodeURIComponent(document.getElementById('rep-cid').value.trim())}/reply`, {
              method: 'POST',
              body: JSON.stringify({ message: document.getElementById('rep-msg').value.trim(), status: 'IN_REVIEW' })
            });
            out.className = 'msg ok';
            out.textContent = 'Reply added!';
          } catch (e) {
            out.className = 'msg error';
            out.textContent = e.message;
          }
        });
      }
    } else if (tab === 'compliance') {
      const data = await apiJSON('/api/company/compliance');
      box.innerHTML = '<h3>Revenue Declarations</h3>' + renderTable(data.declarations) +
                      '<h3 style="margin-top:18px;">Revenue Reconciliation</h3>' + renderTable(data.reconciliation);
    } else if (tab === 'profile') {
      const data = await apiJSON('/api/company/profile');
      box.innerHTML = '<h3>Operator Profile</h3>' +
        (data.operator ? renderTable([data.operator]) : '<p>No profile</p>') +
        '<h3 style="margin-top:18px;">Branches</h3>' + renderTable(data.branches);
    }
  } catch (e) {
    box.innerHTML = `<p class="msg error">${esc(e.message)}</p>`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (!window.location.pathname.startsWith('/company/')) return;

  loadStats().catch(() => {});

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      showTab(btn.dataset.tab);
    });
  });

  showTab('parcels');
});
