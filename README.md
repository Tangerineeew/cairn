# Cairn for TREK

A cairn is a small pile of stones that marks the way. Cairn is a tab in every trip where your group puts places to stay or eat, events, tours or parking side by side, scores them together, and adds the one you choose to the trip.

## Screenshots

![An overview of places to stay, with three selected to compare](docs/screenshot.png)

## What it does

- **Browse, then choose.** Every comparison opens as an overview of its candidates. Open one to read and score it, or select two or more to compare them criterion by criterion.
- **Find a comparison.** Switch between them in the top row, or on a phone by tapping the name at the top. Search all of them, archived ones included, by name, candidate, traveler, type or date, or filter them by type and day.
- **For all of you, or some.** A comparison is for everyone in the trip unless you choose its travelers. Then only they see it, and only their scores count.
- **Your own criteria.** Each type of booking starts from criteria that suit it, which you can add to, change, sort and lay out. They work like the properties of a note in Fieldnotes: text, numbers, stars, checkboxes, selects, tags, dates, amounts, scores and links.
- **Opening hours by the day.** Restaurants and parking have them for each day of the week, as places in TREK do. A restaurant can have lunch and dinner apart.
- **Fill in from a link.** Airbnb, Jalan, Trip.com and Rakuten Travel pages are read for you, and so is what Google Maps, Amap or NAVER Map share. For sites such as Booking.com and Agoda, a bookmark collects the same from the page you have open.
- **Search for a place.** Type a name or an address and choose from what is found. For mainland China, an admin can add [a key for Amap](#a-key-for-amap).
- **Up to 12 pictures each.** Choose, drop or paste them, label what they show, and compare the same view of every candidate. They are redrawn in your browser, which removes the location a camera writes into them.
- **Honest prices.** Only prices that treat taxes alike compete for the lowest, and totals only for the same dates, guests and rooms. Ratings from different sites are never converted into each other.
- **Say where it is from.** A price or a rating can name its site. Those usual around the candidate come first, about a hundred are found by typing, and any other name works too.
- **Decide together.** Everyone scores each candidate from 0 (no) to 10 (really want it) and can add a reason. By average, anything someone gave a 0 comes last.
- **An order of your own.** Sort by average score, price, rating or date added, or drag the cards into place. Only you see that order, on every device.
- **Archive what is out.** Press *Archive* or drag a candidate to the basket in the lower left corner; it keeps its scores and can be restored at any time. A whole comparison can be archived too.
- **Add to the trip.** Choosing a candidate adds it as a place, with a pending booking if you want one. If the trip may already have the place, you can link that instead. See [What goes into the trip](#what-goes-into-the-trip).
- **After the decision.** The overview shows what you chose in front, with its date, its address, everyone's scores and a button to the place in TREK.
- **By mouse, touch or keyboard.** Every gesture has a button, `?` lists the shortcuts, and animations follow your reduced-motion setting.

## Setup

Cairn needs TREK 5.3.0 or later.

1. Build `dist/cairn.zip` as described under [Development](#development), then upload and activate it under **Admin → Plugins**. No settings are required; [a key for Amap](#a-key-for-amap) is optional.
2. Open a trip and choose the **Cairn** tab.
3. Optional, on a computer: in *Add a candidate*, open *Fill in from a link*, then *Use a bookmark for Booking.com, Agoda and similar sites*, and drag the button *Cairn Quick Pick* to your bookmarks bar. If it cannot be dragged, the steps to add it by hand are there too, in the words of your browser.

## Who can do what

Only members of a trip can see its comparisons, and one that has travelers assigned only those: for anyone else, the owner of the trip included, it is nowhere to be found. Once none of its travelers can open it any more, because they left the trip or are guests, the owner gets it back, to choose others or delete it. Guests can be travelers and count as guests, but have no account to see a comparison or score with. TREK does not tell plugins who is a guest, so Cairn goes by the username it gives them; those added by an old version of TREK, which gave none like that, count as members.

Whoever sees a comparison can score, also with read-only access. Changing a comparison, its travelers included, archiving or restoring it or its candidates, deleting either, and adding one to the trip take the right to edit the trip's places and days, as set by your TREK admin. A booking, and with it a stay, also takes the right to edit bookings; without it you are only asked about the place.

## What goes into the trip

Before anything is written, you are asked whether to create a pending booking too. It takes the dates of the candidate or the comparison, and only without any are you asked for them. An accommodation gets its stay along with the booking, as TREK has no stay without one. No cost is recorded.

Phone, email and opening hours go along. TREK has one span a day, so lunch and dinner become one there and stand in the notes in full. A plugin cannot set the travelers of a booking, so their names go into its notes, and you assign them in TREK once more. Everyone in the trip sees what was added, also from a comparison that is for some of you.

A place of the trip with the same name within 150 metres is linked to start with; others that may be the same are listed for you to choose. A linked place only gets what it does not have yet. What is in it, and any stay, booking or stop at it, stays as it is.

From an archived comparison you can still add a candidate as a place. That does not count as choosing it, and it gets no booking, day or time.

## Permissions

| Permission | Why |
|---|---|
| `db:own` | Stores comparisons, candidates, pictures and scores in the plugin's own database |
| `db:read:trips`, `db:read:users` | Checks membership, and reads the trip's days, places, stays, bookings and member names |
| `db:write:places`, `db:write:accommodations`, `db:write:itinerary` | Adds the candidate you choose to the trip, or fills in what a place there does not have yet, and moves what an interrupted try left there |
| `db:read:categories` | Lists your place categories, so that the new place gets one |
| `db:write:reservations` | Creates a pending booking for the candidate, only when you ask for it |
| `rates:read` | Shows prices in the trip's currency next to the original |
| `ws:broadcast:trip` | Refreshes the tab for everyone who has it open |
| `events:subscribe` | Listens for `trip:deleted` only, to delete the comparisons of a trip that is deleted in TREK |
| `hook:user-data` | Deletes a person's scores and orders along with their account and takes them off the travelers, and puts into a data export both, what they created or archived, and small copies of the pictures they added |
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

A trip can have 50 comparisons, archived ones and those you cannot see included, each with up to 40 candidates and 40 criteria. Only archived candidates can be deleted for good.

TREK gives a plugin 256 MB for everything it stores, shared by all trips on the server. Cairn uses seven eighths of that for pictures and lets one trip take half of those, about 117 MB. A picture takes at most 0.4 MB, so 40 candidates always have room for 6 each. Beyond that an upload is refused and says so; the rest of the form is saved.

## Trademarks

The names and logos of platforms are trademarks of their owners. Cairn uses them only to mark where a price or a rating is from, and is not affiliated with or endorsed by any of them.

## Development

With Node.js 22.13 or later, run `npm install`, then `npm run pack`, which validates the plugin and writes `dist/cairn.zip`. `npm test` runs the tests and `npm run check` the type check. The code takes the plugin's id and name from `trek-plugin.json`; only this README repeats the name.

Where to start reading:

- `shared/` is used by both sides. `booking-types.cjs` holds everything in which the types differ, `platforms.cjs` is the table of platforms, and `regions.cjs` decides which of them are listed first and which search is asked first.
- On the server, `visible` in `server/access.cjs` decides who may know of a comparison, and everything that reads or changes one goes through it. `server/trip-write.cjs` writes into the trip, and `server/store.cjs` holds the tables and their migrations.
- In the client, `use-board.ts` holds what is on screen, `engine.ts` works out where each card stands and moves it there, and `board.tsx` turns gestures into both. `use-shelf.ts` holds which comparison is open.
