/* UPSC A2Z — optional sign-in + attempt sync.
   Attempts are ALWAYS saved to localStorage first; Supabase is a background mirror. */
(function () {
  var CFG = window.U2Z_CONFIG || {};
  var configured = !!CFG.url && CFG.url.indexOf('YOUR-PROJECT') === -1 && !!CFG.anonKey && CFG.anonKey.indexOf('YOUR-') === -1;
  var LS = 'upsca2z_attempts_v1', LSD = 'upsca2z_days_v1';
  var client = null, loading = null;

  function readLocal() { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch (e) { return []; } }
  function writeLocal(a) { try { localStorage.setItem(LS, JSON.stringify(a.slice(0, 200))); } catch (e) {} }
  // Active-day numbers (local calendar days). Kept separately from attempts: attempts are capped at
  // 200, but a streak must never shrink just because old attempts were trimmed.
  function dayNum(d) { var x = new Date(d); return Math.floor(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 864e5); }
  function readDays() { try { var d = JSON.parse(localStorage.getItem(LSD)); return Array.isArray(d) ? d : []; } catch (e) { return []; } }
  function writeDays(d) { try { localStorage.setItem(LSD, JSON.stringify(d)); } catch (e) {} }
  function allLocalDays() {
    var set = {}; readDays().concat(readLocal().map(function (a) { return dayNum(a.created_at); })).forEach(function (d) { if (isFinite(d)) set[d] = 1; });
    return Object.keys(set).map(Number);
  }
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
    localDays: allLocalDays,

    addAttempt: function (a) {
      a.id = uuid();
      a.created_at = new Date().toISOString();
      var dn = dayNum(a.created_at), had = allLocalDays().indexOf(dn) !== -1;
      var all = readLocal(); all.unshift(a); writeLocal(all);
      var days = readDays(); if (days.indexOf(dn) === -1) { days.push(dn); writeDays(days); }
      a.newDay = !had; // first test of the day on this device (set after saving, so it isn't persisted)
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
            // re-read: a test saved while the upload was in flight must not be overwritten by our stale copy
            var sent = {}; pending.forEach(function (a) { sent[a.id] = 1; });
            var fresh = readLocal(); fresh.forEach(function (a) { if (sent[a.id]) a.synced = true; });
            writeLocal(fresh);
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

    // Every day the account has an attempt (light query: timestamps only).
    fetchDays: function () {
      return getClient().then(function (c) {
        if (!c) return [];
        return c.from('test_attempts').select('created_at').order('created_at', { ascending: false }).limit(5000)
          .then(function (r) { if (r.error) throw r.error; return (r.data || []).map(function (x) { return dayNum(x.created_at); }); });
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
        writeDays([]); // days of the account must not leak into the next guest on a shared device
        return r;
      });
    }
  };
  window.U2Z = U2Z;
})();
