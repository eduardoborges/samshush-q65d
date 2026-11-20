/* Puts Stremio's streaming server back on the Fast torrent profile. */
(function () {
  "use strict";

  // Stremio's server on this TV keeps its settings under /tmp, so every reboot resets it
  // to the Default profile. The TV reserves 127.0.0.1:11470 for Stremio, so this module
  // reaches the server at the TV's own network address.
  var port = 11470;
  var requestTimeout = 5 * 1000;
  // The Fast profile, copied from stremio-web's streaming settings.
  var fast = {
    btDownloadSpeedHardLimit: 39321600,
    btDownloadSpeedSoftLimit: 4194304,
    btHandshakeTimeout: 20000,
    btMaxConnections: 200,
    btMinPeersForStable: 10,
    btRequestTimeout: 4000
  };
  var native = window.tizen;
  var pending = null;
  var stopped = false;

  function address(property) {
    return new Promise(function (resolve) {
      try {
        native.systeminfo.getPropertyValue(property, function (network) {
          resolve(network && network.ipAddress);
        }, function () { resolve(""); });
      } catch (error) {
        resolve("");
      }
    });
  }

  // The TV's own IPv4 address, from the cable or else from Wi-Fi.
  function localAddress() {
    return address("ETHERNET_NETWORK").then(function (ip) {
      return ip || address("WIFI_NETWORK");
    }).then(function (ip) {
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip || "")) throw new Error("A TV está sem rede.");
      return ip;
    });
  }

  function post(ip) {
    var controller = new window.AbortController();
    var timer = window.setTimeout(function () { controller.abort(); }, requestTimeout);
    return window.fetch("http://" + ip + ":" + port + "/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fast),
      signal: controller.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer"
    }).then(function (response) {
      if (!response.ok) throw new Error("O Stremio recusou o perfil Rápido.");
      return "Stremio no perfil Rápido.";
    }, function () {
      // The server starts only when Stremio first opens after a boot.
      throw new Error("O Stremio não respondeu. Abra o Stremio uma vez e tente de novo.");
    }).finally(function () { window.clearTimeout(timer); });
  }

  // Resolves with a message for the screen once the server has the Fast profile. Rejects with
  // one when it doesn't.
  function apply() {
    if (stopped) return Promise.reject(new Error("O Stremio não respondeu."));
    if (!pending) {
      pending = localAddress().then(post).finally(function () { pending = null; });
    }
    return pending;
  }

  // Until Stremio opens after a boot this fails, and the next visit to Home tries again.
  function applyQuietly() {
    apply().catch(function () {});
  }

  function visibilityChanged() {
    if (!document.hidden) applyQuietly();
  }

  function stop() {
    stopped = true;
    document.removeEventListener("visibilitychange", visibilityChanged);
  }

  window.LauncherStremio = { profile: fast, apply: apply, stop: stop };
  if (!native || !native.systeminfo || typeof window.fetch !== "function" ||
      typeof window.AbortController !== "function") return;
  document.addEventListener("visibilitychange", visibilityChanged);
  applyQuietly();
}());
