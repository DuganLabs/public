/* Skip link focus (t4bs/T6, CDO QA of PR 235).

   <a class="skip" href="#main"> must move keyboard focus into
   <main id="main" tabindex="-1"> when it is activated, the way
   /owner/login does. Native fragment navigation would do that, but
   @basenative/router's interceptLinks() cancels every same-origin click
   on an <a href>, the skip link included, and calls router.navigate(),
   which only pushState()s the hash. pushState never moves focus, so
   focus stayed on the skip link and the next Tab went to the header logo.

   This runs in the capture phase, ahead of the router's bubble-phase
   click listener, so it owns the activation: it cancels the router's
   handling, sets the hash the way the browser would, and focuses main.
   Enter on the link fires a click, so keyboard and mouse share this path. */

export function focusSkipTarget(doc = document) {
  const main = doc.getElementById("main");
  if (!main) return false;
  if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
  const win = doc.defaultView;
  if (win.location.hash !== "#main") win.history.pushState(null, "", "#main");
  main.focus({ preventScroll: true });
  main.scrollIntoView?.({ block: "start" });
  return doc.activeElement === main;
}

export function installSkipLinkFocus(doc = document) {
  const onClick = (e) => {
    const link = e.target?.closest?.("a.skip[href='#main']");
    if (!link) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    focusSkipTarget(doc);
  };
  doc.addEventListener("click", onClick, true);
  return () => doc.removeEventListener("click", onClick, true);
}
