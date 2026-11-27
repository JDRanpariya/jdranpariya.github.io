/* Deck runtime for layouts/deck.njk — layout mode, navigation, stages, video
   playback, timeline layout, hover cards, availability window.
   No dependencies; never writes to the URL. See docs/slides.md. */
(function () {
  "use strict";
  var body = document.body;

  // ---- availability window (front matter `expires`) ----
  var exp = body.dataset.expires;
  if (exp && new Date() >= new Date(exp)) { body.classList.add("is-expired"); return; }

  var deck = document.querySelector(".deck");
  var slides = [].slice.call(document.querySelectorAll(".slide"));
  var S = 0, T = 0;
  function $$(root, sel) { return [].slice.call(root.querySelectorAll(sel)); }
  function fluid() { return body.classList.contains("is-fluid"); }

  // ---- layout mode: scaled 1600x900 canvas, or fluid single column on narrow/portrait screens ----
  function fit() {
    var w = innerWidth, h = innerHeight;
    var isFluid = w < 900 || w / h < 1.15;
    body.classList.toggle("is-fluid", isFluid);
    deck.style.transform = isFluid ? "" : "translate(-50%,-50%) scale(" + Math.min(w / 1600, h / 900) + ")";
    layoutTimelines();
    if (slides.length) render();
  }

  // ---- timeline: linear axis between data-start and data-end ----
  function layoutTimelines() {
    $$(document, ".timeline").forEach(function (tl) {
      var bars = $$(tl, ".tl-bar"), marks = $$(tl, ".tl-mark"), rows = $$(tl, ".tl-row"), axis = tl.querySelector(".tl-axis");
      if (fluid()) {
        rows.concat(bars, marks).forEach(function (el) { el.style.left = el.style.width = el.style.top = ""; });
        $$(tl, ".t").forEach(function (t) { t.style.left = ""; });
        return;
      }
      var d = tl.dataset, L = +d.label || 130, W = (+d.width || 1408) - L - 20, a = +d.start, b = +d.end;
      function x(t) { return L + (t - a) / (b - a) * W; }
      // shrink the row gap when footnotes leave less height, so the last row stays above the axis
      var top = +d.top || 40, gap = +d.gap || 72, last = Math.max.apply(null, rows.map(function (r) { return +r.dataset.y; }));
      if (last > 0) gap = Math.min(gap, (tl.clientHeight - top - 58 - 34) / last);
      rows.forEach(function (r) { r.style.top = top + (+r.dataset.y) * gap + "px"; });
      bars.forEach(function (el) { el.style.left = x(+el.dataset.a) + "px"; el.style.width = x(+el.dataset.b) - x(+el.dataset.a) + "px"; });
      marks.forEach(function (el) { el.style.left = x(+el.dataset.at) + "px"; });
      if (axis && !axis.childElementCount) {
        axis.style.left = L + "px";
        (d.ticks || "").split(",").filter(Boolean).forEach(function (y) {
          var s = document.createElement("span"); s.textContent = y.trim(); s.style.left = x(+y) - L + "px"; axis.appendChild(s);
        });
      }
      // keep labels of bars near the right edge inside the canvas
      $$(tl, ".tl-bar .t").forEach(function (t) {
        t.style.left = ""; var over = t.parentNode.offsetLeft + t.offsetWidth - (L + W + 20); if (over > 0) t.style.left = -over + "px";
      });
    });
  }

  // ---- hover / tap cards: flip left/up when they would leave the slide ----
  function place(el) {
    var pop = el.querySelector(":scope > .pop"); if (!pop || fluid()) return;
    pop.classList.remove("is-left", "is-up");
    var box = (el.closest(".stages") || deck).getBoundingClientRect(), r = pop.getBoundingClientRect();
    if (pop.classList.contains("is-figure")) {
      // figures open to the left of the bar's label, centred on the bar and kept inside the stage
      var er = el.getBoundingClientRect(), k = er.width / (el.offsetWidth || 1) || 1, t = el.querySelector(".t");
      var from = Math.min(er.left, t ? t.getBoundingClientRect().left : er.left);
      var w = pop.offsetWidth, h = pop.offsetHeight;
      var left = Math.max((box.left - er.left) / k + 4, (from - er.left) / k - 24 - w);
      var top = Math.max((box.top - er.top) / k + 4, Math.min(-h / 2, (box.bottom - er.top) / k - 4 - h));
      pop.style.left = left + "px"; pop.style.top = top + "px";
      return;
    }
    if (r.right > box.right - 4) pop.classList.add("is-left");
    if (r.bottom > box.bottom - 4) pop.classList.add("is-up");
  }
  $$(document, ".has-pop").forEach(function (el) {
    el.addEventListener("mouseenter", function () { place(el); });
    el.addEventListener("focus", function () { place(el); });
    el.addEventListener("click", function (e) {
      if (e.target.closest("a")) return;
      var open = !el.classList.contains("is-open");
      $$(document, ".has-pop.is-open").forEach(function (o) { o.classList.remove("is-open"); });
      if (open) { el.classList.add("is-open"); place(el); }
    });
  });

  // ---- stages ----
  function track(i) { return slides[i].querySelector(".track"); }
  function isReveal(i) { var tr = track(i); return tr && tr.classList.contains("is-reveal"); }
  function stagesOf(i) {
    var tr = track(i); if (!tr) return 1;
    if (isReveal(i)) { var m = 0; $$(tr, "[data-step]").forEach(function (e) { m = Math.max(m, +e.dataset.step); }); return m + 1; }
    return tr.children.length;
  }
  slides.forEach(function (sl, i) {
    var dots = sl.querySelector(".dots"); if (!dots) return;
    for (var k = 0; k < stagesOf(i); k++) (function (k) {
      var b = document.createElement("button"); b.type = "button"; b.setAttribute("aria-label", "Step " + (k + 1));
      b.addEventListener("click", function () { go(i, k); }); dots.appendChild(b);
    })(k);
  });

  function render() {
    var sl = slides[S], tr = track(S);
    slides.forEach(function (s, i) { s.classList.toggle("is-active", i === S); s.classList.toggle("is-before", i < S); s.setAttribute("aria-hidden", i === S ? "false" : "true"); });
    if (tr && !isReveal(S)) tr.style.transform = tr.classList.contains("is-vertical") && !fluid() ? "translateY(" + (-T * 100) + "%)" : "translateX(" + (-T * 100) + "%)";
    if (tr) {
      [].forEach.call(tr.children, function (st, k) { st.classList.toggle("is-on", isReveal(S) || k === T); });
      $$(tr, "[data-step]").forEach(function (e) { e.classList.toggle("is-lit", +e.dataset.step <= T); });
    }
    $$(sl, ".dots button").forEach(function (e, k) { e.classList.toggle("is-on", k === T); });
    $$(document, ".has-pop.is-open").forEach(function (o) { if (!sl.contains(o)) o.classList.remove("is-open"); });
    $$(document, "video").forEach(function (v) {
      var st = v.closest(".stage"), on = v.closest(".slide") === sl && (!st || st.classList.contains("is-on"));
      if (on && v.paused) { try { v.currentTime = 0; } catch (e) {} var p = v.play(); if (p && p.catch) p.catch(function () {}); }
      else if (!on && !v.paused) v.pause();
    });
    var count = document.querySelector(".deck-count");
    if (count) count.textContent = String(S + 1).padStart(2, "0") + " / " + String(slides.length).padStart(2, "0");
    var total = 0, done = 0; slides.forEach(function (_, i) { var n = stagesOf(i); total += n; if (i < S) done += n; }); done += T + 1;
    var bar = document.querySelector(".deck-progress"); if (bar) bar.style.width = done / total * 100 + "%";
  }
  function go(s, t) {
    var ns = Math.max(0, Math.min(slides.length - 1, s)), nt = Math.max(0, Math.min(stagesOf(ns) - 1, t));
    if (ns !== S || nt !== T) $$(slides[ns], ".stage").forEach(function (st) { st.scrollTop = 0; });
    S = ns; T = nt; render();
  }
  function next() { if (T < stagesOf(S) - 1) go(S, T + 1); else if (S < slides.length - 1) go(S + 1, 0); }
  function prev() { if (T > 0) go(S, T - 1); else if (S > 0) go(S - 1, stagesOf(S - 1) - 1); }

  // ---- input ----
  addEventListener("keydown", function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var k = e.key;
    if (["ArrowRight", "PageDown", " ", "Enter"].indexOf(k) > -1 || (k === "ArrowDown" && !fluid())) { e.preventDefault(); next(); }
    else if (["ArrowLeft", "PageUp", "Backspace"].indexOf(k) > -1 || (k === "ArrowUp" && !fluid())) { e.preventDefault(); prev(); }
    else if (k === "Home") go(0, 0);
    else if (k === "End") go(slides.length - 1, 0);
    else if (k === "Escape") $$(document, ".has-pop.is-open").forEach(function (o) { o.classList.remove("is-open"); });
    else if (k === "f" || k === "F") { if (!document.fullscreenElement) { if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen(); } else document.exitFullscreen(); }
    else if (k === "c" || k === "C") body.classList.toggle("show-cam");
    else if (k === "r" || k === "R") body.classList.toggle("rec");
  });
  var nb = document.querySelector(".deck-nav.is-next"), pb = document.querySelector(".deck-nav.is-prev");
  if (nb) nb.addEventListener("click", next); if (pb) pb.addEventListener("click", prev);

  // wheel/trackpad: either axis on the canvas; only sideways in fluid mode (vertical scrolls the stage)
  var lock = 0;
  addEventListener("wheel", function (e) {
    var horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    if (fluid() && !horiz) return;
    var d = horiz ? e.deltaX : e.deltaY;
    if (Math.abs(d) < 12) return; e.preventDefault();
    var now = Date.now(); if (now < lock) return; lock = now + 700; d > 0 ? next() : prev();
  }, { passive: false });
  // swipe: sideways always; vertical only on the canvas
  var sx = null, sy = null;
  addEventListener("touchstart", function (e) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  addEventListener("touchend", function (e) {
    if (sx === null) return; var dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) dx < 0 ? next() : prev();
    else if (!fluid() && Math.abs(dy) > 50 && Math.abs(dy) > 1.5 * Math.abs(dx)) dy < 0 ? next() : prev();
  }, { passive: true });

  addEventListener("resize", fit);
  fit();
  go(0, 0);
})();
