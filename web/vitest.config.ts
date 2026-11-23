import { defineConfig } from 'vitest/config';

// The unit tests of the TMS interface run in jsdom: they touch the DOM
// (the confirm dialog, the safe DOM builder) and the browser storage (the
// idle timer).
export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    restoreMocks: true,
    clearMocks: true,
  },
});
