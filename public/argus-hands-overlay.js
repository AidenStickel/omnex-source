// Argus Hands banner: the text comes in the address (?t=…) and later through window.hands(text) from Rust.
(function () {
  var t = document.getElementById("t");
  window.hands = function (text) {
    if (t && typeof text === "string" && text) t.textContent = text;
  };
  try {
    var q = new URLSearchParams(location.search).get("t");
    if (q) window.hands(q);
  } catch (e) {
    /* keep the default text */
  }
})();
