// Exact amounts in minor units as text. No service is called here, so a page of recorded figures can use it too.
/** Exact signed minor units → "−1,234.56 USD" (no floating point). */
export function formatMinor(value: string, minorDigits: number, currency: string) {
  const negative = value.startsWith("-");
  const digits = (negative ? value.slice(1) : value).padStart(minorDigits + 1, "0");
  const whole = digits.slice(0, digits.length - minorDigits).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = minorDigits ? "." + digits.slice(digits.length - minorDigits) : "";
  return `${negative && /[1-9]/.test(digits) ? "-" : ""}${whole}${fraction} ${currency}`;
}
