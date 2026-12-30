# Cairn for TREK

A cairn is a small pile of stones that marks the way, and Cairn is a tab in every trip that helps your group pick a place to stay or eat, an event, a tour or somewhere to park: put the options side by side, score them together, and add the one you choose to the trip.

## What it does

- **Browse, then choose.** Every comparison opens as an overview of its candidates. Open one to read all its details and score it; the others lie stacked behind it, and you drag, swipe or use the arrow keys to go through them, sideways on a computer and up and down on a phone. Select two or more to compare them: side by side with each criterion level across them, or, where the screen is too narrow for that, one criterion after another with every candidate below it. Drag one to change the order or to take it out. The button with the four tiles, or a click beside the cards, leads back to the overview, which keeps its place and your selection.
- **Several pictures each.** Up to 12 per candidate: choose several at once, drop them, paste them, or take the one from a link. Drag to sort them, the first is the cover, and label what each one shows: a stay has exterior, room, dining, common areas and surroundings to choose from, a restaurant dishes, menu and ambience, and any picture takes your own words. In the details, turn them with the arrows, the dots (on a computer), a sideways swipe on the picture or `⇧ ←` `⇧ →`, and click one to see all of it. In a comparison, choose a label to see the same thing of every candidate. Pictures are redrawn in your browser at up to 1600 pixels, which also removes the location and other details a camera writes into them.
- **Your own criteria.** A comparison is of one of TREK's booking types: accommodation, restaurant, event, guided tour, parking or other. Each starts from criteria that suit it, 17 for a stay and 7 for a restaurant, which you can add to, change, sort or remove in *Edit comparison*, along with its name, type, dates and guests. Criteria work like the properties of a note in Fieldnotes: a text, number with a unit, stars, checkbox, select, tags, date, amount, score or link, each with its icon. In the form, short ones that follow each other share a line, and so do checkboxes, your own included. Under *Layout* in *Edit comparison* you arrange them yourself: drag criteria onto one line or apart, or press one to choose *Automatic*, *Side by side* or *Full line*; the arrow keys do the same. The form and the details follow it: names stand above what they name, lines with as many criteria share their columns, and what does not fit wraps. A comparison keeps one row for each. The options of a select and of tags have a colour each. You rename, drag and remove them in *Edit comparison*, and whatever you type while filling in a candidate becomes one of them. Renaming an option carries the candidates that use it along, and before a change clears anything already filled in, the window says whose. The criteria Cairn comes with read in each person's own language until somebody renames them. In the details and in a comparison, press any of them, filled in or not, to change it.
- **Fill in from a link.** Optional, in a drawer above the buttons of the form: press its bar or pull it up while you add a candidate or edit one. Airbnb, Jalan, Trip.com and Rakuten Travel pages are read once: name, address, coordinates, rating and picture, as far as the page has them. Only gaps are filled in; where the page differs from what you have, you are told and decide. Another link replaces what the last page filled in. The bar says what came of it. The link that Google Maps or Amap shares works too, as does text shared by them or by NAVER Map: the name, the address and any coordinates in the link are taken from what you paste, and [no page of a map is opened](#maps-and-what-they-share). Of any other site the link is kept, and it names the source of the price and the rating. The link itself can be opened and changed under *Place*. On a computer, a bookmark collects the same details from pages you have open yourself, such as Booking.com and Agoda, for you to paste.
- **Where it is from.** A price and a rating each have a source. You are first offered the site of the link, then what the comparison already uses, platforms of the region and international ones. Typing searches all 26 by their Chinese, English or local names, and any other text is taken as it is. The region follows from the candidates' coordinates and names, or else from the currency of the trip. Most platforms show their logo beside the name; the logos come with the plugin, so nothing is requested from those sites.
- **Fields that suit what goes in.** On a computer you type dates and times or pick them from a calendar and a clock, a stay as one range; a phone opens its own pickers. As in TREK, a booking can only be on the dates of the trip. Currencies start with the one of the trip and are found by code, symbol or name. Stars, from 1 to 5, are lit by a press, a slide or the arrow keys; pressing the last one that is lit clears them. A score takes any scale up to 1000: type what it is and what it is out of.
- **Search for a place.** Under *Place*, type a name or an address and press Enter or the search button. You choose from what is found, and its address and coordinates go into the form. The search uses the public index of TREK and OpenStreetMap, as TREK itself does without a key of its own; it knows few places in mainland China. For those, an admin can add [a key for Amap](#a-key-for-amap). For Korea, a link below the results looks for the same words in NAVER Map; Cairn itself asks nothing of NAVER. Latitude and longitude also take both at once, as every map copies them.
- **Honest prices.** You type the price once, and a switch shows it as a total or per person, by the number of guests; nothing is booked or looked up for your dates. One checkbox says that taxes are included; without it nothing is said about them. Only prices for the same dates, guests and rooms that treat taxes alike compete for the lowest, among the candidates on screen, and the others say why they do not. A rating is a ring around its score, green from 80% of the full score, yellow from 60% and red below. Ratings from different sites are never converted or ranked against each other.
- **Decide together.** Everyone drags a slider from 0 (no) to 10 (really want it) for each candidate and can add a reason. All scores stand on one scale, so disagreement shows at a glance. Candidates go by average, unscored ones after them, and anything someone gave a 0 comes last. The order is settled when you open a comparison or press *Sort by latest scores*, never while you are scoring. Criteria have no weights.
- **Archive what is out.** Select candidates and press *Archive*, or drag them to the basket in the lower left corner, which also takes the one that is open. In *Edit candidate*, the same button is in that corner too. It applies to everyone and shows who did it, with room for a reason. Archived candidates keep their scores but no longer count for prices, order or who still has to score. *Undo* takes it back, and the archive can restore a candidate at any time. Only archived candidates can be deleted permanently, after a confirmation. They still count toward the limit of 40.
- **Add to the trip.** Choosing shows what will be written first. An accommodation becomes a place and a stay with its pending booking. Anything else becomes a place, on a day if you pick one, and you decide whether to create a pending booking as well, which TREK announces to the other members. The place gets the TREK category that fits the type, or the one you pick. No cost is recorded. Doing it twice does not add it twice, and an interrupted attempt continues where it stopped.
- **By mouse, touch or keyboard.** Every gesture has a button, and `?` lists the shortcuts. They pause while you type or set a score. Animations follow your reduced-motion setting.
- **Maps.** Open any candidate in Google Maps, Apple Maps or Amap. These are plain links, for which no map account or key is involved.

## Screenshots

![An overview of places to stay, with three selected to compare](docs/screenshot.png)

## Setup

Cairn needs TREK 5.3.0 or later.

1. Build `dist/cairn.zip` as described under [Development](#development), then upload and activate it under **Admin → Plugins**. No settings are required; [a key for Amap](#a-key-for-amap) is optional.
2. Open a trip and choose the **Cairn** tab.
3. Optional, on a computer: in *Add a candidate*, open *Fill in from a link*, then *Use a bookmark for Booking.com, Agoda and similar sites*, and drag the button *Cairn Quick Pick* to your bookmarks bar. If it cannot be dragged, the steps to add it by hand are there too, in the words of your browser. One you installed under a former name goes on working.

## Who can do what

Only members of a trip can see its comparisons. Every member can score, also with read-only access. Changing a comparison, archiving, restoring or deleting candidates, and adding one to the trip take the right to edit the trip's places and days, as set by your TREK admin. Creating a booking along with the place also takes the right to edit bookings.

## Permissions

| Permission | Why |
|---|---|
| `db:own` | Stores comparisons, candidates, pictures and scores in the plugin's own database |
| `db:read:trips`, `db:read:users` | Checks membership, and reads the trip's days, places, stays, bookings and member names |
| `db:write:places`, `db:write:accommodations`, `db:write:itinerary` | Adds the candidate you choose to the trip |
| `db:read:categories` | Lists your place categories, so that the new place gets one |
| `db:write:reservations` | Creates a pending booking for the candidate, only when you ask for it |
| `rates:read` | Shows prices in the trip's currency next to the original |
| `ws:broadcast:trip` | Refreshes the tab for everyone who has it open |
| `events:subscribe` | Listens for `trip:deleted` only, to delete the comparisons of a trip that is deleted in TREK |
| `hook:user-data` | Deletes a person's scores along with their account, and puts into a data export their scores, what they created or archived, and small copies of the pictures they added |
| `http:outbound:www.airbnb.com`, `http:outbound:a0.muscache.com` | Reads an Airbnb page you paste, and its picture |
| `http:outbound:www.jalan.net`, `http:outbound:cdn.jalan.jp` | The same for Jalan |
| `http:outbound:www.trip.com`, `http:outbound:*.tripcdn.com` | The same for Trip.com |
| `http:outbound:travel.rakuten.co.jp`, `http:outbound:trvimg.r10s.jp` | The same for Rakuten Travel |
| `http:outbound:places.liketrek.com` | Searches for a place, only when you press Enter or the search button. See [What a search sends](#what-a-search-sends) |
| `http:outbound:restapi.amap.com` | Searches for a place in mainland China, only with a key from the admin. See [A key for Amap](#a-key-for-amap) |
| `http:outbound:maps.app.goo.gl`, `http:outbound:surl.amap.com` | Asks where a short link you paste from Google Maps or Amap leads. See [Maps and what they share](#maps-and-what-they-share) |

Two cases leave a deleted trip's comparisons behind in the plugin's database, because no event reaches the plugin: the trip is deleted while Cairn is turned off, or it goes along with its owner's account.

## What a search sends

A place search goes from your TREK server to `places.liketrek.com`, the public index behind TREK's own search, and carries three things: the words you typed, the language of the interface, and a reference point, so that places nearby come first. The point is the middle of the candidates in the comparison that have coordinates and are not archived or, without any, of the places in the trip, rounded to two decimals, about a kilometre. It is left out where those lie more than about 60 km from their middle. Nothing says who is asking or for which trip, in the request or in its headers. There is no key for it, so all installations share an allowance; once it is used up, the form says so and can still be filled in by hand.

Results marked OpenStreetMap are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), those marked TREK come from the [Overture Maps Foundation](https://overturemaps.org).

## Maps and what they share

The apps of Google Maps and Amap share a short link (`maps.app.goo.gl`, `surl.amap.com`). When you paste one or press *Read*, your TREK server asks Google or Amap for that link once, and only takes the address it leads to: the name and coordinates stand in it, and with Amap the street address too. No page of a map is opened. Google or Amap sees your server's address and the link; nothing else about you or the trip is sent. The candidate keeps the short link, as the long address carries details of whoever shared it. Where the link is dead, leads elsewhere or is not answered in time, the form says that nothing was read. The link is kept, and you search for the place or fill it in by hand.

A link from NAVER Map has neither a name nor coordinates in it, and NAVER is never asked, so the form asks you to search under *Place*. The same goes for the old `goo.gl/maps` links.

Text that is shared along with a link is read too. None of the three documents it, so Cairn goes by what the lines look like and leaves out what is in doubt.

Long links are read without asking anybody: those of Google Maps, `uri.amap.com/marker` and `wb.amap.com`. Coordinates from Amap are converted from GCJ-02 in mainland China; for `wb.amap.com` Amap does not document which system they are in, so this is an assumption. The middle of the map (`@…` in a Google link) is not taken for the place, and coordinates that are out of range are left out. Those of Google Maps in mainland China can be a few hundred metres off, and the form says so.

Without coordinates, the name goes into the search under *Place*. Press the button there and choose from the results; the name and address that were shared stay unless you take the others. If nothing is found, enter latitude and longitude yourself.

## A key for Amap

Without a key nothing is ever sent to Amap. An admin can enter one in the settings of the plugin: a “Web服务” key of their own from [lbs.amap.com](https://lbs.amap.com). TREK stores it encrypted and shows it to nobody again. Whoever enters it has to keep to [Amap's terms of service](https://lbs.amap.com/pages/terms/), which restrict storing results and showing them outside Amap; please read them first.

With a key, a search goes to `restapi.amap.com` when the reference point lies in mainland China, and first of all there. If Amap knows nothing that fits, or does not answer, the public index is asked as before. Without a reference point, the index comes first; Amap is only asked when that finds nothing, and only if there is no candidate or place to go by or one of them lies in mainland China. Any other search never reaches Amap. It gets the words you typed, the reference point, if there is one, converted to its own coordinates, and the key; no language, as its answers are in Chinese. One search is one request. Results are marked 高德地图 and are not stored; only the one you choose goes into the form, with its coordinates converted back to WGS84. When Amap refuses, the plugin's log in the admin panel says why: the key is not valid, the allowance is used up, there were too many requests at once, or there was no answer in time.

## Limits

TREK gives a plugin 256 MB for everything it stores, shared by all trips on the server. Cairn uses seven eighths of that for pictures and lets one trip take half of those, about 117 MB. A picture takes at most 0.4 MB, so 40 candidates always have room for 6 each. Beyond that an upload is refused and says so; the rest of the form is saved.

## Trademarks

The names and logos of platforms are trademarks of their owners. Cairn uses them only to mark where a price or a rating is from, and is not affiliated with or endorsed by any of them.

## Development

With Node.js 22.13 or later, run `npm install`, then `npm run pack`, which validates the plugin and writes `dist/cairn.zip`. `npm test` runs the tests and `npm run check` the type check. The code takes the plugin's id and name from `trek-plugin.json`; only this README repeats the name. `shared/booking-types.cjs` holds everything in which the types differ, for the client and the server alike. In the client, `use-board.ts` holds what is on screen, `engine.ts` works out where each card stands and moves it there, and `board.tsx` turns gestures into both. `shared/regions.cjs` decides which platforms are listed first and which search is asked first. `shared/platforms.cjs` is the table of platforms, with the links and types each goes with and whether it has a logo in `client/logos`. `shared/lines.cjs` holds what a line of criteria is, for both sides: neighbours that carry the same word.
