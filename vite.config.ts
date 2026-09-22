import fs from 'node:fs'
import path from 'node:path'
import { defineConfig, type Connect, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** sirv treats `.gz` as precompressed and sets Content-Encoding, so apk receives a raw tar. */
function rawPublicBinaries(): Plugin {
  const serve = (publicDir: string): Connect.NextHandleFunction => (req, res, next) => {
    const raw = req.url?.split('?')[0] ?? ''
    if (!raw.startsWith('/alpine-mirror/') && !raw.startsWith('/distros/')) {
      next()
      return
    }
    const file = path.join(publicDir, decodeURIComponent(raw))
    if (!file.startsWith(publicDir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      next()
      return
    }
    const size = fs.statSync(file).size
    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('Cache-Control', raw.endsWith('.erofs') ? 'no-store' : 'no-cache')
    const range = req.headers.range
    const match = typeof range === 'string' ? /^bytes=(\d*)-(\d*)$/.exec(range) : null
    if (!match) {
      res.statusCode = 200
      res.setHeader('Content-Length', String(size))
      fs.createReadStream(file).pipe(res)
      return
    }
    let start = match[1] === '' ? 0 : Number(match[1])
    let end = match[2] === '' ? size - 1 : Number(match[2])
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
      res.statusCode = 416
      res.setHeader('Content-Range', `bytes */${size}`)
      res.end()
      return
    }
    end = Math.min(end, size - 1)
    res.statusCode = 206
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
    res.setHeader('Content-Length', String(end - start + 1))
    fs.createReadStream(file, { start, end }).pipe(res)
  }

  const install = (server: { config: { publicDir: string }; middlewares: Connect.Server }) => {
    server.middlewares.use(serve(server.config.publicDir))
  }

  return {
    name: 'raw-public-binaries',
    configureServer: install,
    configurePreviewServer: install,
  }
}

// The base path is required for GitHub Pages project sites, which serve from
// https://<user>.github.io/<repo>/. It can be overridden at build time via the
// BASE_PATH env var (the deploy workflow sets it to the repository name).
const base = process.env.BASE_PATH ?? '/'

// https://vite.dev/config/
export default defineConfig({
  base,
  plugins: [rawPublicBinaries(), react()],
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
    proxy: {
      '/api/kafka': {
        target: 'http://127.0.0.1:9094',
        changeOrigin: true,
      },
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  // Pyodide ships large wasm/asm files and its own loader shim; excluding it
  // from dependency pre-bundling avoids esbuild choking on those assets. The
  // runtime itself is fetched from the jsDelivr CDN at load time (see
  // src/lib/pyodide.ts), so nothing extra needs to be bundled.
  optimizeDeps: {
    exclude: ['pyodide', 'unkernel'],
  },
  worker: {
    format: 'es',
  },
})
