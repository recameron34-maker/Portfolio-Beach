import { useQuery } from '@tanstack/react-query';
import { seesAllClients } from '../lib/roles.js';
import { meQuery } from './queries.js';

/** Whether whoever is signed in reads every client (SEC-5.2); no until it is known who that is. */
export const useReadsEveryClient = (): boolean =>
  seesAllClients(useQuery(meQuery).data?.roles ?? []);
