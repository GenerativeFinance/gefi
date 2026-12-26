export const COPIED = "Copied";
export const COPY_BLOCKED = "Copying is blocked here. Select the text instead.";

/**
 * Copy buttons that share one clipboard share one result (#1288): starting a copy clears the last
 * button's message, and an earlier copy that ends late says nothing. `pause` keeps the cleared state on
 * the page before the result, because a status that goes from "Copied" to "Copied" in one update never
 * changes and is not announced. The write itself starts at once, while the click still permits it.
 */
export function createCopier(pause: () => Promise<void> = () => new Promise((done) => setTimeout(done, 100))) {
  let last: { show: (message: string) => void } | null = null;
  return async (write: () => Promise<void>, show: (message: string) => void) => {
    last?.show("");
    const mine = { show };
    last = mine;
    show("");
    let message = COPIED;
    try {
      await write();
    } catch {
      message = COPY_BLOCKED;
    }
    await pause();
    if (last === mine) show(message);
  };
}
