// The part every #1513 issue screen shares. A screen module (i82.mjs …) holds its fictional records, its rules and a
// Screen class; renderVals() turns the current state into the values its view shows. It has no React, so node --test
// can run it. State changes apply at once: a handler that reads this.state after setState sees the new value.

export const SCREEN_TABS = ["primary", "next", "empty", "loading", "denied", "stale", "recovery"];

/** Layouts by the width of the screen's own frame, not the window. */
export function layoutFor(width) {
  return width <= 760 ? "w390" : width <= 1000 ? "w1024" : "w1440";
}

const perTab = (value) => Object.fromEntries(SCREEN_TABS.map((k) => [k, value(k)]));

export class ScreenLogic {
  /** @param {() => Record<string, any>} start the example a screen opens with, and returns to */
  constructor(start) {
    this.start = start;
    /** @type {Record<string, any>} */
    this.state = { tab: "primary", vw: "w1440", ...start() };
    /** @type {(() => void) | null} */
    this.onChange = null;
    /** @type {HTMLElement | null} */
    this.root = null;
    /** @type {(el: HTMLElement | null) => void} */
    this.rootRef = (el) => {
      if (el) this.root = el;
    };
  }

  setState(patch) {
    this.state = { ...this.state, ...(typeof patch === "function" ? patch(this.state) : patch) };
    this.onChange?.();
  }

  setWidth(width) {
    const vw = layoutFor(width);
    if (width > 0 && vw !== this.state.vw) this.setState({ vw });
  }

  get narrow() {
    return this.state.vw === "w390";
  }

  /**
   * Values every view reads: the shown state, the layout and any disclosure panels.
   * `allowed` says whether a state may show anything: a screen that has refused the person hides every state's content.
   * @param {string[]} [panels]
   * @param {(tab: string) => boolean} [allowed]
   */
  base(panels = [], allowed = () => true) {
    const { tab, open } = this.state;
    const perPanel = (value) => Object.fromEntries(panels.map((k) => [k, value(k)]));
    const close = { open: null, rej: null, rejErr: false };
    return {
      is: perTab((k) => tab === k && allowed(k)),
      sel: perTab((k) => (tab === k ? "true" : "false")),
      go: perTab((k) => () => this.setState({ tab: k })),
      narrow: this.narrow,
      wide: !this.narrow,
      exp: perPanel((k) => (open === k ? "true" : "false")),
      opn: perPanel((k) => open === k),
      rot: perPanel((k) => (open === k ? "180deg" : "0deg")),
      tog: perPanel((k) => () => this.setState({ ...close, open: open === k ? null : k })),
      esc: perPanel((k) => (e) => {
        if (e.key !== "Escape" || open !== k) return;
        const button = e.currentTarget.querySelector("button");
        this.setState(close);
        button?.focus();
      }),
    };
  }

  /** A handler that loads a state's example on the primary page and moves focus to the element that explains it. */
  back(patch, id) {
    return () => {
      this.setState({
        ...this.start(), ...patch, tab: "primary",
        log: [{ t: "Loaded this tab’s example. The demo was reset first." }],
      });
      this.focusSoon(id, 120);
    };
  }

  focusSoon(id, delay = 80) {
    setTimeout(() => {
      /** @type {HTMLElement | null | undefined} */
      const el = this.root?.querySelector(`[id="${id}"]`);
      el?.focus();
    }, delay);
  }

  /** @returns {Record<string, any>} */
  renderVals() {
    return this.base();
  }
}
