async function api(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data;
}

const ROLE_HOME = {
  MACRA: '/macra/dashboard.html',
  COMPANY: '/company/dashboard.html',
  FIELD_AGENT: '/agent/capture.html',
  CONSUMER: '/consumer/dashboard.html'
};

document.addEventListener('DOMContentLoaded', () => {
  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = document.getElementById('login-msg');
      msg.className = 'msg';
      msg.textContent = 'Logging in...';

      try {
        const email = document.getElementById('email').value.trim();
        const password = document.getElementById('password').value;

        const data = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password })
        });

        // Verify session cookie was accepted by the browser
        const me = await api('/api/auth/me');
        if (!me.user) {
          msg.className = 'msg error';
          msg.textContent = 'Login worked, but session cookie was blocked. Try refreshing or clearing site cookies.';
          return;
        }

        msg.className = 'msg ok';
        msg.textContent = `Logged in as ${me.user.role}. Redirecting...`;
        window.location.href = data.redirect || ROLE_HOME[data.user.role] || '/index.html';
      } catch (err) {
        msg.className = 'msg error';
        msg.textContent = err.message;
      }
    });
  }
});

async function initProtectedPage(requiredRole) {
  try {
    const { user } = await api('/api/auth/me');
    if (!user) {
      window.location.href = '/login.html';
      return;
    }
    if (requiredRole && user.role !== requiredRole) {
      window.location.href = ROLE_HOME[user.role] || '/login.html';
      return;
    }

    const nameEl = document.getElementById('user-name');
    const roleEl = document.getElementById('user-role');
    if (nameEl) nameEl.textContent = user.name;
    if (roleEl) roleEl.textContent = user.role;

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        try {
          await api('/api/auth/logout', { method: 'POST' });
        } catch {}
        window.location.href = '/login.html';
      });
    }
  } catch {
    window.location.href = '/login.html';
  }
}
