import { API_PREFIX } from './route.js';
import type { HttpMethod } from './route.js';

/**
 * The routes that stand for a call through a connection (decision 0028, D6; specification
 * section 4.5), each with the key of that connection in config/connections.json. While the
 * connection is switched off such a route answers 409 kill-switch, while nothing is connected
 * 409 not-connected, and while the other system is not answering 503 connection-unavailable
 * (docs/17 section 3). The API's tests walk this table; the static preview reads it from slice
 * S13 to answer the same way. Slice S8 lists the document store's routes; slice S21 adds the
 * intakes and the extraction start of every other connection.
 */
export interface ConnectionRoute {
  method: HttpMethod;
  /** The route's path template, as the route table writes it. */
  path: string;
  /** The registry key of the connection the route calls through. */
  connection: string;
  /** What the route asks of the connection, in words. */
  call: string;
}

export const CONNECTION_ROUTES: readonly ConnectionRoute[] = [
  {
    method: 'POST',
    path: `${API_PREFIX}/documents/index`,
    connection: 'documents',
    call: 'Lists the inbox and reads each new item',
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/documents/{id}/pages`,
    connection: 'documents',
    call: 'Opens the document to read its pages',
  },
  {
    method: 'GET',
    path: `${API_PREFIX}/extraction/runs/{id}`,
    connection: 'documents',
    call: "Opens the run's document to lay out its pages",
  },
];
