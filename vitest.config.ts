import { defineConfig } from 'vitest/config'

export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        testTimeout: 15000,
        coverage: {
            provider: 'v8',
            include: ['src/**/*.ts'],
            exclude: ['docs/**', 'dist/**', 'tests/**'],
            reporter: ['text', 'lcov', 'json'],
        },
    },
})
