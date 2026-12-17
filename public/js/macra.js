function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, s => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[s]));
}

function renderTable(rows, maxRows = 50) {
  if (!Array.isArray(rows) || !rows.length) return '<p>No records found.</p>';
  const cols = Object.keys(rows[0]).filter(c => c !== '_row_id').slice(0, 10);
  const head = cols.map(c => `<th>${esc(c)}</th>`).join('');
  const body = rows.slice(0, maxRows).map(r =>
    `<tr>${cols.map(c => `<td>${esc(r[c])}</td>`).join('')}</tr>`
  ).join('');
  return `<p style="font-size:12px;color:#64748b;">Showing ${Math.min(rows.length, maxRows)} of ${rows.length} records</p>
          <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

async function fetchJSON(url) {
  const res = await fetch(url, { credentials: 'same-origin' });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

let cache = {};

async function loadStats() {
  const s = await fetchJSON('/api/macra/stats');
  const items = [
    ['Operators', s.operators],
    ['Parcels', s.parcels],
    ['Events', s.parcel_events],
    ['Licences', s.licences],
    ['Complaints', s.complaints],
    ['Open Complaints', s.open_complaints],
    ['Exceptions', s.exceptions],
    ['Alerts', s.alerts],
    ['Tariffs', s.tariffs],
    ['Notifications', s.notifications]
  ];
  document.getElementById('stats-grid').innerHTML = items.map(([lbl, num]) =>
    `<div class="stat-card"><div class="num">${esc(num)}</div><div class="lbl">${esc(lbl)}</div></div>`
  ).join('');
}

function renderRules(data) {
  const pill = (status) => {
    const st = String(status || '').toUpperCase();
    if (st === 'PASS') return '<span class="pill-pass">PASS</span>';
    if (st === 'CHECK') return '<span class="pill-check">CHECK</span>';
    return '<span class="pill-ready">READY</span>';
  };
  const rows = (data.checks || []).map(c => `
    <tr>
      <td><strong>${esc(c.id)}</strong></td>
      <td>${esc(c.name)}</td>
      <td>${esc(c.expected)}</td>
      <td>${esc(c.found)}</td>
      <td>${pill(c.status)}</td>
    </tr>
  `).join('');

  return `
    <div class="card">
      <h3>Automated Rules & Test Scenarios Verifier</h3>
      <p><strong>${esc(data.passing)}</strong> of ${esc(data.scenarios_total)} scenarios verified against imported dummy data & live activity.</p>
      <table>
        <thead>
          <tr><th>ID</th><th>Scenario</th><th>Expected Rule</th><th>Found</th><th>Status</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

async function showTab(tab) {
  const box = document.getElementById('tab-content');
  box.innerHTML = 'Loading...';
  try {
    if (tab === 'rules') {
      const data = await fetchJSON('/api/rules/verify');
      box.innerHTML = renderRules(data);
    } else if (tab === 'operators') {
      if (!cache.operators) cache.operators = await fetchJSON('/api/macra/operators');
      const rows = cache.operators.map(o => ({
        operator_id: o.operator_id,
        name: o.name || o.operator_name || o.company_name || '',
        district: o.district || o.region || '',
        parcels: o.kpi?.parcels ?? '',
        on_time_rate: o.kpi?.on_time_rate ?? '',
        tariff_mismatches: o.kpi?.tariff_mismatches ?? '',
        open_complaints: o.kpi?.open_complaints ?? '',
        recorded_revenue_mwk: o.kpi?.recorded_revenue_mwk ?? '',
        licence_status: o.licence?.status || o.licence?.licence_status || '',
        risk_points: o.risk?.points || o.risk?.score || ''
      }));
      box.innerHTML = renderTable(rows);
    } else if (tab === 'licences') {
      const data = await fetchJSON('/api/macra/licences');
      box.innerHTML = '<h3>Licences</h3>' + renderTable(data.licences) +
                      '<h3 style="margin-top:18px;">Renewals</h3>' + renderTable(data.renewals);
    } else if (tab === 'compliance') {
      const data = await fetchJSON('/api/macra/compliance');
      box.innerHTML = '<h3>Tariff Exceptions</h3>' + renderTable(data.exceptions) +
                      '<h3 style="margin-top:18px;">Revenue Reconciliation</h3>' + renderTable(data.revenue_reconciliation) +
                      '<h3 style="margin-top:18px;">Tariffs</h3>' + renderTable(data.tariffs);
    } else if (tab === 'complaints') {
      const data = await fetchJSON('/api/macra/complaints');
      box.innerHTML = '<h3>Complaints</h3>' + renderTable(data.complaints) +
                      '<h3 style="margin-top:18px;">Satisfaction</h3>' + renderTable(data.satisfaction);
    } else if (tab === 'risk') {
      const data = await fetchJSON('/api/macra/risk-alerts');
      box.innerHTML = '<h3>Risk Scores</h3>' + renderTable(data.risk_scores) +
                      '<h3 style="margin-top:18px;">Alerts</h3>' + renderTable(data.alerts) +
                      '<h3 style="margin-top:18px;">Test Scenarios (T01–T17)</h3>' + renderTable(data.test_scenarios);
    } else if (tab === 'parcels') {
      const rows = await fetchJSON('/api/macra/parcels');
      box.innerHTML = renderTable(rows, 60);
    }
  } catch (e) {
    box.innerHTML = `<p class="msg error">${esc(e.message)}</p>`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (!window.location.pathname.startsWith('/macra/')) return;

  loadStats().catch(() => {});

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      showTab(btn.dataset.tab);
    });
  });

  showTab('rules');
});
