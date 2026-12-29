// Production adapter for university host X. Start with the application directory as cwd.
// Bind to loopback only. A university-managed HTTPS reverse proxy owns public ingress.
import { createServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve, extname } from 'node:path'
import { createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'

const load = (file) => import(pathToFileURL(resolve(file)).href)
const json = async (file) => JSON.parse(await readFile(file, 'utf8'))
const name = (await json('package.json')).name
if (!['jntuh-rollcall', 'jntuh-labbench'].includes(name)) throw new Error('Run from attendance or lab.')
const lab = name === 'jntuh-labbench'
const mode = lab ? process.env.LAB_MODE : process.env.APP_MODE
if (!['demo', 'campus'].includes(mode)) throw new Error('Explicitly select demo or campus mode.')
if (mode === 'campus') {
  if (lab) (await load('server/security.js')).verifyCampus(process.env)
  else (await load('server/store.js')).environment()
}
const { default: api } = await load('api/index.js')
const {
  headers: [{ headers }]
} = await json('vercel.json')
const port = Number(process.env.PORT || (lab ? 8182 : 8181))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.png': 'image/png'
}
const files = new Set(
  (await readdir('dist', { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile())
    .map((f) => resolve(f.parentPath, f.name))
)
if (!files.has(resolve('dist/index.html'))) throw new Error('Run npm run build first.')
const server = createServer({ requestTimeout: 45000, headersTimeout: 15000 }, async (req, res) => {
  for (const { key, value } of headers) res.setHeader(key, value)
  try {
    const url = new URL(req.url, 'http://localhost')
    if (['/api', '/api/index'].includes(url.pathname)) {
      req.query = Object.fromEntries(url.searchParams)
      return await api(req, res)
    }
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end()
    const file = resolve('dist', url.pathname === '/' ? 'index.html' : url.pathname.slice(1))
    if (!files.has(file) || !types[extname(file)]) return res.writeHead(404).end('Not found')
    res.setHeader('Content-Type', types[extname(file)])
    res.setHeader(
      'Cache-Control',
      url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
    )
    if (req.method === 'HEAD') return res.end()
    await pipeline(createReadStream(file), res)
  } catch {
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
})
server.listen(port, '127.0.0.1', () => console.log(name, mode, 'listening on 127.0.0.1:' + port))
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)))
