import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'finalize-standalone-admin-build',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const outDir = path.resolve(__dirname, 'dist-admin');
          const builtAdminHtml = path.join(outDir, 'admin.html');
          const targetIndexHtml = path.join(outDir, 'index.html');
          if (fs.existsSync(builtAdminHtml)) {
            fs.renameSync(builtAdminHtml, targetIndexHtml);
          }
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const outAssets = path.join(outDir, 'src/assets');
          if (fs.existsSync(outDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, outAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      outDir: 'dist-admin',
      emptyOutDir: true,
      rollupOptions: {
        input: {
          admin: path.resolve(__dirname, 'admin.html'),
        },
      },
    },
  };
});
