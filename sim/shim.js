// G2 browser simulator: bridge shim for the app page.
// The Even app (and the official simulator) inject window.flutter_inappwebview into the app's
// WebView. In the browser simulator the app runs in an iframe named "g2sim-app"; this shim gives
// it a flutter_inappwebview that forwards every SDK call to the simulator page by postMessage.
// It does nothing in any other case, so the official simulator and the real glasses are not touched.
(function () {
  if (window.flutter_inappwebview || window.name !== 'g2sim-app' || window.parent === window) return;
  var seq = 0, wait = {};
  window.addEventListener('message', function (e) {
    var m = e.data;
    if (!m || e.source !== window.parent) return;
    if (m.g2sim === 'ret' && wait[m.id]) {
      var w = wait[m.id]; delete wait[m.id];
      if (m.error) w.reject(new Error(m.error)); else w.resolve(m.result);
    } else if (m.g2sim === 'event' && window._listenEvenAppMessage) {
      window._listenEvenAppMessage(m.payload);
    }
  });
  window.flutter_inappwebview = {
    callHandler: function (name, json) {
      if (name !== 'evenAppMessage') return Promise.reject(new Error('Unhandled handler: ' + name));
      return new Promise(function (resolve, reject) {
        var id = ++seq;
        wait[id] = { resolve: resolve, reject: reject };
        window.parent.postMessage({ g2sim: 'call', id: id, msg: JSON.parse(json) }, '*');
      });
    },
  };
  // After a click on the phone page, the iframe has the keyboard focus. Send the simulator keys
  // (W S Space Enter D L N H C, arrows) to the simulator page, so the glasses keys still work.
  // Keys in a text field stay here. preventDefault stops Space from clicking the focused button again.
  var SIMKEYS = /^(w|s|d|l|n|h|c| |enter|arrowup|arrowdown|arrowleft|arrowright)$/;
  ['keydown', 'keyup'].forEach(function (type) {
    window.addEventListener(type, function (e) {
      var t = e.target, tag = t && t.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (t && t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || !SIMKEYS.test(e.key.toLowerCase())) return;
      e.preventDefault();
      window.parent.postMessage({ g2sim: 'key', type: type, key: e.key, repeat: e.repeat }, '*');
    });
  });
  console.log('[g2sim] browser simulator bridge on');
})();
