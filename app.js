(function () {
  "use strict";

  var CAT = { at: "輔具", ltc: "長照", telehealth: "遠距醫療", smart: "智慧醫療" };
  var WEEK = ["日", "一", "二", "三", "四", "五", "六"];
  var VERIFY = {
    official: "✓ 官方確認",
    tbc: "多方來源一致，待官網確認",
    auto: "自動擷取自官網",
    changed: "⚠ 官網日期有變動",
    tba: "日期待主辦公布"
  };
  var STORE_KEY = "expo-filters-v1";

  var state = { q: "", cats: [], region: "all", status: "active", month: "", country: "" };
  var events = [];

  // 台灣時間的今天（YYYY-MM-DD）
  function todayTW() {
    return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
  }
  var TODAY = todayTW();

  function parse(d) { var p = d.split("-"); return new Date(Date.UTC(+p[0], p[1] - 1, +p[2])); }
  function days(a, b) { return Math.round((parse(b) - parse(a)) / 864e5); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function statusOf(e) {
    if (!e.start) return "tba";
    if (e.end < TODAY) return "ended";
    if (e.start <= TODAY) return "live";
    return "soon";
  }

  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (s) Object.keys(state).forEach(function (k) { if (k in s) state[k] = s[k]; });
    } catch (e) { /* 無法使用儲存空間時使用預設值 */ }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 忽略 */ }
  }

  function matches(e) {
    var st = statusOf(e);
    if (state.status === "active" && !(st === "live" || st === "soon")) return false;
    if (state.status === "tba" && st !== "tba") return false;
    if (state.status === "ended" && st !== "ended") return false;
    if (state.region !== "all" && e.region !== state.region) return false;
    if (state.country && e.country !== state.country) return false;
    if (state.cats.length && !state.cats.some(function (c) { return e.categories.indexOf(c) >= 0; })) return false;
    if (state.month) {
      if (!e.start) return false;
      var m0 = state.month + "-01", m1 = state.month + "-31";
      if (e.end < m0 || e.start > m1) return false;
    }
    if (state.q) {
      var hay = [e.name, e.name_en, e.city, e.country, e.venue, e.organizer, e.notes]
        .concat(e.categories.map(function (c) { return CAT[c]; })).join(" ").toLowerCase();
      var terms = state.q.toLowerCase().split(/\s+/).filter(Boolean);
      if (!terms.every(function (t) { return hay.indexOf(t) >= 0; })) return false;
    }
    return true;
  }

  function fmtDate(e) {
    if (!e.start) return '<div class="tba">日期<br>待公布</div>';
    var a = parse(e.start), b = parse(e.end);
    var same = e.start.slice(0, 7) === e.end.slice(0, 7);
    var d = (a.getUTCMonth() + 1) + "/" + a.getUTCDate() + "–" + (same ? "" : (b.getUTCMonth() + 1) + "/") + b.getUTCDate();
    return '<div class="d">' + d + '</div><div class="w">' + a.getUTCFullYear() + "（" + WEEK[a.getUTCDay()] + "）–（" + WEEK[b.getUTCDay()] + "）</div>";
  }

  function statusBadge(e) {
    var st = statusOf(e);
    if (st === "live") return '<span class="status live">進行中・至 ' + e.end.slice(5).replace("-", "/") + "</span>";
    if (st === "soon") {
      var n = days(TODAY, e.start);
      return '<span class="status soon">' + (n === 1 ? "明天開展" : "還有 " + n + " 天") + "</span>";
    }
    if (st === "tba") return '<span class="status tba">日期待公布</span>';
    return '<span class="status ended">已結束</span>';
  }

  function gcal(e) {
    if (!e.start) return "";
    var end = new Date(parse(e.end).getTime() + 864e5).toISOString().slice(0, 10);
    var p = new URLSearchParams({
      action: "TEMPLATE",
      text: e.name,
      dates: e.start.replace(/-/g, "") + "/" + end.replace(/-/g, ""),
      location: [e.venue, e.city, e.country].filter(Boolean).join(", "),
      details: "官方網站：" + e.url
    });
    return "https://calendar.google.com/calendar/render?" + p.toString();
  }

  function verifyLine(e) {
    var v = e.verification || "tbc";
    var txt = VERIFY[v] || v;
    if (v === "changed" && e.detected_dates) {
      txt += "：官網顯示 " + e.detected_dates[0].replace(/-/g, "/") + "–" + e.detected_dates[1].slice(5).replace("-", "/") + "，請以官網為準";
    }
    var checked = e.check && e.check.checked_at ? "・官網最後檢查 " + e.check.checked_at.slice(0, 10) : "";
    return '<span class="verify ' + esc(v) + '">' + esc(txt) + "</span>" + (checked ? '<span class="region">' + esc(checked) + "</span>" : "");
  }

  function card(e) {
    var st = statusOf(e);
    var facts = [
      ["地點", [e.city, e.country].filter(Boolean).join("・") + (e.venue ? "｜" + e.venue : "")],
      ["主辦", e.organizer],
      ["形式", e.format],
      ["入場", e.admission],
      ["時間", e.hours]
    ].filter(function (f) { return f[1]; });
    var srcs = (e.sources || []).map(function (u, i) {
      var host = "";
      try { host = new URL(u).hostname.replace(/^www\./, ""); } catch (x) { host = "來源" + (i + 1); }
      return '<a href="' + esc(u) + '" target="_blank" rel="noopener">來源：' + esc(host) + "</a>";
    }).join("");
    var cal = gcal(e);
    return (
      '<article class="event' + (st === "ended" ? " is-ended" : "") + '">' +
        '<div class="when">' + fmtDate(e) + "</div>" +
        '<div class="ev-body">' +
          '<div class="ev-top">' + statusBadge(e) +
            e.categories.map(function (c) { return '<span class="tag ' + c + '">' + CAT[c] + "</span>"; }).join("") +
            '<span class="region">' + (e.region === "domestic" ? "國內" : "國外") + "</span>" +
          "</div>" +
          '<h3 class="ev-name">' + esc(e.name) + "</h3>" +
          (e.name_en ? '<div class="ev-en">' + esc(e.name_en) + "</div>" : "") +
          '<dl class="facts">' + facts.map(function (f) { return "<dt>" + f[0] + "</dt><dd>" + esc(f[1]) + "</dd>"; }).join("") + "</dl>" +
          (e.notes ? '<p class="note">' + esc(e.notes) + "</p>" : "") +
          '<div class="ev-top">' + verifyLine(e) + "</div>" +
          '<div class="links">' +
            '<a href="' + esc(e.url) + '" target="_blank" rel="noopener">官方網站 ↗</a>' +
            (cal && st !== "ended" ? '<a href="' + esc(cal) + '" target="_blank" rel="noopener">加入 Google 日曆</a>' : "") +
            srcs +
          "</div>" +
        "</div>" +
      "</article>"
    );
  }

  function render() {
    var list = events.filter(matches);
    var dated = list.filter(function (e) { return e.start && statusOf(e) !== "ended"; })
      .sort(function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; });
    var tba = list.filter(function (e) { return !e.start; });
    var ended = list.filter(function (e) { return statusOf(e) === "ended"; })
      .sort(function (a, b) { return a.start < b.start ? 1 : -1; });

    var html = "";
    var cur = "";
    dated.forEach(function (e) {
      var ym = e.start.slice(0, 7);
      if (ym !== cur) {
        if (cur) html += "</div>";
        cur = ym;
        html += '<div class="month"><h3 class="month-title">' + ym.slice(0, 4) + " 年 " + (+ym.slice(5)) + " 月</h3>";
      }
      html += card(e);
    });
    if (cur) html += "</div>";
    if (tba.length) html += '<div class="month"><h3 class="month-title">日期待主辦公布</h3>' + tba.map(card).join("") + "</div>";
    if (ended.length) html += '<div class="month"><h3 class="month-title">已結束</h3>' + ended.map(card).join("") + "</div>";
    if (!list.length) html = '<p class="empty">沒有符合條件的展覽。試著減少篩選條件，或<button type="button" class="reset" data-reset>清除所有篩選</button>。</p>';

    document.getElementById("list").innerHTML = html;
    document.getElementById("count").textContent = "共 " + list.length + " 檔";
    syncControls();
    save();
  }

  function syncControls() {
    document.querySelectorAll("#f-cat .chip").forEach(function (b) {
      b.setAttribute("aria-pressed", state.cats.indexOf(b.dataset.cat) >= 0 ? "true" : "false");
    });
    document.querySelectorAll("#f-region .chip").forEach(function (b) {
      b.setAttribute("aria-pressed", b.dataset.v === state.region ? "true" : "false");
    });
    document.querySelectorAll("#f-status .chip").forEach(function (b) {
      b.setAttribute("aria-pressed", b.dataset.v === state.status ? "true" : "false");
    });
    document.getElementById("q").value = state.q;
    document.getElementById("f-month").value = state.month;
    document.getElementById("f-country").value = state.country;
  }

  function fillSelects() {
    var months = {};
    events.forEach(function (e) {
      if (!e.start) return;
      var d = parse(e.start), end = parse(e.end);
      while (d <= end) { months[d.toISOString().slice(0, 7)] = 1; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)); }
    });
    var ms = document.getElementById("f-month");
    Object.keys(months).sort().forEach(function (m) {
      ms.insertAdjacentHTML("beforeend", '<option value="' + m + '">' + m.slice(0, 4) + " 年 " + (+m.slice(5)) + " 月</option>");
    });
    var cs = document.getElementById("f-country");
    var countries = {};
    events.forEach(function (e) { countries[e.country] = 1; });
    Object.keys(countries).sort(function (a, b) { return a === "台灣" ? -1 : b === "台灣" ? 1 : a.localeCompare(b, "zh-Hant"); })
      .forEach(function (c) { cs.insertAdjacentHTML("beforeend", '<option value="' + esc(c) + '">' + esc(c) + "</option>"); });
    if (!months[state.month]) state.month = "";
    if (!countries[state.country]) state.country = "";
  }

  function bind() {
    document.getElementById("f-cat").addEventListener("click", function (ev) {
      var b = ev.target.closest(".chip"); if (!b) return;
      var c = b.dataset.cat, i = state.cats.indexOf(c);
      if (i >= 0) state.cats.splice(i, 1); else state.cats.push(c);
      render();
    });
    [["f-region", "region"], ["f-status", "status"]].forEach(function (p) {
      document.getElementById(p[0]).addEventListener("click", function (ev) {
        var b = ev.target.closest(".chip"); if (!b) return;
        state[p[1]] = b.dataset.v; render();
      });
    });
    document.getElementById("q").addEventListener("input", function (ev) { state.q = ev.target.value.trim(); render(); });
    document.getElementById("f-month").addEventListener("change", function (ev) {
      state.month = ev.target.value;
      if (state.month && state.status === "active") state.status = "all";
      render();
    });
    document.getElementById("f-country").addEventListener("change", function (ev) { state.country = ev.target.value; render(); });
    document.addEventListener("click", function (ev) {
      if (ev.target.id === "reset" || ev.target.hasAttribute("data-reset")) {
        state = { q: "", cats: [], region: "all", status: "active", month: "", country: "" };
        render();
      }
    });
  }

  function summary(db) {
    var up = events.filter(function (e) { var s = statusOf(e); return s === "soon" || s === "live"; });
    document.getElementById("updated").textContent = (db.updated_at || "").slice(0, 10).replace(/-/g, "/");
    document.getElementById("n-upcoming").textContent = up.length;
    document.getElementById("n-dom").textContent = up.filter(function (e) { return e.region === "domestic"; }).length;
    document.getElementById("n-intl").textContent = up.filter(function (e) { return e.region === "international"; }).length;
  }

  function renderNews(data) {
    var ul = document.getElementById("news");
    var items = (data && data.items) || [];
    if (!items.length) {
      ul.innerHTML = '<li class="src">新聞會在每日自動更新後出現。</li>';
      return;
    }
    ul.innerHTML = items.slice(0, 12).map(function (n) {
      return '<li><a href="' + esc(n.link) + '" target="_blank" rel="noopener">' + esc(n.title) + "</a>" +
        '<span class="src">' + esc(n.date) + "・" + esc(n.source) + "・" + esc(CAT[n.category] || "") + "</span></li>";
    }).join("");
  }

  function getJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(url + " " + r.status);
      return r.json();
    });
  }

  load();
  bind();
  getJSON("data/events.json").then(function (db) {
    events = db.events;
    fillSelects();
    summary(db);
    render();
  }).catch(function () {
    document.getElementById("list").innerHTML = '<p class="empty">無法載入展覽資料。請重新整理頁面；若持續發生，請稍後再試。</p>';
  });
  getJSON("data/news.json").then(renderNews).catch(function () { renderNews(null); });
})();
