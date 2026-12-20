// Pi / Docker entry: serves the built website (dist/) and the API on one port.
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { existsSync } from 'node:fs'
import { app as api } from './server/app.js'

const app = new Hono()
app.route('/', api)
if (existsSync('dist')) { // in local dev the website comes from vite instead
  app.use('/*', serveStatic({ root: './dist' }))
  app.get('*', serveStatic({ path: './dist/index.html' })) // single-page app fallback
}

const port = +(process.env.PORT || 8090)
serve({ fetch: app.fetch, port }, () => console.log(`family on http://localhost:${port}`))
