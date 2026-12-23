/* eslint-disable @typescript-eslint/explicit-module-boundary-types -- plain JavaScript run by node with no build; the shapes are written as JSDoc */
// The way a browser gets from the site's own address to a Worker on this machine: a proxy that
// leads that one address to it and every other one nowhere. Every engine takes a proxy; only
// Chromium can be told by its command line where an address leads.
import { once } from 'node:events';
import { createServer } from 'node:http';
import { connect } from 'node:net';

/**
 * @param {string} origin the address that leads somewhere, `https://` included
 * @param {number} port where the Worker listens, with a certificate of its own
 */
export async function wayIn(origin, port) {
  const { host } = new URL(origin);
  // Asked for a page in the clear it answers nothing: the browser asks for a tunnel, by name.
  const server = createServer((_, answer) => answer.writeHead(403).end());
  const open = new Set();
  server.on('connect', ({ url }, socket, head) => {
    open.add(socket);
    socket.on('close', () => open.delete(socket)).on('error', () => socket.destroy());
    if (url !== `${host}:443`) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const onward = connect(port, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      onward.write(head);
      onward.pipe(socket).pipe(onward);
    });
    onward.on('error', () => socket.destroy());
    socket.on('close', () => onward.destroy());
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    /** What a browser is started with. */
    proxy: { server: `http://127.0.0.1:${String(server.address().port)}` },
    stop: () => {
      server.close();
      for (const socket of open) socket.destroy();
    },
  };
}
