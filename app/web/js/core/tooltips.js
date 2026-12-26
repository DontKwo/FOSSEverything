// Centralized tooltips layer.
window.FOSS = window.FOSS || {};

(function () {
  var tooltipsMap = {};
  var tooltipEl = null;
  var hoverTimer = null;
  var activeTarget = null;

  function init() {
    window.FOSS.api("get_tooltips", {}, { silent: true }).then(function (res) {
      if (res && res.ok && res.tooltips) {
        tooltipsMap = res.tooltips;
      }
    });

    document.addEventListener("mouseover", onMouseOver);
    document.addEventListener("mouseout", onMouseOut);
    document.addEventListener("mousedown", hideTooltip);
    document.addEventListener("click", hideTooltip);
    document.addEventListener("keydown", hideTooltip);
    window.addEventListener("scroll", hideTooltip, true);
    window.addEventListener("wheel", hideTooltip, { passive: true });
  }

  function getTooltipHost() {
    var host = document.getElementById("tooltip-host");
    if (!host) {
      host = document.body;
    }
    return host;
  }

  function clearTooltipDom() {
    if (tooltipEl && tooltipEl.parentElement) {
      tooltipEl.parentElement.removeChild(tooltipEl);
    }
    tooltipEl = null;
  }

  function showTooltip(target, text) {
    clearTooltipDom();
    var host = getTooltipHost();
    tooltipEl = window.FOSS.dom.el("div", {
      className: "tooltip",
      role: "tooltip",
      text: text,
      "data-overlay": "true"
    });
    host.appendChild(tooltipEl);

    var r = target.getBoundingClientRect();
    var tipRect = tooltipEl.getBoundingClientRect();
    var top = r.bottom + 8;
    var left = r.left + (r.width - tipRect.width) / 2;

    if (top + tipRect.height > window.innerHeight - 8) {
      top = r.top - tipRect.height - 8;
    }
    if (left < 8) left = 8;
    if (left + tipRect.width > window.innerWidth - 8) {
      left = window.innerWidth - tipRect.width - 8;
    }

    tooltipEl.style.transform = "translate(" + Math.round(left) + "px, " + Math.round(top) + "px)";
  }

  function restoreNativeTitle(el) {
    if (!el) return;
    var saved = el.getAttribute("data-foss-title");
    if (saved !== null) {
      el.setAttribute("title", saved);
      el.removeAttribute("data-foss-title");
    }
  }

  function hideTooltip() {
    if (tooltipEl && tooltipEl.parentElement) {
      tooltipEl.parentElement.removeChild(tooltipEl);
    }
    tooltipEl = null;
    if (activeTarget) {
      restoreNativeTitle(activeTarget);
    }
    activeTarget = null;
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
  }

  function onMouseOver(e) {
    var target = e.target.closest("[data-tip], [title], [data-foss-title]");
    if (!target || target === activeTarget) return;

    hideTooltip();
    activeTarget = target;

    var tipKey = target.getAttribute("data-tip");
    var rawTitle = target.getAttribute("title");
    if (rawTitle) {
      // Suppress the browser's duplicate native title popup while our custom tooltip manages hover.
      target.setAttribute("data-foss-title", rawTitle);
      target.removeAttribute("title");
    }
    var tipText = (tipKey && tooltipsMap[tipKey]) || rawTitle || target.getAttribute("data-foss-title");
    if (!tipText) return;

    hoverTimer = setTimeout(function () {
      if (activeTarget === target) {
        showTooltip(target, tipText);
      }
    }, 380);
  }

  function onMouseOut(e) {
    if (activeTarget && (!e.relatedTarget || !activeTarget.contains(e.relatedTarget))) {
      hideTooltip();
    }
  }

  window.FOSS.tooltips = {
    init: init,
    hide: hideTooltip
  };
})();
