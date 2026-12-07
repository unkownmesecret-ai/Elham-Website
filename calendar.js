/* calendar.js - calendar, lecture schedule and reminder popups.
   Add this line before </body> in index.html:  <script src="calendar.js"></script>
   It uses the same login as the site and the same Supabase project. */
(function () {
  "use strict";
  var SB_URL = "https://wqljcztreeapiddakcan.supabase.co";
  var SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndxbGpjenRyZWVhcGlkZGFrY2FuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NjI3NjQsImV4cCI6MjExMjEzODc2NH0.c8MoTbIOUZrUtoqizIkkPcgM2hL1cKHAeudFd1MUV0g";
  var TOKEN_KEY = "study_token";
  var DAY = 864e5;
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var COLORS = ["#e23636", "#f0b429", "#1f6fe0", "#2fb36d", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316"];

  // ---------- pure helpers (also used by the test) ----------
  // Start times of an event that fall between `from` and `to` (Dates). Weekly events keep their wall-clock time.
  function occurrencesNear(ev, from, to) {
    var first = new Date(ev.starts_at);
    if (!ev.repeat_weekly) return first >= from && first <= to ? [first] : [];
    var out = [];
    var est = Math.floor((from - first) / (7 * DAY));
    for (var k = Math.max(0, est - 1); k <= est + 2; k++) {
      var d = new Date(first);
      d.setDate(first.getDate() + 7 * k);
      if (d >= from && d <= to) out.push(d);
    }
    return out;
  }
  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function occurrencesOn(ev, day) {
    var first = new Date(ev.starts_at);
    var d0 = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    var f0 = new Date(first.getFullYear(), first.getMonth(), first.getDate());
    var diff = Math.round((d0 - f0) / DAY);
    var ok = ev.repeat_weekly ? diff >= 0 && diff % 7 === 0 : diff === 0;
    if (!ok) return [];
    return [new Date(day.getFullYear(), day.getMonth(), day.getDate(), first.getHours(), first.getMinutes())];
  }
  function pad(n) { return String(n).padStart(2, "0"); }
  function fmtSpan(ms) {
    var s = Math.abs(Math.round(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return (h ? h + ":" + pad(m) : m) + ":" + pad(s % 60);
  }
  function fmtTime(d) { return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function toLocalInput(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + fmtTime(d); }

  if (typeof module !== "undefined" && module.exports) { module.exports = { occurrencesNear: occurrencesNear, occurrencesOn: occurrencesOn, fmtSpan: fmtSpan }; return; }

  // ---------- plumbing ----------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  var token = function () { return localStorage.getItem(TOKEN_KEY); };
  function rpc(name, args) {
    return fetch(SB_URL + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: "Bearer " + SB_KEY },
      body: JSON.stringify(args)
    }).then(function (res) {
      return res.text().then(function (t) {
        var data = null;
        try { data = t ? JSON.parse(t) : null; } catch (e) {}
        if (!res.ok) throw new Error((data && data.message) || "Something went wrong");
        return data;
      });
    });
  }

  var CSS = [
    ".cal-btn{font:inherit;color:var(--text,#f1f1f4);background:transparent;border:1px solid #3a3d4a;border-radius:8px;padding:8px 14px;cursor:pointer;transition:transform .1s,box-shadow .1s}",
    ".cal-btn:hover{transform:translateY(-1px);box-shadow:0 5px 14px rgba(0,0,0,.45);border-color:var(--red,#e23636)}",
    ".cal-btn.main{background:var(--red,#e23636);border-color:#b82727;color:#fff;font-weight:700}",
    ".cal-dock{position:fixed;top:10px;right:10px;z-index:25;display:flex;gap:8px}",
    ".cal-ov{position:fixed;inset:0;z-index:26;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(0,0,0,.72);overflow:auto}",
    ".cal-card{width:100%;max-width:820px;max-height:90vh;overflow:auto;padding:22px;color:var(--text,#f1f1f4);background:var(--panel,#181a21);border:1px solid #2a2d38;border-top:3px solid var(--red,#e23636);border-radius:14px;box-shadow:0 14px 40px rgba(0,0,0,.55);animation:calpop .25s ease both}",
    ".cal-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}",
    ".cal-head h2{margin:0;flex:1;font-size:26px;color:var(--gold,#f0b429);font-family:Bangers,Impact,sans-serif;letter-spacing:1.5px;font-weight:400}",
    ".cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:5px}",
    ".cal-dow{text-align:center;font-size:13px;color:var(--muted,#9a9eab);padding:4px 0}",
    ".cal-day{min-height:62px;padding:5px;border:1px solid #2a2d38;border-radius:8px;background:rgba(255,255,255,.025);cursor:pointer;font:inherit;color:inherit;text-align:left;display:flex;flex-direction:column;gap:3px}",
    ".cal-day:hover{border-color:var(--gold,#f0b429)}.cal-day.dim{opacity:.4}.cal-day.today{border-color:var(--red,#e23636)}.cal-day.sel{background:rgba(226,54,54,.16)}",
    ".cal-dots{display:flex;flex-wrap:wrap;gap:3px}.cal-dot{width:9px;height:9px;border-radius:50%}",
    ".cal-list{margin-top:14px;display:grid;gap:8px}",
    ".cal-item{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid #2a2d38;border-left:5px solid var(--c,#e23636);border-radius:10px;background:rgba(255,255,255,.03)}",
    ".cal-item .grow{flex:1;min-width:0}.cal-item b{display:block}.cal-sub{color:var(--muted,#9a9eab);font-size:14px;overflow-wrap:anywhere}",
    ".cal-form{display:grid;gap:10px;margin-top:14px;padding:14px;border:1px solid #2a2d38;border-radius:12px;background:rgba(255,255,255,.03)}",
    ".cal-form label{display:grid;gap:4px;font-size:14px;color:var(--muted,#9a9eab)}",
    ".cal-form input,.cal-form textarea,.cal-form select{font:inherit;color:var(--text,#f1f1f4);background:var(--bg,#0e0f13);border:1px solid #2a2d38;border-radius:8px;padding:8px 10px;width:100%}",
    ".cal-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}",
    ".cal-sw{display:flex;gap:7px;flex-wrap:wrap}.cal-sw button{width:24px;height:24px;border-radius:50%;border:2px solid #000;cursor:pointer;padding:0}.cal-sw button.on{outline:3px solid var(--gold,#f0b429);outline-offset:1px}",
    ".cal-err{color:#ff7b7b;min-height:18px;font-size:14px}",
    ".cal-week{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:8px}",
    ".cal-col{padding:10px;border:1px solid #2a2d38;border-radius:12px;background:rgba(255,255,255,.025);display:grid;gap:8px;align-content:start}",
    ".cal-col h3{margin:0;font-size:18px;color:var(--gold,#f0b429);font-family:Bangers,Impact,sans-serif;letter-spacing:1.5px;font-weight:400}",
    ".cal-lec{padding:8px 10px;border-left:4px solid var(--c,#1f6fe0);border-radius:8px;background:rgba(255,255,255,.04);cursor:pointer}",
    ".cal-toasts{position:fixed;right:14px;top:64px;z-index:30;width:min(350px,92vw);max-height:calc(100vh - 80px);overflow:auto;display:flex;flex-direction:column;gap:10px;pointer-events:none}",
    ".cal-toast{pointer-events:auto;padding:12px 14px;color:var(--text,#f1f1f4);background:var(--panel,#181a21);border:1px solid #2a2d38;border-left:6px solid var(--c,#e23636);border-radius:12px;box-shadow:0 10px 28px rgba(0,0,0,.55);animation:calslide .35s cubic-bezier(.2,1.3,.4,1) both}",
    ".cal-toast.late{border-color:var(--red,#e23636);animation:calslide .35s both,calpulse 1.6s ease-in-out infinite}",
    ".cal-toast b{display:block;font-size:19px}.cal-count{font-size:26px;font-weight:700;color:var(--gold,#f0b429);font-variant-numeric:tabular-nums}",
    ".cal-toast .cal-sub{margin:2px 0 6px}.cal-acts{display:flex;gap:6px;flex-wrap:wrap}.cal-acts .cal-btn{padding:5px 10px;font-size:14px}",
    "@keyframes calpop{from{transform:scale(.94);opacity:0}to{transform:none;opacity:1}}",
    "@keyframes calslide{from{transform:translateX(60px);opacity:0}to{transform:none;opacity:1}}",
    "@keyframes calpulse{50%{box-shadow:0 0 0 3px rgba(226,54,54,.45),0 10px 28px rgba(0,0,0,.55)}}",
    "@media (prefers-reduced-motion:reduce){.cal-card,.cal-toast{animation:none!important}}"
  ].join("\n");

  // ---------- state ----------
  var events = [];
  var dismissed = new Set(JSON.parse(localStorage.getItem("cal_dismissed") || "[]"));
  var snooze = {}, hiddenUntil = {}, seen = {}, toastEls = {};
  var lastMinute = 0, engine = null, refresher = null, lastTok = null;
  var soundOn = localStorage.getItem("cal_sound") !== "off";
  var modal = null, cursor = new Date(), selected = new Date();

  function saveDismissed() {
    var cutoff = Date.now() - 3 * DAY;
    dismissed = new Set(Array.from(dismissed).filter(function (k) { return Number(k.split("|")[1]) > cutoff; }));
    localStorage.setItem("cal_dismissed", JSON.stringify(Array.from(dismissed)));
  }
  function loadEvents() {
    return rpc("list_events", { p_token: token() }).then(function (list) { events = list || []; tick(); if (modal) modal.redraw(); }).catch(function () {});
  }

  // ---------- sound + desktop notification ----------
  var ctx = null;
  function chime() {
    if (!soundOn) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === "suspended") ctx.resume();
      [[880, 0], [1175, 0.18]].forEach(function (p) {
        var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + p[1];
        o.type = "triangle"; o.frequency.value = p[0];
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
        o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.32);
      });
    } catch (e) {}
  }
  function desktopNotify(list) {
    if (!document.hidden || !window.Notification || Notification.permission !== "granted") return;
    try { new Notification(list.length > 1 ? list.length + " reminders" : list[0].ev.title, { body: list.map(function (a) { return a.ev.title; }).join(", ") }); } catch (e) {}
  }

  // ---------- reminder engine ----------
  function tick() {
    var now = Date.now(), active = [];
    events.forEach(function (ev) {
      if (ev.done && !ev.repeat_weekly) return;
      occurrencesNear(ev, new Date(now - ev.remind_after * 60000), new Date(now + ev.remind_before * 60000)).forEach(function (d) {
        var key = ev.id + "|" + d.getTime();
        if (dismissed.has(key) || (snooze[key] || 0) > now) return;
        active.push({ ev: ev, d: d, key: key });
      });
    });
    var box = document.getElementById("cal-toasts");
    if (!box) return;
    var live = {}, fresh = false;
    active.forEach(function (a) {
      live[a.key] = true;
      var t = toastEls[a.key];
      if (!t) { t = toastEls[a.key] = buildToast(a); box.appendChild(t.root); }
      if (!seen[a.key]) { seen[a.key] = true; fresh = true; }
      var diff = a.d.getTime() - now, lec = a.ev.kind === "lecture";
      t.count.textContent = diff > 0
        ? (lec ? "Starts in " : "Due in ") + fmtSpan(diff)
        : (lec ? "Started " + fmtSpan(diff) + " ago" : "Overdue by " + fmtSpan(diff));
      t.root.classList.toggle("late", diff <= 0);
      t.root.style.display = (hiddenUntil[a.key] || 0) > now ? "none" : "";
    });
    Object.keys(toastEls).forEach(function (k) {
      if (!live[k]) { toastEls[k].root.remove(); delete toastEls[k]; delete hiddenUntil[k]; }
    });
    var m = Math.floor(now / 60000);
    if (m !== lastMinute) {
      lastMinute = m;
      var shown = active.filter(function (a) { return !((hiddenUntil[a.key] || 0) > now); });
      if (shown.length && !fresh) { chime(); desktopNotify(shown); }
    }
    if (fresh) { chime(); desktopNotify(active.filter(function (a) { return !((hiddenUntil[a.key] || 0) > now); })); }
  }

  function buildToast(a) {
    var root = el("div", "cal-toast");
    root.style.setProperty("--c", a.ev.color || (a.ev.kind === "lecture" ? "#1f6fe0" : "#e23636"));
    root.appendChild(el("b", "", (a.ev.kind === "lecture" ? "Lecture: " : "") + a.ev.title));
    var when = el("div", "cal-sub", fmtTime(a.d) + (a.ev.details ? "  -  " + a.ev.details : ""));
    var count = el("div", "cal-count");
    var acts = el("div", "cal-acts");
    var done = el("button", "cal-btn main", "Done"); done.type = "button";
    done.addEventListener("click", function () {
      if (a.ev.repeat_weekly) { dismissed.add(a.key); saveDismissed(); tick(); }
      else { a.ev.done = true; tick(); rpc("set_event_done", { p_token: token(), p_id: a.ev.id, p_done: true }).catch(function () { a.ev.done = false; }); }
    });
    var sn = el("button", "cal-btn", "Snooze 10 min"); sn.type = "button";
    sn.addEventListener("click", function () { snooze[a.key] = Date.now() + 10 * 60000; tick(); });
    var hide = el("button", "cal-btn", "Hide"); hide.type = "button"; hide.title = "Hides until the next minute reminder";
    hide.addEventListener("click", function () { hiddenUntil[a.key] = (Math.floor(Date.now() / 60000) + 1) * 60000; tick(); });
    acts.append(done, sn, hide);
    root.append(when, count, acts);
    return { root: root, count: count };
  }

  // ---------- modals ----------
  function closeModal() { if (modal) { modal.ov.remove(); modal = null; } }
  function openModal(title, draw) {
    closeModal();
    var ov = el("div", "cal-ov"), card = el("div", "cal-card");
    var head = el("div", "cal-head"); head.appendChild(el("h2", "", title));
    var snd = el("button", "cal-btn", soundOn ? "Chime: on" : "Chime: off"); snd.type = "button";
    snd.addEventListener("click", function () { soundOn = !soundOn; localStorage.setItem("cal_sound", soundOn ? "on" : "off"); snd.textContent = soundOn ? "Chime: on" : "Chime: off"; chime(); });
    var x = el("button", "cal-btn", "Close"); x.type = "button"; x.addEventListener("click", closeModal);
    head.append(snd, x);
    var body = el("div");
    card.append(head, body); ov.appendChild(card);
    ov.addEventListener("click", function (e) { if (e.target === ov) closeModal(); });
    document.body.appendChild(ov);
    modal = { ov: ov, redraw: function () { body.textContent = ""; draw(body); } };
    modal.redraw();
  }
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeModal(); });

  function swatches(initial, onPick) {
    var row = el("div", "cal-sw"), cur = initial;
    COLORS.forEach(function (c) {
      var b = el("button"); b.type = "button"; b.style.background = c; b.dataset.c = c; b.title = c;
      b.addEventListener("click", function () { cur = c; Array.from(row.children).forEach(function (n) { n.classList.toggle("on", n.dataset.c === cur); }); onPick(c); });
      if (c === cur) b.classList.add("on");
      row.appendChild(b);
    });
    return row;
  }
  function field(label, input) { var l = el("label", "", label); l.appendChild(input); return l; }
  function input(type, value, extra) { var i = el("input"); i.type = type; i.value = value; if (extra) Object.keys(extra).forEach(function (k) { i[k] = extra[k]; }); return i; }

  // One form for events and lectures. ev = existing event (edit) or null; opts = {lecture, date}
  function eventForm(host, ev, opts) {
    var lecture = opts.lecture || (ev && ev.kind === "lecture");
    var first = ev ? new Date(ev.starts_at) : (opts.date || new Date());
    if (!ev) { first = new Date(first); if (!opts.date || lecture) first.setMinutes(0, 0, 0); if (!lecture && opts.date) first.setHours(9, 0, 0, 0); }
    var color = (ev && ev.color) || (lecture ? "#1f6fe0" : COLORS[0]);
    var form = el("div", "cal-form");
    form.appendChild(el("b", "", (ev ? "Edit " : "Add ") + (lecture ? "lecture" : "event")));
    var title = input("text", ev ? ev.title : "", { maxLength: 120, placeholder: lecture ? "e.g. Calculus II" : "e.g. Assignment deadline" });
    var details = el("textarea"); details.rows = 2; details.maxLength = 1000; details.placeholder = lecture ? "Room, professor..." : "Details"; details.value = ev ? ev.details : "";
    form.append(field("Title", title), field(lecture ? "Room / notes" : "Details", details));
    var when, day, time, weekly;
    if (lecture) {
      day = el("select"); DAYS.forEach(function (d, i) { var o = el("option", "", d); o.value = i; day.appendChild(o); }); day.value = String(first.getDay());
      time = input("time", fmtTime(first));
      var r = el("div", "cal-row"); r.append(field("Weekday", day), field("Start time", time)); form.appendChild(r);
    } else {
      when = input("datetime-local", toLocalInput(first));
      weekly = input("checkbox", ""); weekly.checked = !!(ev && ev.repeat_weekly); weekly.style.width = "auto";
      var wl = el("label", "", "Repeats every week "); wl.style.display = "flex"; wl.style.alignItems = "center"; wl.style.gap = "8px"; wl.appendChild(weekly);
      form.append(field("Date and time (the deadline or start)", when), wl);
    }
    var before = input("number", ev ? ev.remind_before : (lecture ? 10 : 30), { min: 0, max: 1440 });
    var after = input("number", ev ? ev.remind_after : (lecture ? 5 : 15), { min: 0, max: 1440 });
    var rr = el("div", "cal-row"); rr.append(field("Remind every minute starting (min before)", before), field("...and keep reminding (min after)", after)); form.appendChild(rr);
    form.appendChild(field("Color", swatches(color, function (c) { color = c; })));
    var err = el("div", "cal-err"); form.appendChild(err);
    var acts = el("div", "cal-acts");
    var save = el("button", "cal-btn main", "Save"); save.type = "button";
    var cancel = el("button", "cal-btn", "Cancel"); cancel.type = "button";
    cancel.addEventListener("click", function () { form.remove(); });
    save.addEventListener("click", function () {
      var start;
      if (lecture) {
        var t = (time.value || "09:00").split(":"), base = new Date(first);
        var shift = (Number(day.value) - base.getDay() + 7) % 7;
        start = new Date(base.getFullYear(), base.getMonth(), base.getDate() + shift, Number(t[0]), Number(t[1]));
        if (!ev && start.getTime() < Date.now() - 6 * DAY) start = new Date(start.getTime() + 7 * DAY);
      } else {
        start = new Date(when.value);
      }
      if (isNaN(start.getTime())) { err.textContent = "Pick a date and time."; return; }
      var args = { p_title: title.value, p_details: details.value, p_starts_at: start.toISOString(), p_kind: lecture ? "lecture" : "event",
        p_repeat_weekly: lecture ? true : weekly.checked, p_remind_before: Number(before.value) || 0, p_remind_after: Number(after.value) || 0, p_color: color };
      save.disabled = true;
      var call = ev ? rpc("update_event", Object.assign({ p_token: token(), p_id: ev.id }, args)) : rpc("create_event", Object.assign({ p_token: token() }, args));
      call.then(function () {
        if (window.Notification && Notification.permission === "default") Notification.requestPermission();
        return loadEvents();
      }).catch(function (e) { err.textContent = e.message; save.disabled = false; });
    });
    acts.append(save, cancel); form.appendChild(acts);
    host.appendChild(form);
    title.focus();
  }

  function itemRow(ev, d, redo) {
    var row = el("div", "cal-item"); row.style.setProperty("--c", ev.color || "#e23636");
    var g = el("div", "grow");
    g.appendChild(el("b", "", fmtTime(d) + "  " + ev.title + (ev.kind === "lecture" ? "  (lecture)" : "") + (ev.done && !ev.repeat_weekly ? "  (done)" : "")));
    if (ev.details) g.appendChild(el("div", "cal-sub", ev.details));
    g.appendChild(el("div", "cal-sub", "Reminders: " + ev.remind_before + " min before, " + ev.remind_after + " min after" + (ev.repeat_weekly ? ", weekly" : "")));
    var edit = el("button", "cal-btn", "Edit"); edit.type = "button";
    edit.addEventListener("click", function () { eventForm(row.parentNode.parentNode, ev, {}); });
    var del = el("button", "cal-btn", "Delete"); del.type = "button";
    del.addEventListener("click", function () {
      if (!confirm("Delete \"" + ev.title + "\"" + (ev.repeat_weekly ? " and all its repeats" : "") + "?")) return;
      rpc("delete_event", { p_token: token(), p_id: ev.id }).then(loadEvents).catch(function () {});
    });
    row.append(g, edit, del);
    return row;
  }

  // ---------- calendar view ----------
  function openCalendar() {
    openModal("Calendar", function (body) {
      var nav = el("div", "cal-head");
      var prev = el("button", "cal-btn", "\u2039"), next = el("button", "cal-btn", "\u203A"), today = el("button", "cal-btn", "Today");
      [prev, next, today].forEach(function (b) { b.type = "button"; });
      var label = el("b", "", cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })); label.style.flex = "1"; label.style.fontSize = "20px";
      prev.addEventListener("click", function () { cursor = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1); modal.redraw(); });
      next.addEventListener("click", function () { cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1); modal.redraw(); });
      today.addEventListener("click", function () { cursor = new Date(); selected = new Date(); modal.redraw(); });
      nav.append(prev, label, today, next); body.appendChild(nav);
      var grid = el("div", "cal-grid");
      DAYS.forEach(function (d) { grid.appendChild(el("div", "cal-dow", d)); });
      var start = new Date(cursor.getFullYear(), cursor.getMonth(), 1 - new Date(cursor.getFullYear(), cursor.getMonth(), 1).getDay());
      for (var i = 0; i < 42; i++) {
        (function (day) {
          var cell = el("button", "cal-day" + (day.getMonth() !== cursor.getMonth() ? " dim" : "") + (sameDay(day, new Date()) ? " today" : "") + (sameDay(day, selected) ? " sel" : ""));
          cell.type = "button"; cell.appendChild(el("span", "", String(day.getDate())));
          var dots = el("div", "cal-dots");
          events.forEach(function (ev) { if (occurrencesOn(ev, day).length) { var dot = el("i", "cal-dot"); dot.style.background = ev.color || "#e23636"; dots.appendChild(dot); } });
          cell.appendChild(dots);
          cell.addEventListener("click", function () { selected = day; modal.redraw(); });
          grid.appendChild(cell);
        })(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
      }
      body.appendChild(grid);
      var h = el("div", "cal-head"); h.style.marginTop = "16px";
      var t = el("b", "", selected.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })); t.style.flex = "1"; t.style.fontSize = "19px";
      var add = el("button", "cal-btn main", "+ Add event"); add.type = "button";
      add.addEventListener("click", function () { eventForm(body, null, { date: selected }); });
      h.append(t, add); body.appendChild(h);
      var list = el("div", "cal-list"), n = 0;
      events.forEach(function (ev) {
        occurrencesOn(ev, selected).forEach(function (d) { n++; list.appendChild(itemRow(ev, d)); });
      });
      if (!n) list.appendChild(el("div", "cal-sub", "Nothing planned for this day."));
      var wrap = el("div"); wrap.appendChild(list); body.appendChild(wrap);
    });
  }

  // ---------- lecture schedule view ----------
  function openSchedule() {
    openModal("Lecture schedule", function (body) {
      var add = el("button", "cal-btn main", "+ Add lecture"); add.type = "button";
      add.addEventListener("click", function () { eventForm(body, null, { lecture: true }); });
      var bar = el("div", "cal-head"), note = el("div", "cal-sub", "Lectures repeat every week and remind you every minute before and after they start.");
      note.style.flex = "1"; bar.append(note, add);
      body.appendChild(bar);
      var week = el("div", "cal-week");
      [1, 2, 3, 4, 5, 6, 0].forEach(function (wd) {
        var col = el("div", "cal-col"); col.appendChild(el("h3", "", DAYS[wd]));
        var items = events.filter(function (e) { return e.kind === "lecture" && new Date(e.starts_at).getDay() === wd; })
          .sort(function (a, b) { var x = new Date(a.starts_at), y = new Date(b.starts_at); return (x.getHours() * 60 + x.getMinutes()) - (y.getHours() * 60 + y.getMinutes()); });
        if (!items.length) col.appendChild(el("div", "cal-sub", "Free"));
        items.forEach(function (ev) {
          var d = new Date(ev.starts_at), c = el("div", "cal-lec"); c.style.setProperty("--c", ev.color || "#1f6fe0");
          c.appendChild(el("b", "", fmtTime(d) + " " + ev.title));
          if (ev.details) c.appendChild(el("div", "cal-sub", ev.details));
          c.title = "Click to edit";
          c.addEventListener("click", function () { eventForm(body, ev, {}); });
          col.appendChild(c);
        });
        week.appendChild(col);
      });
      body.appendChild(week);
    });
  }

  // ---------- mount / unmount when logged in or out ----------
  function mount() {
    if (!document.getElementById("cal-style")) { var s = el("style"); s.id = "cal-style"; s.textContent = CSS; document.head.appendChild(s); }
    if (!document.getElementById("cal-toasts")) { var t = el("div", "cal-toasts"); t.id = "cal-toasts"; document.body.appendChild(t); }
    if (!document.getElementById("cal-btn-cal")) {
      var b1 = el("button", "cal-btn", "Calendar"), b2 = el("button", "cal-btn", "Schedule");
      b1.id = "cal-btn-cal"; b2.id = "cal-btn-sch"; b1.type = b2.type = "button";
      b1.addEventListener("click", openCalendar); b2.addEventListener("click", openSchedule);
      var anchor = document.getElementById("stats-btn");
      if (anchor && anchor.parentNode) { anchor.parentNode.insertBefore(b2, anchor); anchor.parentNode.insertBefore(b1, b2); }
      else { var dock = el("div", "cal-dock"); dock.id = "cal-dock"; dock.append(b1, b2); document.body.appendChild(dock); }
    }
    loadEvents();
    if (!engine) engine = setInterval(tick, 1000);
    if (!refresher) refresher = setInterval(loadEvents, 5 * 60000);
  }
  function unmount() {
    clearInterval(engine); clearInterval(refresher); engine = refresher = null;
    ["cal-btn-cal", "cal-btn-sch", "cal-dock", "cal-toasts"].forEach(function (id) { var n = document.getElementById(id); if (n) n.remove(); });
    closeModal(); events = []; toastEls = {}; seen = {};
  }
  // The site's top bar is rebuilt when you log in, so re-check every couple of seconds
  setInterval(function () {
    var tok = token();
    if (tok !== lastTok) {
      lastTok = tok;
      if (!tok) { unmount(); return; }
      rpc("get_me", { p_token: tok }).then(function (me) { if (me) mount(); else unmount(); }).catch(function () {});
    } else if (tok && !document.getElementById("cal-btn-cal") && document.getElementById("stats-btn")) {
      mount();
    }
  }, 1500);
})();
