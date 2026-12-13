# Credits

The meal artwork, app, presentation and instrumental track were made for Mealtime. Photos illustrate the meal planning flow. They do not establish what a restaurant serves.

Interface icons use [Lucide](https://lucide.dev/) under its [included license](web/LUCIDE-LICENSE.txt).

The typefaces are bundled locally under the SIL Open Font License. [DM Sans](web/fonts/OFL-dmsans.txt) is used for controls, [Instrument Serif](web/fonts/OFL-instrumentserif.txt) for dinner details and [Fraunces](web/fonts/OFL-fraunces.txt) for the wordmark.

The NYC directory uses [DOHMH restaurant inspection records](https://data.cityofnewyork.us/d/43nn-pn8j) and [city address points](https://data.cityofnewyork.us/d/uf93-f8nk) from NYC Open Data. [Additional menu selections](netlify/server/nyc-menus.mjs) link to each restaurant or brand.

Area maps use [MapLibre GL JS](https://maplibre.org/) under its BSD license, [OpenFreeMap](https://openfreemap.org/) vector tiles, [OpenMapTiles](https://openmaptiles.org/), [OpenStreetMap](https://www.openstreetmap.org/copyright) data, and [Photon](https://photon.komoot.io/) place search.

## Unsplash photographs

- [Photo 9](https://images.unsplash.com/photo-1414235077428-338989a2e8c0)
- [Photo 10](https://images.unsplash.com/photo-1551183053-bf91a1d81141)
- [Photo 11](https://images.unsplash.com/photo-1476224203421-9ac39bcb3327)
- [Photo 12](https://images.unsplash.com/photo-1552566626-52f8b828add9)
- [Photo 13](https://images.unsplash.com/photo-1517248135467-4c7edcad34c4)
- [Photo 14](https://images.unsplash.com/photo-1481931098730-318b6f776db0)
- [Photo 15](https://images.unsplash.com/photo-1579871494447-9811cf80d66c)

## Public references

- [EEG/HACK tracks](https://hack.nyueeg.org/tracks/) and [rules](https://hack.nyueeg.org/rules/)
- [Netlify Server](https://www.netlify.com/blog/introducing-netlify-server/)
- [String Web Access](https://docs.usestring.ai/get-started/authentication) and [menu search](https://docs.usestring.ai/search)
- [Bilt member tools](https://mcp.bilt.com/docs) and [Checkout](https://developers.bilt.com/docs/#checkout-sdk/description/quick-start)
- [The Odeon](https://www.theodeonrestaurant.com/menus/), [Nobu Downtown](https://www.noburestaurants.com/downtown/menus) and [Tamarind Tribeca](https://www.tamarindtribeca.com/cocktails/)
- [Gran Morsi menu](https://www.granmorsi.com/menu), [One White Street menu](https://onewhitestreetnyc.com/a-la-carte), [One White Street FAQ](https://onewhitestreetnyc.com/faqs), [Pepolino](https://www.pepolino.com/) and [Bubby’s](https://www.bubbys.com/menus/)

## Explore feed

- US cities and towns are derived from the Census Bureau’s 2025 Gazetteer files for [places](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_place_national.zip) and [county subdivisions](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_cousubs_national.zip). The build uses [tz-lookup](https://www.npmjs.com/package/tz-lookup) for approximate time zones.
- Outside the NYC catalog, String Web Access searches public [OpenTable](https://www.opentable.com/) restaurant pages. Photos load from OpenTable’s image service. Menus may also come from restaurant websites.

- [NYC Neighborhood Boundaries](https://github.com/chriswhong/nyc-neighborhood-boundaries) by Chris Whong, derived from Zillow. The selected polygons in [nyc-boundaries.js](web/nyc-boundaries.js) use rounded, relative coordinates and retain the [CC BY-SA 4.0 license](https://creativecommons.org/licenses/by-sa/4.0/). Boundaries are approximate. Regenerate with `node scripts/nyc-boundaries.mjs`.

- [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) provide place and street data via [OpenFreeMap](https://openfreemap.org/).
- [String Web Access](https://docs.usestring.ai/fetch/response-formats) was used to locate venue photography. [Photo sources](scripts/venue-photos.mjs) lists each restaurant website and the corresponding image URL. Photos belong to their respective photographers and venues. Check reuse rights before commercial distribution.

- Additional [Explore photo sources](scripts/explore-sources.json) pair each NYC permit with its restaurant website and the image used for the optimized preview. Website links were identified in part through [The Infatuation’s New York guides](https://www.theinfatuation.com/new-york). Photo rights remain with their owners.

## NYC directory review

The December 12, 2026 review matched branches to MaxWorth’s NYC directory by address and name, to [OpenTable network listings](https://www.opentable.com/sitemap.xml) by unique name and borough or neighborhood, and to booking links in [The Infatuation’s New York guides](https://www.theinfatuation.com/new-york) by name and location. Other references included restaurant websites and [It's a Date, NYC Restaurant Reservation Release Dataset](https://itsadate.nyc/data/nyc-restaurant-reservation-rules), schema 1.0, December 6, 2026. The published catalog omits third-party booking links. Bilt supplies any provider handoff after a live availability check. Some restaurants accept reservations only for certain services or group sizes.
