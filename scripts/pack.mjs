import { mkdir, cp, readFile, writeFile } from "node:fs/promises";
import { gzipSync } from 'node:zlib'
// Netlify can serve the large city file uncompressed. Keep JSON as a fallback.
await writeFile('web/us-cities.bin', gzipSync(await readFile('web/us-cities.json'), { level: 9 }))
for (const ext of ['js', 'css']) {
  await cp('node_modules/maplibre-gl/dist/maplibre-gl.' + ext, 'web/maplibre-gl.' + ext)
}
await cp('node_modules/maplibre-gl/LICENSE.txt', 'web/MAPLIBRE-LICENSE.txt')
// Publish only presentation deliverables, never working notes, credentials or logs.
await mkdir("web/show", { recursive: true });
const viewer = await readFile("output/index.html", "utf8");
await writeFile(
  "web/show/index.html",
  viewer.replaceAll("../web/fonts/", "../fonts/"),
);
for (const name of [
  "slides",
  "pdf/Mealtime.pdf",
  "Mealtime-Dec13.mp4",
  "Mealtime-Dec13-read-along.html",
  "pdf/Mealtime-Dec13-voiceover.pdf",
  "Mealtime-pitch.pdf",
]) {
  await cp("output/" + name, "web/show/" + name, { recursive: true });
}

await import('./cache-photos.mjs')

await import('./build-explore.mjs')
