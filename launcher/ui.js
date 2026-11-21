(function () {
  "use strict";

  var actions = {
    "youtube": { id: "youtube", type: "app" },
    "stremio": { id: "stremio", type: "app" },
    "primevideo": { id: "primevideo", type: "app" },
    "tvplus": { id: "tvplus", type: "app" },
    "spotify": { id: "spotify", type: "app" },
    "settings": { id: "settings", type: "settings" },
    "stremio-profile": { id: "stremio-profile", type: "stremio-profile" },
    "tv": { id: "tv", type: "source" },
    "hdmi-2": { id: "hdmi-2", type: "source", port: 2 },
    "hdmi-1": { id: "hdmi-1", type: "source", port: 1 },
    "hdmi-3": { id: "hdmi-3", type: "source", port: 3 }
  };
  // One row per shelf; Up and Down move between shelves and return to the column used last.
  var rows = [];
  var lastColumn = new WeakMap();
  var title = document.getElementById("selection-title");
  var error = document.getElementById("action-error");
  var clock = document.getElementById("clock");
  var date = document.getElementById("date");
  var weekdays = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira",
    "sexta-feira", "sábado"];
  var months = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto",
    "setembro", "outubro", "novembro", "dezembro"];
  var adapter = window.LauncherDevice;
  var current = { row: 0, column: 0 };
  var busy = false;
  // After ten minutes without a key press the gradient fades to black to save power.
  var restDelay = 10 * 60 * 1000;
  var restTimer = null;
  var clockTimer = null;

  function collect() {
    rows = Array.prototype.slice.call(document.querySelectorAll(".tiles")).map(function (shelf) {
      return { shelf: shelf, tiles: Array.prototype.slice.call(shelf.querySelectorAll(".tile:not(:disabled)")) };
    }).filter(function (row) { return row.tiles.length > 0; });
  }

  function allTiles() {
    return rows.reduce(function (all, row) { return all.concat(row.tiles); }, []);
  }

  function actionFor(tile) {
    return Object.assign({}, actions[tile.dataset.id]);
  }

  function selectedTile() {
    return rows[current.row].tiles[current.column];
  }

  function showNotice(text) {
    error.textContent = text;
    error.hidden = false;
  }

  function reportError(reason) {
    showNotice(reason && reason.message ? reason.message : "Esta ação não está disponível.");
  }

  function notify(name, value) {
    if (typeof api[name] === "function") {
      try { api[name](value); } catch (reason) { console.error(reason); }
    }
  }

  function select(row, column, focus) {
    if (row < 0 || row >= rows.length) return false;
    column = Math.max(0, Math.min(rows[row].tiles.length - 1, column));
    current = { row: row, column: column };
    lastColumn.set(rows[row].shelf, column);
    var chosen = selectedTile();
    allTiles().forEach(function (tile) {
      tile.classList.toggle("selected", tile === chosen);
      tile.tabIndex = tile === chosen ? 0 : -1;
    });
    title.textContent = chosen.getAttribute("aria-label");
    error.hidden = true;
    error.textContent = "";
    if (focus) chosen.focus();
    notify("onSelection", actionFor(chosen));
    return true;
  }

  function columnFor(row) {
    var shelf = rows[row].shelf;
    return lastColumn.has(shelf) ? lastColumn.get(shelf) : 0;
  }

  function move(step) {
    var row = current.row + step;
    if (row >= 0 && row < rows.length) select(row, columnFor(row), true);
  }

  function locate(tile) {
    for (var row = 0; row < rows.length; row += 1) {
      var column = rows[row].tiles.indexOf(tile);
      if (column >= 0) return { row: row, column: column };
    }
    return null;
  }

  function selectId(id, focus) {
    var place = locate(allTiles().filter(function (tile) { return tile.dataset.id === id; })[0]);
    return place ? select(place.row, place.column, focus) : false;
  }

  function perform(method, action, target) {
    target = target || adapter;
    if (busy) return;
    error.hidden = true;
    if (!target || typeof target[method] !== "function") {
      reportError(new Error("Sem conexão com a TV."));
      return;
    }
    busy = true;
    var tile = selectedTile();
    tile.classList.add("pending");
    tile.setAttribute("aria-busy", "true");
    Promise.resolve().then(function () {
      return target[method](action);
    }).then(function (result) {
      if (typeof result === "string") showNotice(result);
      notify("onAction", { action: action, method: method, result: result, error: null });
    }, function (reason) {
      reportError(reason);
      notify("onAction", { action: action, method: method, error: reason });
    }).then(function () {
      busy = false;
      tile.classList.remove("pending");
      tile.removeAttribute("aria-busy");
    });
  }

  function activate() {
    var action = actionFor(selectedTile());
    // The Stremio button goes to Stremio's server, not to the TV adapter.
    if (action.type === "stremio-profile") perform("apply", action, window.LauncherStremio);
    else perform("activate", action);
  }

  // Runs at the start of each minute and stops while an app is in front.
  function updateClock() {
    var now = new Date();
    window.clearTimeout(clockTimer);
    clockTimer = window.setTimeout(updateClock, 60000 - now.getTime() % 60000);
    var time = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
    var weekday = weekdays[now.getDay()];
    var day = weekday.charAt(0).toUpperCase() + weekday.slice(1) + ", " +
      now.getDate() + " de " + months[now.getMonth()];
    if (clock.textContent === time && date.textContent === day) return;
    now.setSeconds(0, 0);
    clock.dateTime = now.toISOString();
    clock.textContent = time;
    date.textContent = day;
  }

  function rest() {
    document.body.classList.add("resting");
  }

  // Restarts the ten minutes and says whether the screen was resting, so the key that brings the
  // gradient back does nothing else.
  function wake() {
    var resting = document.body.classList.contains("resting");
    document.body.classList.remove("resting");
    window.clearTimeout(restTimer);
    restTimer = window.setTimeout(rest, restDelay);
    return resting;
  }

  var api = {
    onSelection: null,
    onAction: null,
    setAdapter: function (next) {
      adapter = next;
      document.title = adapter && adapter.available === true ? "Home" : "Home — preview";
    },
    select: function (id) { return selectId(id, true); },
    getSelection: function () { return actionFor(selectedTile()); }
  };
  window.LauncherUI = api;

  document.addEventListener("focusin", function (event) {
    var tile = event.target.closest && event.target.closest(".tile");
    var place = tile && locate(tile);
    if (place && !tile.classList.contains("selected")) select(place.row, place.column, false);
  });
  document.addEventListener("click", function (event) {
    var tile = event.target.closest && event.target.closest(".tile");
    var place = tile && locate(tile);
    if (!place) return;
    select(place.row, place.column, false);
    activate();
  });

  document.addEventListener("keydown", function (event) {
    var key = event.key;
    var code = event.keyCode;
    if (wake()) {
      event.preventDefault();
    } else if (key === "ArrowLeft" || code === 37) {
      event.preventDefault();
      select(current.row, current.column - 1, true);
    } else if (key === "ArrowRight" || code === 39) {
      event.preventDefault();
      select(current.row, current.column + 1, true);
    } else if (key === "ArrowUp" || code === 38) {
      event.preventDefault();
      move(-1);
    } else if (key === "ArrowDown" || code === 40) {
      event.preventDefault();
      move(1);
    } else if (key === "Enter" || code === 13) {
      event.preventDefault();
      if (!event.repeat) activate();
    } else if (key === "Escape" || key === "Backspace" || key === "BrowserBack" || code === 10009) {
      event.preventDefault();
      if (!event.repeat) perform("back", null);
    }
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      window.clearTimeout(restTimer);
      window.clearTimeout(clockTimer);
      return;
    }
    wake();
    updateClock();
    select(current.row, current.column, true);
  });

  api.setAdapter(adapter);
  updateClock();
  wake();
  collect();
  if (!selectId("youtube", true)) select(0, 0, true);
}());
