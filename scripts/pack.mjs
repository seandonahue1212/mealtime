import { mkdir, cp, readFile, writeFile } from "node:fs/promises";
for (const ext of ['js', 'css']) {
  await cp('node_modules/leaflet/dist/leaflet.' + ext, 'web/leaflet.' + ext)
}
await cp('node_modules/leaflet/LICENSE', 'web/LEAFLET-LICENSE.txt')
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
  "Mealtime-demo.mp4",
  "Mealtime-pitch.pdf",
]) {
  await cp("output/" + name, "web/show/" + name, { recursive: true });
}
