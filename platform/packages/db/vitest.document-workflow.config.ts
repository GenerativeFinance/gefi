import {defineConfig} from 'vitest/config';

// Explicit composed gate; never convert unavailable backends into skipped passes.
if(!process.env.TEST_DOCUMENT_DATABASE_URL||!process.env.GEFI_DOCUMENT_PYTHON){
  throw new Error('Document integration requires TEST_DOCUMENT_DATABASE_URL and GEFI_DOCUMENT_PYTHON');
}
export default defineConfig({test:{include:['tests/document-workflow-*.integration.ts']}});
