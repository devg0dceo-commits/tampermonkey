// ==UserScript==
// @name         DEV/g0d AnimeRuka [ลบโฆษณา]
// @namespace    FREELOADING
// @version      1.0.0
// @description  DEV/g0d - AnimeRuka CLEAN ads
// @author       DEV/g0d
// @match        *://animeruka.com/*
// @match        *://*.animeruka.com/*
// @icon         https://animeruka.com/favicon.ico
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==

(function () {
  "use strict";

  var AD_API = "player24k.com/api/ads";

  var nativeFetch = window.fetch;
  if (typeof nativeFetch === "function") {
    window.fetch = function (input) {
      var url = typeof input === "string" ? input : (input && input.url) || "";
      if (url.indexOf(AD_API) !== -1) {
        return Promise.resolve(
          new Response(JSON.stringify({ ads: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" }
          })
        );
      }
      return nativeFetch.apply(this, arguments);
    };
  }

  if (window.XMLHttpRequest) {
    var nativeOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      if (typeof url === "string" && url.indexOf(AD_API) !== -1) {
        arguments[1] = "about:blank";
      }
      return nativeOpen.apply(this, arguments);
    };
  }

  var AD_SELECTOR = [
    "#ad-group-a",
    "#ad-group-b",
    ".ar-adgrid",
    ".ar-adcol",
    "img.animeruka-banner",
    "[data-ar-idx]",
    "[data-ar-float]",
    "#box-side-l",
    "#box-side-r",
    "#box-footer-fix",
    "#slider-b",
    "aside#ai_widget-3",
    ".widget_ai_widget",
    "ins.adsbygoogle",
    "iframe[id^='google_ads_iframe']"
  ].join(",");

  var WRAP_SELECTOR = ".code-block-4,.code-block-6,.code-block-10,.code-block-11";

  var CSS =
    AD_SELECTOR + "," + WRAP_SELECTOR +
    "{display:none!important;visibility:hidden!important;height:0!important;" +
    "width:0!important;overflow:hidden!important;pointer-events:none!important}";

  var STYLE_ID = "ar-adclean-css";

  function injectCss() {
    if (document.getElementById(STYLE_ID)) return;
    var host = document.head || document.documentElement;
    if (!host) return;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = CSS;
    host.appendChild(style);
  }

  function sweep() {
    var killed = 0;

    var ads = document.querySelectorAll(AD_SELECTOR);
    for (var i = 0; i < ads.length; i++) {
      ads[i].remove();
      killed++;
    }

    var blocks = document.querySelectorAll(".code-block");
    for (var j = 0; j < blocks.length; j++) {
      var el = blocks[j];
      if (!el.innerText.trim() && !el.querySelector("img,video,iframe,script,a")) {
        el.remove();
        killed++;
      }
    }

    return killed;
  }

  var observer = null;

  function watch() {
    if (observer) return;
    var root = document.documentElement;
    if (!root) return;

    observer = new MutationObserver(function (records) {
      var touched = false;

      for (var r = 0; r < records.length; r++) {
        var added = records[r].addedNodes;
        for (var a = 0; a < added.length; a++) {
          var node = added[a];
          if (node.nodeType !== 1) continue;

          if (node.matches && node.matches(AD_SELECTOR)) {
            node.remove();
            touched = true;
            continue;
          }
          if (node.querySelectorAll) {
            var inner = node.querySelectorAll(AD_SELECTOR);
            for (var k = 0; k < inner.length; k++) {
              inner[k].remove();
              touched = true;
            }
          }
        }
      }

      if (touched) injectCss();
      if (!document.getElementById(STYLE_ID)) injectCss();
    });

    observer.observe(root, { childList: true, subtree: true });
  }

  function boot() {
    injectCss();
    sweep();
    watch();
  }

  boot();

  var ticks = 0;
  var timer = setInterval(function () {
    boot();
    if (++ticks > 80) clearInterval(timer);
  }, 250);

  document.addEventListener("DOMContentLoaded", boot);
  document.addEventListener("readystatechange", boot);
  window.addEventListener("load", boot);
  window.addEventListener("pageshow", boot);
})();
