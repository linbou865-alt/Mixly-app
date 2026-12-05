"use strict";
/* Pil seleksi geser di tab bar (GlassSelectionPill BitChord): mengikuti tab aktif dengan spring. */
(function () {
  const side = document.getElementById("side");
  const app = document.getElementById("app");
  if (!side) return;
  const pill = document.createElement("i");
  pill.className = "bc-pill first";
  side.appendChild(pill);
  let placed = false;

  function place(animate) {
    const on = side.querySelector("nav button.on, .gear.on");
    if (!on || app.classList.contains("bc-inline")) return;
    const s = side.getBoundingClientRect(), b = on.getBoundingClientRect();
    if (!b.width) return;
    pill.style.setProperty("--px", (b.left - s.left + 4).toFixed(1) + "px");
    pill.style.setProperty("--pw", Math.max(0, b.width - 8).toFixed(1) + "px");
    if (!placed) { placed = true; requestAnimationFrame(() => { pill.classList.remove("first"); pill.classList.add("ready"); }); }
    else if (!animate) { pill.classList.add("first"); void pill.offsetWidth; pill.classList.remove("first"); }
  }
  new MutationObserver(() => place(true)).observe(side, { attributes: true, attributeFilter: ["class"], subtree: true });
  new MutationObserver(() => { if (!app.classList.contains("bc-inline")) setTimeout(() => place(false), 470); }).observe(app, { attributes: true, attributeFilter: ["class"] });
  addEventListener("resize", () => place(false));
  place(false);
  setTimeout(() => place(false), 400);       // setelah font/layout awal siap
})();
