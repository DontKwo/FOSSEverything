// Table component: sticky header, tabular numbers, and pagination.
window.FOSS = window.FOSS || {};
window.FOSS.components = window.FOSS.components || {};

(function () {
  function table(opts) {
    opts = opts || {};
    var testid = opts.testid || "table";
    var columns = opts.columns || [];
    var rows = opts.rows || [];
    var maxInitial = opts.maxInitial || 500;
    var displayedLimit = maxInitial;

    var thead = window.FOSS.dom.el("thead", {}, [
      window.FOSS.dom.el("tr", {}, columns.map(function (col) {
        return window.FOSS.dom.el("th", { text: col.title || col.key });
      }))
    ]);

    var tbody = window.FOSS.dom.el("tbody", {});

    var tableEl = window.FOSS.dom.el("table", {
      className: "table",
      "data-testid": testid
    }, [thead, tbody]);

    var showMoreBtn = window.FOSS.dom.el("button", {
      title: "Show more",
      className: "btn btn-secondary btn-sm",
      text: "Show more",
      "data-testid": testid + "-more",
      type: "button",
      onClick: function () {
        displayedLimit += maxInitial;
        renderRows();
      }
    });

    var wrap = window.FOSS.dom.el("div", {
      className: "table-wrap scroll-x",
      "data-testid": testid + "-wrap"
    }, [tableEl]);

    function renderRows() {
      tbody.replaceChildren();
      var slice = rows.slice(0, displayedLimit);
      slice.forEach(function (rowItem, idx) {
        var tr = window.FOSS.dom.el("tr", { "data-row-idx": String(idx) });
        columns.forEach(function (col) {
          var cellValue = rowItem[col.key];
          var cellContent;
          if (col.render) {
            cellContent = col.render(cellValue, rowItem, idx);
          } else {
            cellContent = String(cellValue !== undefined && cellValue !== null ? cellValue : "");
          }
          var td = window.FOSS.dom.el("td", {}, [cellContent]);
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });

      if (rows.length > displayedLimit) {
        if (!showMoreBtn.parentNode) wrap.appendChild(showMoreBtn);
      } else {
        if (showMoreBtn.parentNode) showMoreBtn.parentNode.removeChild(showMoreBtn);
      }
    }

    renderRows();

    return {
      el: wrap,
      setRows: function (newRows) {
        rows = newRows || [];
        displayedLimit = maxInitial;
        renderRows();
      }
    };
  }

  window.FOSS.components.table = table;
})();
