// Vite/Vitest `?raw` imports: a file's text, used by tests that read source vocabularies (evidence-status.test.ts).
declare module "*?raw" {
  const text: string;
  export default text;
}
