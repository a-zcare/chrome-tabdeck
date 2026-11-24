import { defineConfig } from 'vite'
export default defineConfig({
  build: {
    rollupOptions: {
      input: { index: 'index.html', background: 'src/background.ts' },
      output: {
        entryFileNames: (asset) =>
          asset.name === 'background'
            ? 'background.js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
})
