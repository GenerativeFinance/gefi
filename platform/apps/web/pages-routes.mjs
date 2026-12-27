/** Cloudflare Pages allows at most 100 rules in `_routes.json`, `include` counted. */
const MAX_RULES = 100;

/**
 * The addresses Pages serves as plain files, without asking the app. A public directory is one rule, unless the app has a page at
 * or below the same address. Then its entries are listed one by one, because a rule for the whole directory would hide those pages.
 * @param {{ name: string, children?: object[] }[]} files The public directory: a directory has `children`.
 * @param {string[]} pages Addresses of the app's pages.
 */
export function staticAddresses(files, pages, parent = "") {
  const rules = files.flatMap(({ name, children }) => {
    const address = `${parent}/${name}`;
    if (!children) return [address];
    return pages.some((page) => page === address || page.startsWith(`${address}/`)) ? staticAddresses(children, pages, address) : [`${address}/*`];
  });
  if (rules.length > MAX_RULES - 2) throw new Error(`Too many static addresses for Pages: ${rules.length}`);
  return rules;
}
