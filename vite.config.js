import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          // Vendor chunks
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-supabase': ['@supabase/supabase-js'],
          'vendor-ui': ['lucide-react', 'qrcode.react'],
          // Admin page chunk (heavy)
          admin: [
            './src/pages/AdminPage.jsx',
            './src/components/ProtectedRoute.jsx',
          ],
          // Classroom chunk
          classroom: [
            './src/pages/ClassroomPage.jsx',
            './src/components/WatermarkedPlayer.jsx',
          ],
          // Dashboard chunk
          dashboard: ['./src/pages/DashboardPage.jsx'],
          // Auth chunk
          auth: ['./src/context/AuthContext.jsx', './src/pages/LoginPage.jsx', './src/pages/CheckoutPage.jsx'],
        },
        chunkFileNames: 'assets/js/[name]-[hash].js',
        entryFileNames: 'assets/js/[name]-[hash].js',
        assetFileNames: 'assets/[ext]/[name]-[hash].[ext]',
      },
    },
    chunkSizeWarningLimit: 800, // Increase warning limit since we're manually chunking
  },
});