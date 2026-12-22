// Compile the app's existing LakeScene for the sign-in page and use its tested tab icon.
// Only SVG elements are needed. No React runtime or UI package ships with this page.
import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const web = new URL('../../apps/web/', import.meta.url);
const output = (name) => new URL(name, import.meta.url);
const { build } = createRequire(
  realpathSync(output('../../apps/site/node_modules/wrangler/package.json')),
)('esbuild');
const index = await readFile(new URL('index.html', web), 'utf8');
const stamp = index.match(/href="(data:image\/svg\+xml,[^"]+)"/)?.[1];
if (!stamp) throw Error('Missing app icon');
await writeFile(output('stamp.txt'), stamp + '\n');

// Use the same local face as the public wordmark, with its license intact.
// Older design checkouts can still use the existing bundled copy.
const font = new URL('src/app/fonts/', web);
const latin = await readFile(new URL('CormorantGaramond-SemiBold-Latin.woff2', font)).catch(
  (error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  },
);
if (latin) {
  const license = await readFile(new URL('LICENSE-CormorantGaramond.txt', font), 'utf8');
  await writeFile(
    output('display.txt'),
    '/* Latin 600, bundled unmodified from apps/web/src/app/fonts.\n' +
      license +
      '\n*/\n@font-face{font-family:"Cormorant Garamond";font-style:normal;font-weight:600;font-display:swap;src:url(data:font/woff2;base64,' +
      latin.toString('base64') +
      ') format("woff2")}\n',
  );
}

const scene = await build({
  stdin: {
    resolveDir: fileURLToPath(web),
    contents: `
    import {LakeScene} from './src/components/marks/LakeScene.tsx';
    document.getElementById('postcard').replaceChildren(LakeScene({at:new Date()}));
  `,
  },
  bundle: true,
  absWorkingDir: fileURLToPath(web),
  tsconfigRaw: { compilerOptions: { jsx: 'react', jsxFactory: 'paint' } },
  write: false,
  jsx: 'transform',
  jsxFactory: 'paint',
  loader: { '.css': 'empty' },
  format: 'iife',
  plugins: [
    {
      name: 'standalone-postcard',
      setup(tool) {
        tool.onResolve({ filter: /^(react|\.\.\/\.\.\/app\/theme\.js)$/ }, (args) => ({
          path: args.path,
          namespace: 'lab',
        }));
        tool.onLoad({ filter: /.*/, namespace: 'lab' }, (args) => ({
          resolveDir: fileURLToPath(web),
          contents:
            args.path === 'react'
              ? "export const useId=()=>'-gate'"
              : "export {marks} from '../../config/brand.json'",
        }));
      },
    },
  ],
  banner: {
    js: `// Generated from LakeScene.tsx by export-lake.mjs
function paint(tag,attrs,...children){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [name,value] of Object.entries(attrs??{})){
    if(name==='key')continue;
    const attr=name==='className'?'class':name==='viewBox'?name:name.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase());
    node.setAttribute(attr,value);
  }
  node.append(...children.flat().filter(Boolean));
  return node;
}`,
  },
});
const script = scene.outputFiles[0].text;
if (/<\/script/i.test(script)) throw Error('Invalid inline SVG script');
await writeFile(output('lake.txt'), script);
