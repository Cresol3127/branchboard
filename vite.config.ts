import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** Emits dist/sw.js: the offline shell worker with the hashed asset list of this build. */
function offlineShell(): Plugin {
  return {
    name: 'branchboard-offline-shell',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((name) => /\.(js|css|woff2)$/.test(name));
      const urls = ['/', '/index.html', '/favicon.svg', ...files.map((name) => `/${name}`)];
      const version = createHash('sha256')
        .update(files.sort().join('|'))
        .digest('hex')
        .slice(0, 12);
      const template = readFileSync(new URL('./scripts/sw.template.js', import.meta.url), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace('__VERSION__', version)
          .replace('__PRECACHE__', JSON.stringify(urls)),
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), offlineShell()],
    // Prebundle lazy features too, so first use does not trigger a page reload.
    optimizeDeps: {
      include: [
        '@tiptap/react',
        '@tiptap/core',
        '@tiptap/starter-kit',
        '@tiptap/markdown',
        '@tiptap/extension-task-list',
        '@tiptap/extension-task-item',
        '@tiptap/extension-table',
        'marked',
        'html-to-image',
        'jspdf',
      ],
    },
    server: {
      port: 3000,
      strictPort: true,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${process.env.PORT || env.PORT || 3001}`,
          // Keep the browser's Host aligned with Origin for the API's same-origin guard.
          changeOrigin: false,
        },
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: { canvas: ['@xyflow/react'], markdown: ['react-markdown', 'remark-gfm'] },
        },
      },
    },
  };
});
