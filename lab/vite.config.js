import { defineConfig, loadEnv } from 'vite'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'

// Only the server gets private env vars. The client never receives process.env.
function mountApi(server) {
  server.middlewares.use(async (req, res, next) => {
    const url = new URL(req.url, 'http://localhost')
    if (!['/api', '/api/index'].includes(url.pathname)) return next()
    try {
      req.query = Object.fromEntries(url.searchParams)
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 1024 * 1024) return res.writeHead(413).end()
        chunks.push(chunk)
      }
      req.body = size ? JSON.parse(Buffer.concat(chunks).toString()) : {}
      const { default: handler } = await import(pathToFileURL(resolve('api/index.js')).href)
      await handler(req, res)
    } catch (error) {
      if (error.code) console.warn('Development API:', error.code)
      if (!res.headersSent) res.writeHead(error instanceof SyntaxError ? 400 : 500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Lab service unavailable. Please retry.' }))
    }
  })
}

export default defineConfig(({ mode }) => {
  for (const [name, value] of Object.entries(loadEnv(mode, process.cwd(), ''))) process.env[name] ??= value
  return {
    plugins: [react(), { name: 'lab-api', configureServer: mountApi, configurePreviewServer: mountApi }],
    server: { port: 5182, strictPort: true },
    worker: { format: 'es' },
    build: {
      rolldownOptions: {
        output: { codeSplitting: { groups: [{ name: 'grammars', test: /node_modules\/(@codemirror\/lang-|@lezer\/(javascript|cpp|python))/, priority: 10 }, { name: 'editor', test: /node_modules\/(@codemirror|@lezer)/ }] } },
      },
    },
  }
})
