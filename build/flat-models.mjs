// Build step for vite.config.ts, in plain JavaScript so the type check needs no Node type definitions.
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A Vite plugin. Moves every model and texture to the top level of the build: `models/car-kit/debris-tire.glb` becomes
 * `car-kit-debris-tire.glb`, and its texture `Textures/colormap.png` becomes `car-kit-colormap.png`. The
 * CrazyGames file host served only the top-level files of the uploaded zip ("Missing resource" for every
 * file in a folder). src/view/assets.ts loads the flat names in builds and the folders in dev.
 */
export function flatModels() {
  let outDir = 'dist';
  return {
    name: 'flat-models',
    apply: 'build',
    configResolved: (config) => {
      outDir = config.build.outDir;
    },
    closeBundle: () => {
      const models = join(outDir, 'models');
      for (const kit of readdirSync(models, { withFileTypes: true })) {
        if (!kit.isDirectory()) continue;
        const dir = join(models, kit.name);
        for (const file of readdirSync(dir)) {
          if (!file.endsWith('.glb')) continue;
          writeFileSync(join(outDir, `${kit.name}-${file}`), retexture(readFileSync(join(dir, file)), kit.name));
        }
        for (const texture of readdirSync(join(dir, 'Textures'))) {
          cpSync(join(dir, 'Textures', texture), join(outDir, `${kit.name}-${texture}`));
        }
      }
      cpSync(join(models, 'CREDITS.md'), join(outDir, 'models-CREDITS.md'));
      rmSync(models, { recursive: true });
    },
  };
}

/** A GLB with its texture paths changed from `Textures/x.png` to `<kit>-x.png` (the JSON chunk rewritten). */
function retexture(glb, kit) {
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
  for (const image of json.images ?? []) {
    if (image.uri) image.uri = `${kit}-${image.uri.split('/').pop()}`;
  }
  let text = JSON.stringify(json);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const chunk = Buffer.from(text, 'utf8');
  const rest = glb.subarray(20 + jsonLength);
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0); // glTF
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(20 + chunk.length + rest.length, 8);
  header.writeUInt32LE(chunk.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16); // JSON
  return Buffer.concat([header, chunk, rest]);
}
