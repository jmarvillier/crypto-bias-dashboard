import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath } from 'node:url';

/** CSP (SPEC_TECHNIQUE §9) : injectée au build uniquement (le dev server a besoin de scripts inline / HMR). */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", // styles inline des cartes (canvas, barres)
  "img-src 'self' data:",
  'connect-src ' +
    [
      "'self'",
      'https://www.okx.com',
      'wss://ws.okx.com:8443',
      'https://fapi.binance.com',
      'wss://fstream.binance.com',
      'https://api.bybit.com',
      'wss://stream.bybit.com',
      'https://raw.githubusercontent.com', // flux ETF collectés (branche data)
    ].join(' '),
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const cspPlugin = (): Plugin => ({
  name: 'inject-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

export default defineConfig({
  base: '/crypto-bias-dashboard/',
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, strictPort: true },
  build: { target: 'es2022', sourcemap: true },
  plugins: [cspPlugin()],
});
