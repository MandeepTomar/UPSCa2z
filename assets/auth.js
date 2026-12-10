/* UPSC A2Z — optional sign-in + attempt sync.
   Attempts are ALWAYS saved to localStorage first; Supabase is a background mirror. */
(function () {
  var CFG = window.U2Z_CONFIG || {};
  var configured = !!CFG.url && CFG.url.indexOf('YOUR-PROJECT') === -1 && !!CFG.anonKey && CFG.anonKey.indexOf('YOUR-') === -1;
  var LS = 'upsca2z_attempts_v1';
  var client = null, loading = null;

  function readLocal() { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch (e) { return []; } }
  function writeLocal(a) { try { localStorage.setItem(LS, JSON.stringify(a.slice(0, 200))); } catch (e) {} }
  function uuid() {
    return (crypto.randomUUID ? crypto.randomUUID() :
      'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
      }));
  }
  function hasSession() {
    if (!configured) return false;
    try {
      var ref = new URL(CFG.url).hostname.split('.')[0];
      return !!localStorage.getItem('sb-' + ref + '-auth-token');
    } catch (e) { return false; }
  }
  function getClient() {
    if (!configured) return Promise.resolve(null);
    if (client) return Promise.resolve(client);
    if (loading) return loading;
    loading = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = (window.U2Z_BASE || '') + 'assets/vendor/supabase.js';
      s.onload = function () {
        client = window.supabase.createClient(CFG.url, CFG.anonKey, { auth: { persistSession: true, detectSessionInUrl: true } });
        res(client);
      };
      s.onerror = rej;
      document.head.appendChild(s);
    });
    return loading;
  }

  var U2Z = {
    configured: configured,
    hasSession: hasSession,
    localAttempts: readLocal,

    addAttempt: function (a) {
      a.id = uuid();
      a.created_at = new Date().toISOString();
      var all = readLocal(); all.unshift(a); writeLocal(all);
      if (hasSession()) U2Z.sync().catch(function () {});
      return a;
    },

    getUser: function () {
      return getClient().then(function (c) {
        return c ? c.auth.getSession().then(function (r) { return r.data.session ? r.data.session.user : null; }) : null;
      });
    },

    // Push unsynced local attempts to the account (idempotent: id is the key).
    sync: function () {
      return getClient().then(function (c) {
        if (!c) return;
        return c.auth.getSession().then(function (r) {
          var user = r.data.session && r.data.session.user;
          if (!user) return;
          var all = readLocal();
          var pending = all.filter(function (a) { return !a.synced; });
          if (!pending.length) return;
          var rows = pending.map(function (a) {
            return {
              id: a.id, user_id: user.id, test_key: a.test_key, title: a.title, mode: a.mode, test_url: a.test_url,
              score: a.score, max_score: a.max_score, correct: a.correct, wrong: a.wrong, skipped: a.skipped,
              accuracy: a.accuracy, time_taken: a.time_taken, subject_breakdown: a.subject_breakdown, created_at: a.created_at
            };
          });
          return c.from('test_attempts').upsert(rows, { onConflict: 'id' }).then(function (res) {
            if (res.error) throw res.error;
            pending.forEach(function (a) { a.synced = true; });
            writeLocal(all);
          });
        });
      });
    },

    fetchRemote: function () {
      return getClient().then(function (c) {
        if (!c) return [];
        return c.from('test_attempts').select('*').order('created_at', { ascending: false }).limit(200)
          .then(function (r) { if (r.error) throw r.error; return r.data || []; });
      });
    },

    signInGoogle: function () {
      return getClient().then(function (c) {
        return c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: new URL('student-dashboard.html', location.href).href } });
      });
    },
    signInEmail: function (email) {
      return getClient().then(function (c) {
        return c.auth.signInWithOtp({ email: email, options: { emailRedirectTo: new URL('student-dashboard.html', location.href).href } });
      });
    },
    signOut: function () {
      return getClient().then(function (c) { return c && c.auth.signOut(); }).then(function (r) {
        // Drop attempts already mirrored to the account; keep unsynced ones so nothing is lost.
        writeLocal(readLocal().filter(function (a) { return !a.synced; }));
        return r;
      });
    }
  };
  window.U2Z = U2Z;
})();
