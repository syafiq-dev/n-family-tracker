// Vercel entry: vercel.json sends every /api/* request here as /api?p=<rest>.
import { app } from '../server/app.js'

function handle(req) {
  const url = new URL(req.url)
  const p = url.searchParams.get('p')
  if (p !== null && !url.pathname.startsWith('/api/')) { // rebuild /api/<rest> if Vercel passed the rewritten URL
    url.pathname = '/api/' + p
    url.searchParams.delete('p')
    req = new Request(url, req)
  }
  return app.fetch(req)
}
export const GET = handle, POST = handle, PUT = handle, DELETE = handle
