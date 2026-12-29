/** For page.evaluate(): labels of the shown workspace charts that are under 12 px on screen, or that lie on another label of the same chart. */
export function chartLabelFaults() {
  return [...document.querySelectorAll("#workspace-main svg[role=img]")].filter((svg) => svg.getClientRects().length).flatMap((svg) => {
    const scale = svg.getScreenCTM().a;
    const labels = [...svg.querySelectorAll("text")].map((node) => (
      { text: node.textContent, size: parseFloat(getComputedStyle(node).fontSize) * scale, box: node.getBoundingClientRect() }));
    return labels.flatMap(({ text, size, box }, i) => [
      ...(size < 11.9 ? [`"${text}" is ${size.toFixed(1)} px`] : []),
      ...labels.slice(i + 1).filter((other) => box.left < other.box.right && other.box.left < box.right && box.top < other.box.bottom && other.box.top < box.bottom)
        .map((other) => `"${text}" lies on "${other.text}"`),
    ]);
  });
}
