/* Henrique Finanças — versão web online (PWA).
   Login/cadastro/recuperação por e-mail e sincronização em tempo real
   com a mesma conta e a mesma tabela do app Android
   (henrique_financas_estado, dados = {versao, estado}).
   A chave abaixo é a anon/public: pública por natureza; a segurança
   vem das regras RLS (cada usuário só enxerga a própria linha). */
(function () {
  'use strict';
  var SUPABASE_URL = 'https://hrfiaupnzyzglpbcyfym.supabase.co';
  var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhyZmlhdXBuenl6Z2xwYmN5ZnltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyNjE3MTUsImV4cCI6MjExMjgzNzcxNX0.f2bRTHyEsr0c571pD9insg0lW7ddrEXwAMf6NbaRhic';
  var TABLE = 'henrique_financas_estado';
  var SESSION_KEY = 'hf_web_session_v1';
  var DEVICE_KEY = 'hf_web_device_v1';
  var REDIRECT = location.origin + location.pathname;

  var deviceId = localStorage.getItem(DEVICE_KEY);
  if (!deviceId) {
    deviceId = 'pwa-' + Math.random().toString(36).slice(2, 10);
    try { localStorage.setItem(DEVICE_KEY, deviceId); } catch (e) {}
  }

  function session() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); }
    catch (e) { return null; }
  }
  function saveSession(s) {
    try {
      if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }
  function financeKey(uid) {
    return 'henrique_financas_' + String(uid || 'principal').slice(0, 16) + '_v1';
  }

  // Antes do script financeiro rodar: aponta a chave local para a conta
  // logada, para cada usuário enxergar só os próprios dados neste navegador.
  var boot = session();
  if (boot && boot.userId) {
    var want = financeKey(boot.userId).replace('henrique_financas_', '').replace('_v1', '');
    var params = new URLSearchParams(location.search);
    if (params.get('u') !== want) {
      params.set('u', want);
      history.replaceState(null, '', location.pathname + '?' + params.toString() + location.hash);
    }
  }

  function api(path, opts) {
    opts = opts || {};
    var s = session();
    var headers = {
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': 'Bearer ' + (opts.token || (s && s.accessToken) || SUPABASE_ANON_KEY),
      'Content-Type': 'application/json'
    };
    if (opts.prefer) headers['Prefer'] = opts.prefer;
    return fetch(SUPABASE_URL + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) {}
        if (!res.ok) {
          var msg = (data && (data.msg || data.message || data.error_description)) || ('Erro ' + res.status);
          var err = new Error(friendly(msg));
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }
  function friendly(msg) {
    var m = String(msg || '').toLowerCase();
    if (m.indexOf('invalid login credentials') >= 0) return 'E-mail ou senha não conferem.';
    if (m.indexOf('email not confirmed') >= 0) return 'Confirme seu e-mail pelo link que enviamos e tente de novo.';
    if (m.indexOf('already registered') >= 0 || m.indexOf('already been registered') >= 0)
      return 'Esse e-mail já tem conta. Faça login.';
    if (m.indexOf('password should be at least') >= 0) return 'A senha precisa de pelo menos 6 caracteres.';
    if (m.indexOf('rate limit') >= 0 || m.indexOf('too many') >= 0)
      return 'Muitas tentativas. Espere um pouco e tente de novo.';
    if (m.indexOf('expired') >= 0 || m.indexOf('otp') >= 0)
      return 'Link ou código inválido/expirado. Peça um novo e-mail.';
    return msg || 'Erro no servidor.';
  }
  function sessionFrom(data, email) {
    if (!data || !data.access_token) return null;
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || '',
      expiresAt: data.expires_at || (Math.floor(Date.now() / 1000) + (data.expires_in || 3600)),
      userId: (data.user && data.user.id) || '',
      email: (data.user && data.user.email) || email || ''
    };
  }
  function refreshIfNeeded() {
    var s = session();
    if (!s || !s.refreshToken) return Promise.resolve(s);
    if (s.expiresAt && s.expiresAt - 60 > Date.now() / 1000) return Promise.resolve(s);
    return api('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', body: { refresh_token: s.refreshToken }, token: SUPABASE_ANON_KEY
    }).then(function (data) {
      var next = sessionFrom(data, s.email);
      if (next) { if (!next.userId) next.userId = s.userId; saveSession(next); return next; }
      return s;
    }).catch(function () { return s; });
  }

  // ---------- sincronização ----------
  var lastVersion = 0;
  var pushTimer = null;
  var pushing = false;
  var pendingPush = false;
  var applyingRemote = false;

  function setStatus(text) {
    if (window.setSyncStatus) window.setSyncStatus(text);
    var pill = document.getElementById('hfSyncPill');
    if (pill) pill.textContent = text;
  }
  function localStateJson() {
    var s = session();
    if (!s) return null;
    return localStorage.getItem(financeKey(s.userId));
  }
  function pull() {
    var s = session();
    if (!s) return Promise.resolve(false);
    setStatus('☁️ Sincronizando…');
    return refreshIfNeeded().then(function () {
      return api('/rest/v1/' + TABLE + '?select=user_id,dados,atualizado_em,dispositivo&user_id=eq.'
        + encodeURIComponent(s.userId));
    }).then(function (rows) {
      var row = rows && rows[0];
      if (row && row.dados && row.dados.estado) {
        lastVersion = Math.max(lastVersion, Number(row.dados.versao || 0));
        applyingRemote = true;
        try {
          localStorage.setItem(financeKey(s.userId), JSON.stringify(row.dados.estado));
          if (window.applyRemoteState) window.applyRemoteState(JSON.stringify(row.dados.estado));
        } finally { applyingRemote = false; }
        setStatus('☁️ Sincronizado');
        return true;
      }
      // Nuvem vazia: sobe o que já existe neste navegador (migração).
      var local = localStateJson();
      if (local) return pushNow(local).then(function () { return true; });
      setStatus('☁️ Sincronizado');
      return true;
    }).catch(function () {
      setStatus(navigator.onLine
        ? '☁️ Não deu para sincronizar agora — tentaremos de novo.'
        : '📴 Sem internet — alterações guardadas, sincronizam ao voltar a conexão');
      return false;
    });
  }
  function pushNow(stateJson) {
    var s = session();
    if (!s || !stateJson) return Promise.resolve(false);
    if (pushing) { pendingPush = true; return Promise.resolve(false); }
    pushing = true;
    setStatus('☁️ Sincronizando…');
    var version = Math.max(Date.now(), lastVersion + 1);
    var estado;
    try { estado = JSON.parse(stateJson); } catch (e) { pushing = false; return Promise.resolve(false); }
    return refreshIfNeeded().then(function () {
      return api('/rest/v1/' + TABLE + '?on_conflict=user_id', {
        method: 'POST',
        prefer: 'resolution=merge-duplicates,return=minimal',
        body: {
          user_id: s.userId,
          dados: { versao: version, estado: estado },
          atualizado_em: new Date().toISOString(),
          dispositivo: deviceId
        }
      });
    }).then(function () {
      lastVersion = Math.max(lastVersion, version);
      pushing = false;
      setStatus('☁️ Sincronizado');
      if (pendingPush) { pendingPush = false; schedulePush(); }
      return true;
    }).catch(function () {
      pushing = false;
      pendingPush = true;
      setStatus(navigator.onLine
        ? '☁️ Não deu para sincronizar agora — tentaremos de novo.'
        : '📴 Sem internet — alterações guardadas, sincronizam ao voltar a conexão');
      return false;
    });
  }
  function schedulePush() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () {
      var local = localStateJson();
      if (local) pushNow(local);
    }, 700);
  }
  window.hfSyncNow = function () {
    var local = localStateJson();
    if (pendingPush && local) return pushNow(local);
    return pull();
  };

  // Observa gravações do app financeiro e envia para a nuvem.
  var originalSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    originalSetItem.call(this, key, value);
    var s = session();
    if (s && !applyingRemote && key === financeKey(s.userId)) schedulePush();
  };

  // Tempo real: alteração em outro aparelho aparece aqui sem recarregar.
  var ws = null, wsTimer = null, heartbeat = null;
  function connectRealtime() {
    var s = session();
    if (!s || ws) return;
    try {
      var host = SUPABASE_URL.replace('https://', 'wss://').replace('http://', 'ws://');
      ws = new WebSocket(host + '/realtime/v1/websocket?apikey='
        + encodeURIComponent(SUPABASE_ANON_KEY) + '&vsn=1.0.0');
    } catch (e) { return; }
    ws.onopen = function () {
      ws.send(JSON.stringify({
        topic: 'realtime:public:' + TABLE + ':user_id=eq.' + s.userId,
        event: 'phx_join',
        payload: {
          config: {
            broadcast: { ack: false, self: false },
            presence: { key: '' },
            postgres_changes: [{
              event: '*', schema: 'public', table: TABLE,
              filter: 'user_id=eq.' + s.userId
            }]
          },
          access_token: s.accessToken
        },
        ref: '1'
      }));
      clearInterval(heartbeat);
      heartbeat = setInterval(function () {
        if (ws && ws.readyState === 1) {
          ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: 'hb' }));
        }
      }, 25000);
    };
    ws.onmessage = function (event) {
      var msg;
      try { msg = JSON.parse(event.data); } catch (e) { return; }
      if (msg.event !== 'postgres_changes') return;
      var record = msg.payload && msg.payload.data && msg.payload.data.record;
      if (!record || !record.dados || !record.dados.estado) return;
      if (record.dispositivo === deviceId) return;
      var version = Number(record.dados.versao || 0);
      if (version <= lastVersion) return;
      lastVersion = version;
      applyingRemote = true;
      try {
        localStorage.setItem(financeKey(s.userId), JSON.stringify(record.dados.estado));
        if (window.applyRemoteState) window.applyRemoteState(JSON.stringify(record.dados.estado));
      } finally { applyingRemote = false; }
      setStatus('☁️ Sincronizado');
    };
    ws.onclose = function () {
      ws = null;
      clearInterval(heartbeat);
      clearTimeout(wsTimer);
      wsTimer = setTimeout(connectRealtime, 5000);
    };
    ws.onerror = function () { try { ws.close(); } catch (e) {} };
  }

  // ---------- tela de entrada ----------
  function el(html) {
    var d = document.createElement('div');
    d.innerHTML = html;
    return d.firstElementChild;
  }
  var overlay = null;
  function showOverlay(innerHtml) {
    hideOverlay();
    overlay = el(
      '<div id="hfAuth" style="position:fixed;inset:0;z-index:2000;overflow-y:auto;'
      + 'background:#040911;color:#f8fafc;font-family:Inter,system-ui,sans-serif">'
      + '<div style="max-width:480px;margin:0 auto;padding:16px 16px 40px">'
      + '<img src="banner.jpg" alt="Henrique Finanças" style="width:100%;height:190px;'
      + 'object-fit:cover;border-radius:16px;display:block">'
      + '<div style="background:#0E2236;border:1px solid #1D4A63;border-radius:16px;'
      + 'padding:16px;margin-top:12px;text-align:center">'
      + '<div style="font-size:32px">📈</div>'
      + '<div style="font-size:25px;font-weight:800">Henrique Finanças</div>'
      + '<div style="color:#E8B84B;margin-top:2px">Gerenciamento Profissional</div>'
      + '<div style="color:#9FB8C9;font-size:13px;margin-top:8px">Online e sincronizado: '
      + 'entre com o mesmo e-mail do app e suas finanças aparecem aqui.</div></div>'
      + innerHtml
      + '</div></div>');
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
    return overlay;
  }
  function hideOverlay() {
    if (overlay) { overlay.remove(); overlay = null; }
    document.body.style.overflow = '';
  }
  var inputStyle = 'width:100%;box-sizing:border-box;background:#0B1D2E;border:1px solid #1D4A63;'
    + 'border-radius:12px;color:#fff;padding:13px 14px;margin:6px 0;font-size:16px';
  var primaryStyle = 'width:100%;background:#0284C7;border:0;border-radius:12px;color:#fff;'
    + 'padding:14px;margin:8px 0;font-size:16px;font-weight:700;cursor:pointer';
  var ghostStyle = 'width:100%;background:#0E2236;border:1px solid #1D4A63;border-radius:12px;'
    + 'color:#22D3EE;padding:13px;margin:6px 0;font-size:15px;cursor:pointer';
  function msgBox(id) {
    return '<p id="' + id + '" style="color:#FCA5A5;font-size:14px;min-height:20px"></p>';
  }
  function setMsg(id, text, ok) {
    var n = document.getElementById(id);
    if (n) { n.textContent = text || ''; n.style.color = ok ? '#6EE7B7' : '#FCA5A5'; }
  }
  function enterApp() {
    hideOverlay();
    pull();
    connectRealtime();
  }
  function afterAuth(data, email) {
    var s = sessionFrom(data, email);
    if (!s || !s.userId) return false;
    saveSession(s);
    // Recarrega já na chave da conta, buscando os dados da nuvem.
    var want = financeKey(s.userId).replace('henrique_financas_', '').replace('_v1', '');
    var params = new URLSearchParams(location.search);
    if (params.get('u') !== want) {
      params.set('u', want);
      location.replace(location.pathname + '?' + params.toString());
      return true;
    }
    enterApp();
    return true;
  }

  function showLogin(prefillMsg) {
    var o = showOverlay(
      '<div style="margin-top:14px">'
      + '<input id="hfEmail" type="email" autocomplete="email" placeholder="E-mail" style="' + inputStyle + '">'
      + '<input id="hfPass" type="password" autocomplete="current-password" placeholder="Senha" style="' + inputStyle + '">'
      + msgBox('hfMsg')
      + '<button id="hfLogin" style="' + primaryStyle + '">Entrar</button>'
      + '<button id="hfForgot" style="' + ghostStyle + '">Esqueci minha senha</button>'
      + '<button id="hfRegister" style="' + ghostStyle + '">Criar conta</button>'
      + '</div>');
    if (prefillMsg) setMsg('hfMsg', prefillMsg, true);
    var last = '';
    try { last = localStorage.getItem('hf_web_last_email') || ''; } catch (e) {}
    if (last) o.querySelector('#hfEmail').value = last;
    o.querySelector('#hfLogin').onclick = function () {
      var email = o.querySelector('#hfEmail').value.trim().toLowerCase();
      var pass = o.querySelector('#hfPass').value;
      if (!email || !pass) { setMsg('hfMsg', 'Digite e-mail e senha.'); return; }
      setMsg('hfMsg', 'Entrando…', true);
      api('/auth/v1/token?grant_type=password', {
        method: 'POST', body: { email: email, password: pass }, token: SUPABASE_ANON_KEY
      }).then(function (data) {
        try { localStorage.setItem('hf_web_last_email', email); } catch (e) {}
        if (!afterAuth(data, email)) setMsg('hfMsg', 'Não deu para entrar. Tente de novo.');
      }).catch(function (err) { setMsg('hfMsg', err.message); });
    };
    o.querySelector('#hfForgot').onclick = function () {
      showForgot(o.querySelector('#hfEmail').value.trim().toLowerCase());
    };
    o.querySelector('#hfRegister').onclick = showRegister;
  }

  function showRegister() {
    var o = showOverlay(
      '<div style="margin-top:14px"><h2 style="margin:4px 0">Criar conta</h2>'
      + '<input id="hfName" autocomplete="name" placeholder="Seu nome" style="' + inputStyle + '">'
      + '<input id="hfEmail" type="email" autocomplete="email" placeholder="E-mail" style="' + inputStyle + '">'
      + '<input id="hfPass" type="password" autocomplete="new-password" placeholder="Senha (mínimo 6 caracteres)" style="' + inputStyle + '">'
      + '<input id="hfPass2" type="password" autocomplete="new-password" placeholder="Repita a senha" style="' + inputStyle + '">'
      + msgBox('hfMsg')
      + '<button id="hfCreate" style="' + primaryStyle + '">Cadastrar</button>'
      + '<button id="hfBack" style="' + ghostStyle + '">Voltar</button></div>');
    o.querySelector('#hfBack').onclick = function () { showLogin(); };
    o.querySelector('#hfCreate').onclick = function () {
      var name = o.querySelector('#hfName').value.trim();
      var email = o.querySelector('#hfEmail').value.trim().toLowerCase();
      var pass = o.querySelector('#hfPass').value;
      if (!name || !email || pass.length < 6) {
        setMsg('hfMsg', 'Preencha nome, e-mail e senha com pelo menos 6 caracteres.'); return;
      }
      if (pass !== o.querySelector('#hfPass2').value) { setMsg('hfMsg', 'As senhas não conferem.'); return; }
      setMsg('hfMsg', 'Cadastrando…', true);
      api('/auth/v1/signup?redirect_to=' + encodeURIComponent(REDIRECT), {
        method: 'POST', token: SUPABASE_ANON_KEY,
        body: { email: email, password: pass, data: { name: name, app: 'henrique-financas' } }
      }).then(function (data) {
        try { localStorage.setItem('hf_web_last_email', email); } catch (e) {}
        if (data && data.access_token) { afterAuth(data, email); return; }
        showLogin('Conta criada ✅ Confirme pelo link no seu e-mail e depois faça login.');
      }).catch(function (err) { setMsg('hfMsg', err.message); });
    };
  }

  function showForgot(prefillEmail) {
    var o = showOverlay(
      '<div style="margin-top:14px"><h2 style="margin:4px 0">Esqueci minha senha</h2>'
      + '<p style="color:#9FB8C9;font-size:14px">Enviamos um e-mail com um link. '
      + 'Toque nele: esta página abre para você criar a nova senha.</p>'
      + '<input id="hfEmail" type="email" autocomplete="email" placeholder="E-mail da conta" style="' + inputStyle + '">'
      + msgBox('hfMsg')
      + '<button id="hfSend" style="' + primaryStyle + '">📧 Enviar link para meu e-mail</button>'
      + '<details style="margin:10px 0"><summary style="color:#9FB8C9;cursor:pointer;font-size:14px">'
      + 'Tenho um código</summary>'
      + '<input id="hfOtp" inputmode="numeric" autocomplete="one-time-code" '
      + 'placeholder="Código de 6 dígitos" style="' + inputStyle + '">'
      + '<button id="hfUseCode" style="' + ghostStyle + '">Usar código</button></details>'
      + '<button id="hfBack" style="' + ghostStyle + '">Voltar</button></div>');
    if (prefillEmail) o.querySelector('#hfEmail').value = prefillEmail;
    o.querySelector('#hfBack').onclick = function () { showLogin(); };
    o.querySelector('#hfSend').onclick = function () {
      var email = o.querySelector('#hfEmail').value.trim().toLowerCase();
      if (!email) { setMsg('hfMsg', 'Digite seu e-mail.'); return; }
      setMsg('hfMsg', 'Enviando…', true);
      api('/auth/v1/recover?redirect_to=' + encodeURIComponent(REDIRECT), {
        method: 'POST', token: SUPABASE_ANON_KEY, body: { email: email }
      }).then(function () {
        setMsg('hfMsg', 'Se o e-mail tiver conta, o link foi enviado 📧 Confira a caixa de entrada e o spam.', true);
      }).catch(function (err) { setMsg('hfMsg', err.message); });
    };
    o.querySelector('#hfUseCode').onclick = function () {
      var email = o.querySelector('#hfEmail').value.trim().toLowerCase();
      var code = o.querySelector('#hfOtp').value.trim();
      if (!email || code.length < 6) { setMsg('hfMsg', 'Digite o e-mail e o código.'); return; }
      api('/auth/v1/verify', {
        method: 'POST', token: SUPABASE_ANON_KEY,
        body: { email: email, token: code, type: 'recovery' }
      }).then(function (data) {
        var s = sessionFrom(data, email);
        if (s) { saveSession(s); showNewPassword(s.accessToken, email); }
        else setMsg('hfMsg', 'Código inválido ou expirado. Peça um novo e-mail.');
      }).catch(function (err) { setMsg('hfMsg', err.message); });
    };
  }

  function showNewPassword(accessToken, email) {
    var o = showOverlay(
      '<div style="margin-top:14px"><h2 style="margin:4px 0">Nova senha</h2>'
      + '<p style="color:#9FB8C9;font-size:14px">Crie a nova senha da sua conta.</p>'
      + '<input id="hfPass" type="password" autocomplete="new-password" placeholder="Nova senha (mínimo 6 caracteres)" style="' + inputStyle + '">'
      + '<input id="hfPass2" type="password" autocomplete="new-password" placeholder="Repita a nova senha" style="' + inputStyle + '">'
      + msgBox('hfMsg')
      + '<button id="hfSave" style="' + primaryStyle + '">Salvar nova senha</button></div>');
    o.querySelector('#hfSave').onclick = function () {
      var pass = o.querySelector('#hfPass').value;
      if (pass.length < 6) { setMsg('hfMsg', 'A senha precisa de pelo menos 6 caracteres.'); return; }
      if (pass !== o.querySelector('#hfPass2').value) { setMsg('hfMsg', 'As senhas não conferem.'); return; }
      setMsg('hfMsg', 'Salvando…', true);
      api('/auth/v1/user', { method: 'PUT', token: accessToken, body: { password: pass } })
        .then(function () {
          var s = session();
          if (s && s.accessToken === accessToken && s.userId) { enterApp(); return; }
          saveSession(null);
          showLogin('Senha redefinida ✅ Faça login com a nova senha.');
        })
        .catch(function (err) { setMsg('hfMsg', err.message); });
    };
  }

  // Retorno dos links de e-mail (confirmação e recuperação).
  function handleEmailReturn() {
    var hash = location.hash ? location.hash.slice(1) : '';
    if (!hash) return false;
    var params = new URLSearchParams(hash);
    var type = params.get('type') || '';
    var token = params.get('access_token') || '';
    var error = params.get('error_description') || params.get('error') || '';
    history.replaceState(null, '', location.pathname + location.search);
    if (error) {
      showLogin('O link do e-mail expirou ou já foi usado. Peça um novo em “Esqueci minha senha”.');
      return true;
    }
    if (!token) return false;
    var payload = {};
    try {
      payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    } catch (e) {}
    var s = {
      accessToken: token,
      refreshToken: params.get('refresh_token') || '',
      expiresAt: Number(params.get('expires_at') || 0)
        || (Math.floor(Date.now() / 1000) + Number(params.get('expires_in') || 3600)),
      userId: payload.sub || '',
      email: payload.email || ''
    };
    if (type === 'recovery') {
      saveSession(s);
      showNewPassword(token, s.email);
      return true;
    }
    // signup / magiclink / invite: e-mail confirmado, entra direto.
    saveSession(s);
    var want = financeKey(s.userId).replace('henrique_financas_', '').replace('_v1', '');
    var q = new URLSearchParams(location.search);
    if (q.get('u') !== want) {
      q.set('u', want);
      location.replace(location.pathname + '?' + q.toString());
      return true;
    }
    enterApp();
    setTimeout(function () {
      if (window.setSyncStatus) setStatus('✅ E-mail confirmado — ☁️ Sincronizado');
    }, 600);
    return true;
  }

  function addChrome() {
    // Pílula de sincronização no topo + sair em Ajustes.
    var header = document.querySelector('header');
    if (header && !document.getElementById('hfSyncPill')) {
      var pill = document.createElement('div');
      pill.id = 'hfSyncPill';
      pill.style.cssText = 'font-size:12px;color:#9FB8C9;margin-top:6px';
      pill.textContent = '☁️ Sincronizando…';
      header.appendChild(pill);
    }
    var syncText = document.getElementById('syncStatusText');
    if (syncText && syncText.parentElement && !document.getElementById('hfLogout')) {
      var b = document.createElement('button');
      b.id = 'hfLogout';
      b.type = 'button';
      b.textContent = 'Sair da conta (versão web)';
      b.className = 'w-full py-2.5 rounded-xl bg-white/5 border border-white/10 text-xs font-semibold text-rose-300';
      b.onclick = function () {
        saveSession(null);
        location.replace(location.pathname);
      };
      syncText.parentElement.appendChild(b);
    }
  }

  // Atualização automática do PWA: nova versão entra ao reabrir/recarregar.
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    var reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (reloaded) return;
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.getRegistration().then(function (reg) {
      if (reg) reg.update().catch(function () {});
    }).catch(function () {});
  }
  window.addEventListener('online', function () { window.hfSyncNow(); connectRealtime(); });
  window.addEventListener('focus', function () { if (session()) pull(); });

  document.addEventListener('DOMContentLoaded', function () {
    addChrome();
    if (handleEmailReturn()) return;
    if (session() && session().userId) enterApp();
    else showLogin();
  });
})();
