/**
 * Names the service worker's cache after the build. public/sw.js keeps its pages and hashed bundles in one cache, and its activate step deletes
 * every cache with another name: with a fixed name each deploy's bundles piled up for ever, with a name that changes per build the old ones go
 * when the new worker takes over. vite.config.ts calls this on the built sw.js. `assetNames` are the files in dist/assets, whose names carry
 * their content hash, so the name changes exactly when a bundle does (and is the same for the same build).
 */
export function stampServiceWorker(source: string, assetNames: string[]): string {
  const line = /const VERSION = "(cove-v3)";/;
  if (!line.test(source)) throw new Error('sw.js has no `const VERSION = "cove-v3";` line to stamp');
  // FNV-1a over the worker and the sorted bundle names: no crypto module needed, and only the cache's name depends on it.
  const text = source + "\n" + [...assetNames].sort().join("\n");
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return source.replace(line, (_m, v: string) => `const VERSION = "${v}-${h.toString(16).padStart(8, "0")}";`);
}
