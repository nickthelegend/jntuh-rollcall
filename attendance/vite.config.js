import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
function mount(server) {
  server.middlewares.use(async (req, res, next) => {
    const u = new URL(req.url, 'http://localhost')
    if (!['/api', '/api/index'].includes(u.pathname)) return next()
    try {
      req.query = Object.fromEntries(u.searchParams)
      await (await import('./api/index.js')).default(req, res)
    } catch (e) {
      console.error(e.message)
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Attendance service unavailable. Try again.' }))
    }
  })
}
export default defineConfig(({ mode }) => {
  for (const [k, v] of Object.entries(loadEnv(mode, process.cwd(), ''))) process.env[k] ??= v
  return {
    plugins: [react(), { name: 'rollcall-api', configureServer: mount, configurePreviewServer: mount }],
    server: { strictPort: true }
  }
})
