(function () {
  "use strict";

  var CAT = { at: "輔具", ltc: "長期照護", telehealth: "遠距醫療", smart: "智慧醫療" };
  var WEEK = ["日", "一", "二", "三", "四", "五", "六"];
  var VERIFY = {
    official: "官方確認",
    tbc: "待官網確認",
    auto: "自動擷取",
    changed: "日期有變動",
    tba: "待公布"
  };
  var STORE_KEY = "expo-filters-v2";
  var DEFAULT = function () { return { q: "", cats: [], region: "all", status: "active", month: "", country: "" }; };

  var state = DEFAULT();
  var events = [];
  var open = {};

  var TODAY = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); // 台灣時間

  function $(id) { return document.getElementById(id); }
  function parse(d) { var p = d.split("-"); return new Date(Date.UTC(+p[0], p[1] - 1, +p[2])); }
  function days(a, b) { return Math.round((parse(b) - parse(a)) / 864e5); }
  function md(d) { var x = parse(d); return (x.getUTCMonth() + 1) + "/" + x.getUTCDate(); }
  function wd(d) { return WEEK[parse(d).getUTCDay()]; }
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
    } catch (e) { /* 無法使用儲存空間時用預設值 */ }
  }
  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 忽略 */ } }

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
      if (e.end < state.month + "-01" || e.start > state.month + "-31") return false;
    }
    if (state.q) {
      var hay = [e.name, e.name_en, e.city, e.country, e.venue, e.organizer, e.notes]
        .concat(e.categories.map(function (c) { return CAT[c]; })).join(" ").toLowerCase();
      if (!state.q.toLowerCase().split(/\s+/).filter(Boolean).every(function (t) { return hay.indexOf(t) >= 0; })) return false;
    }
    return true;
  }

  function dateCell(e) {
    if (!e.start) return '<div class="tba-text">日期待公布</div>';
    var y = e.start.slice(0, 4);
    var main = e.start === e.end ? y + "/" + md(e.start) : y + "/" + md(e.start) + " – " + md(e.end);
    return '<div class="date-main">' + main + '</div><div class="date-sub">（' + wd(e.start) + "）至（" + wd(e.end) + "）・共 " + (days(e.start, e.end) + 1) + " 天</div>";
  }

  function statusCell(e) {
    var st = statusOf(e);
    if (st === "live") return '<span class="status live">進行中</span>';
    if (st === "soon") {
      var n = days(TODAY, e.start);
      return '<span class="status soon">' + (n === 1 ? "明天開展" : "倒數 " + n + " 天") + "</span>";
    }
    if (st === "tba") return '<span class="status tba">待公布</span>';
    return '<span class="status ended">已結束</span>';
  }

  function gcal(e) {
    if (!e.start) return "";
    var end = new Date(parse(e.end).getTime() + 864e5).toISOString().slice(0, 10);
    var p = new URLSearchParams({
      action: "TEMPLATE", text: e.name,
      dates: e.start.replace(/-/g, "") + "/" + end.replace(/-/g, ""),
      location: [e.venue, e.city, e.country].filter(Boolean).join(", "),
      details: "官方網站：" + e.url
    });
    return "https://calendar.google.com/calendar/render?" + p.toString();
  }

  function verifyHtml(e) {
    var v = e.verification || "tbc";
    var html = '<span class="verify ' + esc(v) + '">' + esc(VERIFY[v] || v) + "</span>";
    if (v === "changed" && e.detected_dates) {
      html += ' <span class="checked">官網顯示 ' + esc(e.detected_dates[0].replace(/-/g, "/")) + " – " + esc(md(e.detected_dates[1])) + "，請以官網為準</span>";
    }
    if (e.check && e.check.checked_at) html += '<div class="checked">系統最後比對官網：' + esc(e.check.checked_at.slice(0, 10).replace(/-/g, "/")) + "</div>";
    return html;
  }

  function detailRow(e) {
    var facts = [
      ["英文名稱", e.name_en],
      ["展覽地點", [e.country, e.city].filter(Boolean).join("・")],
      ["展館", e.venue],
      ["主辦單位", e.organizer],
      ["展覽形式", e.format],
      ["入場資格", e.admission],
      ["開放時間", e.hours],
      ["備註", e.notes]
    ].filter(function (f) { return f[1]; });
    var srcs = (e.sources || []).map(function (u) {
      var host = u;
      try { host = new URL(u).hostname.replace(/^www\./, ""); } catch (x) { /* 保留原網址 */ }
      return '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(host) + "</a>";
    }).join("");
    var cal = statusOf(e) === "ended" ? "" : gcal(e);
    return (
      '<tr class="detail" id="d-' + esc(e.id) + '"' + (open[e.id] ? "" : " hidden") + '><td colspan="6"><div class="detail-grid">' +
        '<dl class="facts">' + facts.map(function (f) { return "<dt>" + f[0] + "</dt><dd>" + esc(f[1]) + "</dd>"; }).join("") + "</dl>" +
        '<div class="detail-side">' +
          '<div class="btns"><a class="btn primary" href="' + esc(e.url) + '" target="_blank" rel="noopener">前往官方網站</a>' +
          (cal ? '<a class="btn" href="' + esc(cal) + '" target="_blank" rel="noopener">加入 Google 日曆</a>' : "") + "</div>" +
          "<div><span class=\"checked\">查證狀態</span><br>" + verifyHtml(e) + "</div>" +
          (srcs ? '<div class="srcs"><span>資料來源</span>' + srcs + "</div>" : "") +
        "</div>" +
      "</div></td></tr>"
    );
  }

  function row(e, alt) {
    var st = statusOf(e);
    return (
      '<tr class="row' + (alt ? " alt" : "") + (st === "ended" ? " is-ended" : "") + '">' +
        '<td class="c-date">' + dateCell(e) + "</td>" +
        '<td class="c-name"><div class="ev-name">' + esc(e.name) + "</div>" +
          (e.name_en ? '<div class="ev-en">' + esc(e.name_en) + "</div>" : "") +
          '<button type="button" class="more" data-id="' + esc(e.id) + '" aria-expanded="' + (open[e.id] ? "true" : "false") + '" aria-controls="d-' + esc(e.id) + '">' + (open[e.id] ? "收合資訊 ▲" : "詳細資訊 ▼") + "</button></td>" +
        '<td class="c-org">' + esc(e.organizer) + "</td>" +
        '<td class="c-cat"><div class="tags">' + e.categories.map(function (c) { return '<span class="tag ' + c + '">' + CAT[c] + "</span>"; }).join("") + "</div></td>" +
        '<td class="c-venue"><div class="venue-city">' + esc([e.country, e.city].join("・")) + '</div><div class="venue-detail">' + esc(e.venue) + "</div></td>" +
        '<td class="c-status">' + statusCell(e) + "</td>" +
      "</tr>" + detailRow(e)
    );
  }

  function render() {
    var list = events.filter(matches);
    var byStart = function (a, b) { return a.start < b.start ? -1 : a.start > b.start ? 1 : 0; };
    var dated = list.filter(function (e) { return e.start && statusOf(e) !== "ended"; }).sort(byStart);
    var tba = list.filter(function (e) { return !e.start; });
    var ended = list.filter(function (e) { return statusOf(e) === "ended"; }).sort(byStart).reverse();

    var html = "", cur = "", i = 0;
    dated.forEach(function (e) {
      var ym = e.start.slice(0, 7);
      if (ym !== cur) { cur = ym; html += '<tr class="month"><td colspan="6">' + ym.slice(0, 4) + " 年 " + (+ym.slice(5)) + " 月</td></tr>"; }
      html += row(e, i++ % 2);
    });
    if (tba.length) {
      html += '<tr class="month"><td colspan="6">日期待主辦單位公布</td></tr>';
      tba.forEach(function (e) { html += row(e, i++ % 2); });
    }
    if (ended.length) {
      html += '<tr class="month"><td colspan="6">已結束</td></tr>';
      ended.forEach(function (e) { html += row(e, i++ % 2); });
    }
    if (!list.length) html = '<tr><td colspan="6" class="empty">沒有符合條件的展覽。請調整篩選條件，或按「清除篩選」。</td></tr>';

    $("rows").innerHTML = html;
    $("count").textContent = "共 " + list.length + " 檔展覽";
    sync();
    save();
  }

  function sync() {
    document.querySelectorAll("#f-cat .chip").forEach(function (b) {
      b.setAttribute("aria-pressed", state.cats.indexOf(b.dataset.cat) >= 0 ? "true" : "false");
    });
    document.querySelectorAll(".tab").forEach(function (b) {
      b.setAttribute("aria-selected", b.dataset.v === state.region ? "true" : "false");
    });
    $("q").value = state.q;
    $("f-month").value = state.month;
    $("f-country").value = state.country;
    $("f-status").value = state.status;
  }

  function fillSelects() {
    var months = {}, countries = {};
    events.forEach(function (e) {
      countries[e.country] = 1;
      if (!e.start) return;
      var d = parse(e.start), end = parse(e.end);
      while (d <= end) { months[d.toISOString().slice(0, 7)] = 1; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)); }
    });
    Object.keys(months).sort().forEach(function (m) {
      $("f-month").insertAdjacentHTML("beforeend", '<option value="' + m + '">' + m.slice(0, 4) + " 年 " + (+m.slice(5)) + " 月</option>");
    });
    Object.keys(countries).sort(function (a, b) { return a === "台灣" ? -1 : b === "台灣" ? 1 : a.localeCompare(b, "zh-Hant"); })
      .forEach(function (c) { $("f-country").insertAdjacentHTML("beforeend", '<option value="' + esc(c) + '">' + esc(c) + "</option>"); });
    if (!months[state.month]) state.month = "";
    if (!countries[state.country]) state.country = "";
  }

  function bind() {
    $("f-cat").addEventListener("click", function (ev) {
      var b = ev.target.closest(".chip"); if (!b) return;
      var i = state.cats.indexOf(b.dataset.cat);
      if (i >= 0) state.cats.splice(i, 1); else state.cats.push(b.dataset.cat);
      render();
    });
    document.querySelector(".tabs").addEventListener("click", function (ev) {
      var b = ev.target.closest(".tab"); if (!b) return;
      state.region = b.dataset.v; render();
    });
    $("q").addEventListener("input", function (ev) { state.q = ev.target.value.trim(); render(); });
    $("f-month").addEventListener("change", function (ev) {
      state.month = ev.target.value;
      if (state.month && state.status === "active") state.status = "all";
      render();
    });
    $("f-country").addEventListener("change", function (ev) { state.country = ev.target.value; render(); });
    $("f-status").addEventListener("change", function (ev) { state.status = ev.target.value; render(); });
    $("reset").addEventListener("click", function () { state = DEFAULT(); render(); });
    $("rows").addEventListener("click", function (ev) {
      var b = ev.target.closest(".more"); if (!b) return;
      var id = b.dataset.id;
      open[id] = !open[id];
      $("d-" + id).hidden = !open[id];
      b.setAttribute("aria-expanded", open[id] ? "true" : "false");
      b.textContent = open[id] ? "收合資訊 ▲" : "詳細資訊 ▼";
    });
  }

  function summary(db) {
    var up = events.filter(function (e) { var s = statusOf(e); return s === "soon" || s === "live"; });
    var upd = (db.updated_at || "").slice(0, 10).replace(/-/g, "/");
    $("updated").textContent = upd;
    $("updated-foot").textContent = upd;
    $("n-upcoming").textContent = up.length;
    $("n-dom").textContent = up.filter(function (e) { return e.region === "domestic"; }).length;
    $("n-intl").textContent = up.filter(function (e) { return e.region === "international"; }).length;
    $("n-tba").textContent = events.filter(function (e) { return !e.start; }).length;
  }

  function renderNews(data) {
    var items = (data && data.items) || [];
    $("news-list").innerHTML = items.length
      ? items.slice(0, 12).map(function (n) {
          return '<li><span class="nd">' + esc((n.date || "").replace(/-/g, "/")) + '</span><div><a href="' + esc(n.link) + '" target="_blank" rel="noopener">' + esc(n.title) + '</a><div class="ns">' + esc(n.source) + "・" + esc(CAT[n.category] || "") + "</div></div></li>";
        }).join("")
      : '<li><span class="nd">—</span><div class="ns">新聞於每日自動更新時彙整，網站部署並完成第一次更新後即會顯示。</div></li>';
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
    $("rows").innerHTML = '<tr><td colspan="6" class="empty">無法載入展覽資料，請重新整理頁面。</td></tr>';
  });
  getJSON("data/news.json").then(renderNews).catch(function () { renderNews(null); });
})();
