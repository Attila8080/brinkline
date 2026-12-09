// Lets browser-only modules load under Node for headless tests.
(globalThis as any).window = globalThis;
