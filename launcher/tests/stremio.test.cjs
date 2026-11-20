const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "stremio.js"), "utf8");
const FAST = {
  btDownloadSpeedHardLimit: 39321600,
  btDownloadSpeedSoftLimit: 4194304,
  btHandshakeTimeout: 20000,
  btMaxConnections: 200,
  btMinPeersForStable: 10,
  btRequestTimeout: 4000
};
const CABLE = { ETHERNET_NETWORK: "192.0.2.21", WIFI_NETWORK: "" };

function createStremio(responses, networks = CABLE) {
  const listeners = new Map();
  const requests = [];
  const timers = new Map();
  let timerID = 0;
  const document = {
    hidden: false,
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name) { listeners.delete(name); }
  };
  const systeminfo = {
    getPropertyValue(property, success, failure) {
      const ip = networks[property];
      if (ip === undefined) failure({ name: "NotSupportedError" });
      else success({ ipAddress: ip });
    }
  };
  const window = {
    tizen: { systeminfo },
    fetch(url, options) {
      requests.push({ url, options });
      const next = responses.shift();
      if (next instanceof Error) return Promise.reject(next);
      return Promise.resolve({ ok: next !== false });
    },
    AbortController: function () { this.signal = {}; this.abort = () => {}; },
    setTimeout(callback, delay) { timers.set(++timerID, { callback, delay }); return timerID; },
    clearTimeout(id) { timers.delete(id); }
  };
  vm.runInNewContext(source, { window, document, JSON, Promise }, { filename: "stremio.js" });
  function show(hidden) {
    document.hidden = hidden;
    listeners.get("visibilitychange")();
  }
  return { stremio: window.LauncherStremio, requests, timers, listeners, show };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test("posts the Fast profile to the TV's own address when Home opens", async () => {
  const h = createStremio([true]);
  await settle();
  assert.equal(h.requests.length, 1);
  const { url, options } = h.requests[0];
  assert.equal(url, "http://192.0.2.21:11470/settings");
  assert.equal(options.method, "POST");
  assert.equal(options.headers["Content-Type"], "application/json");
  assert.equal(options.credentials, "omit");
  assert.deepEqual(JSON.parse(options.body), FAST);
  assert.equal(h.timers.size, 0);
});

test("uses the Wi-Fi address when the cable is out", async () => {
  const h = createStremio([true], { ETHERNET_NETWORK: "", WIFI_NETWORK: "192.0.2.93" });
  await settle();
  assert.equal(h.requests[0].url, "http://192.0.2.93:11470/settings");
});

test("apply says how it went", async () => {
  const h = createStremio([true, true, false, new TypeError("Failed to fetch")]);
  await settle();
  assert.equal(await h.stremio.apply(), "Stremio no perfil Rápido.");
  await assert.rejects(h.stremio.apply(), { message: "O Stremio recusou o perfil Rápido." });
  await assert.rejects(h.stremio.apply(), /Abra o Stremio uma vez/);
});

test("skips the request without a usable address", async () => {
  for (const networks of [{}, { ETHERNET_NETWORK: "", WIFI_NETWORK: "" }, { ETHERNET_NETWORK: "x@evil" }]) {
    const h = createStremio([true], networks);
    await settle();
    await assert.rejects(h.stremio.apply(), { message: "A TV está sem rede." });
    assert.equal(h.requests.length, 0);
  }
});

test("posts again each time Home comes back to the front", async () => {
  const h = createStremio([true, true]);
  await settle();
  h.show(true);
  assert.equal(h.requests.length, 1);
  h.show(false);
  await settle();
  assert.equal(h.requests.length, 2);
});

test("a server that is not running yet is retried on the next visit", async () => {
  const h = createStremio([new TypeError("Failed to fetch"), true]);
  await settle();
  assert.equal(h.requests.length, 1);
  h.show(false);
  await settle();
  assert.equal(h.requests.length, 2);
  assert.equal(h.timers.size, 0);
});

test("a press during the automatic request shares it", async () => {
  const h = createStremio([true]);
  assert.equal(await h.stremio.apply(), "Stremio no perfil Rápido.");
  assert.equal(h.requests.length, 1);
});

test("stop removes the visibility listener", async () => {
  const h = createStremio([true]);
  await settle();
  h.stremio.stop();
  assert.equal(h.listeners.has("visibilitychange"), false);
  await assert.rejects(h.stremio.apply());
  assert.equal(h.requests.length, 1);
});
