/** Node's path, as it is on Linux: joined, with "." and ".." worked out. */
export function join(...parts: readonly string[]): string {
  const whole = parts.filter((part) => part !== '').join('/');
  const root = whole.startsWith('/') ? '/' : '';
  const names: string[] = [];
  for (const name of whole.split('/')) {
    if (name === '' || name === '.') continue;
    if (name !== '..') names.push(name);
    else if (names.length > 0 && names.at(-1) !== '..') names.pop();
    else if (root === '') names.push(name);
  }
  if (names.length === 0 && root !== '') return root;
  const end = whole.endsWith('/') ? '/' : '';
  return `${root}${names.length === 0 ? '.' : names.join('/')}${end}`;
}
