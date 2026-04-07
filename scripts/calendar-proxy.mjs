import http from 'node:http';

const port = Number(process.env.CALENDAR_PROXY_PORT || 8787);

const server = http.createServer(async (request, response) => {
  setCorsHeaders(response);

  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    response.end();
    return;
  }

  const url = new URL(request.url || '/', `http://localhost:${port}`);
  if (url.pathname !== '/calendar-feed') {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }

  const feedUrl = url.searchParams.get('url')?.trim();
  if (!feedUrl) {
    response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Missing url parameter');
    return;
  }

  try {
    const upstream = await fetch(feedUrl);
    const body = await upstream.text();

    response.writeHead(upstream.ok ? 200 : upstream.status, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    response.end(body);
  } catch (error) {
    response.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(
      error instanceof Error ? error.message : 'Calendar proxy request failed.',
    );
  }
});

server.listen(port, () => {
  console.log(`Calendar proxy listening on http://localhost:${port}`);
});

function setCorsHeaders(response) {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}
