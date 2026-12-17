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
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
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
  const s = await apiJSON('/api/consumer/stats');
  const items = [
    ['My Complaints', s.my_complaints],
    ['Open Complaints', s.open_complaints],
    ['Licensed Operators', s.operators_count]
  ];
  document.getElementById('stats-grid').innerHTML = items.map(([lbl, num]) =>
    `<div class="stat-card"><div class="num">${esc(num)}</div><div class="lbl">${esc(lbl)}</div></div>`
  ).join('');
}

async function showTab(tab) {
  const box = document.getElementById('tab-content');
  box.innerHTML = 'Loading...';
  try {
    if (tab === 'file') {
      const ops = await fetch('/api/public/directory').then(r => r.json());
      const options = (ops || []).map(o =>
        `<option value="${esc(o.operator_id)}">${esc(o.operator_id)} - ${esc(o.name || o.operator_name || 'Courier')}</option>`
      ).join('');

      box.innerHTML = `
        <div class="card">
          <h3>File a Complaint</h3>
          <p style="font-size:13px;color:#475569;">Parcel tracking number is optional (supports non-parcel complaints, scenario T15).</p>
          <div class="form-grid">
            <label>Operator</label>
            <select id="c-op">${options || '<option value="OP0001">OP0001</option>'}</select>
            <label>Tracking / Parcel ID (optional)</label>
            <input id="c-track" placeholder="e.g. P0001 or leave blank"/>
            <label>Category</label>
            <select id="c-cat">
              <option value="Delay">Delay</option>
              <option value="Lost Parcel">Lost Parcel</option>
              <option value="Overcharge">Overcharge</option>
              <option value="Damaged Item">Damaged Item</option>
              <option value="Service Quality">Service Quality</option>
            </select>
            <label>Description</label>
            <textarea id="c-desc" rows="3" placeholder="Describe what happened..."></textarea>
            <button class="btn" id="c-submit">Submit Complaint</button>
          </div>
          <div id="c-msg" class="msg"></div>
        </div>
      `;

      document.getElementById('c-submit').addEventListener('click', async () => {
        const msg = document.getElementById('c-msg');
        msg.className = 'msg';
        msg.textContent = 'Submitting...';
        try {
          const body = {
            operator_id: document.getElementById('c-op').value,
            tracking_number: document.getElementById('c-track').value.trim() || null,
            category: document.getElementById('c-cat').value,
            description: document.getElementById('c-desc').value.trim()
          };
          const data = await apiJSON('/api/consumer/complaints', {
            method: 'POST',
            body: JSON.stringify(body)
          });
          msg.className = 'msg ok';
          msg.textContent = `Complaint created: ${data.complaint_id}`;
        } catch (e) {
          msg.className = 'msg error';
          msg.textContent = e.message;
        }
      });
    } else if (tab === 'my') {
      const data = await apiJSON('/api/consumer/complaints');
      box.innerHTML = '<h3>My Complaints</h3>' + renderTable(data.complaints) +
                      '<h3 style="margin-top:16px;">Complaint History & Replies</h3>' + renderTable(data.history);
    } else if (tab === 'rate') {
      const ops = await fetch('/api/public/directory').then(r => r.json());
      const options = (ops || []).map(o =>
        `<option value="${esc(o.operator_id)}">${esc(o.operator_id)} - ${esc(o.name || o.operator_name || 'Courier')}</option>`
      ).join('');
      box.innerHTML = `
        <div class="card">
          <h3>Rate Delivery / Complaint Resolution</h3>
          <div class="form-grid">
            <label>Operator</label>
            <select id="r-op">${options || '<option value="OP0001">OP0001</option>'}</select>
            <label>Rating (1–5)</label>
            <select id="r-score">
              <option value="5">5 - Excellent</option>
              <option value="4">4 - Good</option>
              <option value="3">3 - Average</option>
              <option value="2">2 - Poor</option>
              <option value="1">1 - Very Poor</option>
            </select>
            <label>Comment (optional)</label>
            <input id="r-comment" placeholder="Brief comment"/>
            <button class="btn" id="r-submit">Submit Rating</button>
          </div>
          <div id="r-msg" class="msg"></div>
        </div>
      `;
      document.getElementById('r-submit').addEventListener('click', async () => {
        const msg = document.getElementById('r-msg');
        msg.className = 'msg';
        msg.textContent = 'Saving...';
        try {
          await apiJSON('/api/consumer/satisfaction', {
            method: 'POST',
            body: JSON.stringify({
              operator_id: document.getElementById('r-op').value,
              rating: document.getElementById('r-score').value,
              comment: document.getElementById('r-comment').value.trim()
            })
          });
          msg.className = 'msg ok';
          msg.textContent = 'Thank you! Satisfaction rating recorded.';
        } catch (e) {
          msg.className = 'msg error';
          msg.textContent = e.message;
        }
      });
    }
  } catch (e) {
    box.innerHTML = `<p class="msg error">${esc(e.message)}</p>`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (!window.location.pathname.startsWith('/consumer/')) return;

  loadStats().catch(() => {});

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      showTab(btn.dataset.tab);
    });
  });

  showTab('file');
});
