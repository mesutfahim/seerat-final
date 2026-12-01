import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig} from 'vite';

// base './' => সব ফাইলের পথ আপেক্ষিক, তাই অ্যাপের ভেতরের assets থেকে লোড হয়।
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {outDir: 'dist', assetsInlineLimit: 0},
});
