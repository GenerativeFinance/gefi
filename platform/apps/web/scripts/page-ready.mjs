/** Wait until React answers every element that `selector` finds. The server sends a page before its code runs: on a slow
 *  machine, text typed earlier is lost and a link pressed earlier loads the whole page. `networkidle` does not show it. */
export const answers = (page, selector) => page.waitForFunction((wanted) => {
  const found = [...document.querySelectorAll(wanted)];
  return found.length > 0 && found.every((element) => Object.keys(element).some((key) => key.startsWith("__reactProps$")));
}, selector);
