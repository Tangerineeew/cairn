# Cairn

**English** | [简体中文](README.zh-CN.md)

**Pick the next stop, together.**

Cairn is a plugin for [TREK](https://github.com/liketrek/TREK), the self-hosted trip planner. It gives every trip a tab where your group puts places to stay, restaurants, events, tours or parking side by side, scores them together, and adds the one you choose to the trip.

Works with TREK 5.0.0 or later · See [Releases](https://github.com/Tangerineeew/cairn/releases) · [MIT license](./LICENSE)

## Screenshots

![Cairn on a laptop, comparing three places to stay in Dali with the best-scored one in front, and on a phone after it was chosen](./docs/screenshot.png)

## What it does

TREK holds what a trip already contains: its places, days and bookings. Cairn is for the step before that, when there are five hotels in five browser tabs and three people with an opinion. The candidates, their prices and what everyone thinks of them stay in one place, and only what you choose goes into the trip. Cairn books nothing with anybody and does not follow prices: it compares what you enter or have read from a page.

A cairn is a small pile of stones that marks the way.

### Collect candidates

<table>
<tr>
<td width="50%" valign="top">
<p><b>Fill in from a link</b><br>Paste the page of a listing on Airbnb, Jalan, Trip.com or Rakuten Travel, or what Google Maps or Amap shares, and Cairn fills in what it finds there. See <a href="#reading-a-link">Reading a link</a>.</p>
<p><b>A bookmark for other sites</b><br>On hotel pages of sites such as Booking.com and Agoda, the bookmark <i>Cairn Quick Pick</i> copies the details of the page you have open, for you to paste into Cairn.</p>
<p><b>Search for a place</b><br>Type a name or an address and choose from what is found. For mainland China, an admin can add <a href="#a-key-for-amap">a key for Amap</a>.</p>
</td>
<td width="50%" valign="top"><img src="./docs/link.png" alt="Adding a candidate: its name, address, coordinates, rating and picture were filled in from an Airbnb link" width="100%"></td>
</tr>
</table>

<table>
<tr>
<td width="33%" valign="top"><p><b>🗂️ Six types</b><br>Accommodation, restaurant, event, guided tour, parking and other. Each starts from criteria that suit it.</p></td>
<td width="33%" valign="top"><p><b>🖼️ Up to 12 pictures each</b><br>Choose, drop or paste them, and label what they show. They are redrawn in your browser, which removes the location a camera writes into them.</p></td>
<td width="33%" valign="top"><p><b>🕘 Opening hours by the day</b><br>Restaurants and parking have them for each day of the week. A restaurant can have lunch and dinner apart.</p></td>
</tr>
</table>

### Compare

<table>
<tr>
<td width="50%" valign="top"><img src="./docs/compare.png" alt="Three places to stay side by side, with their prices, ratings, facilities and scores; the lowest price is marked" width="100%"></td>
<td width="50%" valign="top">
<p><b>Browse, then compare</b><br>Every comparison opens as an overview. Open a candidate to read it, or select two or more to see them criterion by criterion.</p>
<p><b>Your own criteria</b><br>Add, change, sort and lay out what you compare: text, numbers, stars, checkboxes, selects, tags, dates, amounts, scores and links.</p>
<p><b>The same view of each</b><br>Pictures with the same label, such as the room, are shown next to each other.</p>
</td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top"><p><b>⚖️ Only like with like</b><br>A price competes for the lowest only against prices for the same thing, and ratings from different sites are never converted into each other. See <a href="#how-prices-and-scores-are-ranked">How prices and scores are ranked</a>.</p></td>
<td width="50%" valign="top"><p><b>🏷️ Say where it is from</b><br>A price or a rating can name its site. Those usual around the candidate come first, about a hundred are found by typing, and any other name works too.</p></td>
</tr>
</table>

### Decide together

<table>
<tr>
<td width="50%" valign="top">
<p><b>Everyone scores</b><br>Each of you gives a candidate 0 (no) to 10 (really want it), and a reason if you like.</p>
<p><b>For all of you, or some</b><br>A comparison is for everyone in the trip unless you choose its travelers. Then only they see it, and only their scores count. See <a href="#who-can-do-what">Who can do what</a>.</p>
<p><b>An order of your own</b><br>Sort by average score, price, rating or date added, or drag the cards into place. Only you see that order, on every device.</p>
</td>
<td width="50%" valign="top"><img src="./docs/score.png" alt="A candidate opened from the overview, with the scores and reasons of three travelers" width="100%"></td>
</tr>
</table>

### Add it to the trip

<table>
<tr>
<td width="50%" valign="top"><img src="./docs/trip.png" alt="Cairn asks whether to create a booking too, with buttons to add only the place or the place with a booking" width="100%"></td>
<td width="50%" valign="top">
<p><b>A place, and a booking if you want one</b><br>Choosing a candidate adds it to the trip as a place. Cairn asks whether to note a pending booking as well.</p>
<p><b>No second copy</b><br>If the trip may already have the place, you can link that instead. See <a href="#what-goes-into-the-trip">What goes into the trip</a>.</p>
</td>
</tr>
</table>

### Afterwards

<table>
<tr>
<td width="50%" valign="top">
<p><b>What you chose, in front</b><br>The overview shows it with its date, its address, everyone's scores and a button to the place in TREK.</p>
<p><b>Archive what is out</b><br>Press <i>Archive</i> or drag a candidate to the bin in the lower left corner. It keeps its scores and can be restored at any time; a whole comparison can be archived too.</p>
<p><b>Find a comparison</b><br>Search all of them, archived ones included, by name, candidate, traveler, type or date, or filter them by type and day.</p>
</td>
<td width="50%" valign="top"><img src="./docs/chosen.png" alt="The overview after choosing: the chosen place is large and in front, with its dates, address, scores and a button to the trip" width="100%"></td>
</tr>
</table>

### On every screen

<img src="./docs/phone.png" alt="Cairn on a phone: the overview, one candidate, and a comparison of three in the dark theme" width="100%">

It works by mouse, touch or keyboard: every gesture has a button, `?` lists the shortcuts, and animations follow your reduced-motion setting. On a phone, tap the name at the top to switch comparisons.

### In your language

The interface and its messages follow TREK's language setting, in all 28 of its languages: English, Simplified Chinese, Traditional Chinese, Japanese, Korean, Thai, Vietnamese, Indonesian, German, Spanish, Catalan, French, Italian, Dutch, Brazilian Portuguese, Swedish, Estonian, Hungarian, Czech, Slovak, Polish, Ukrainian, Russian, Greek, Turkish, Azerbaijani, Arabic and Hebrew, the last two from right to left. Apart from English and Simplified Chinese, no native speaker has read the translations yet, so corrections are welcome.

## Setup

1. As an administrator, open **Admin → Plugins** in TREK. Find **Cairn** under **Discover** and install it, or download its ZIP file from the [Releases](https://github.com/Tangerineeew/cairn/releases) page and install it with **Upload plugin**.
2. Turn on **Cairn**. New plugins start switched off. No settings are required; [a key for Amap](#a-key-for-amap) is optional.
3. Open a trip and choose the **Cairn** tab.
4. Optional, on a computer: in *Add candidate*, open *Fill in from a link*, then *Use a bookmark for Booking.com, Agoda and similar sites*, and drag the button *Cairn Quick Pick* to your bookmarks bar. If it cannot be dragged, the steps to add it by hand are there too, in the words of your browser.

> [!WARNING]
> Uninstalling Cairn deletes everything it stores: comparisons, candidates, pictures and scores. Back up TREK before you uninstall it. Updating to a newer release keeps everything.

## Who can do what

| To do this | You need |
|---|---|
| See a comparison, and score in it | To be a member of the trip and, if it has travelers assigned, one of them. Read-only access is enough |
| Create or change a comparison, read a link, search for a place, archive, restore, delete, add a place to the trip | Also the right to edit the trip's places and days, as set by your TREK admin |
| Create a booking, and with it a stay | Also the right to edit bookings. Without it you are only asked about the place |

A comparison with travelers is nowhere to be found for anyone else, the owner of the trip included. Once none of its travelers can open it any more, because they left the trip or are guests, the owner gets it back, to choose others or delete it.

Guests can be travelers and count as guests, but have no account to see a comparison or score with. TREK does not tell plugins who is a guest, so Cairn goes by the username it gives them; those added by an old version of TREK, which gave none like that, count as members.

## How prices and scores are ranked

- **Lowest price.** Only prices that treat taxes alike compete, and totals only for the same dates, guests and rooms. Other currencies are converted with TREK's rates.
- **Ratings.** They are ranked only within one site and one scale.
- **Average score.** Anything someone gave a 0 comes last, however high its average; what nobody has scored yet comes just before that.

## What goes into the trip

**Asked first.** Before anything is written, you are asked whether to create a pending booking too. It is only noted in TREK: nothing is booked with the provider, and no cost is recorded. The same question offers to archive the comparison afterwards.

**Dates.** The booking takes the dates of the candidate or the comparison, and only without any are you asked for them. An accommodation gets its stay along with the booking, as TREK has no stay without one. Anything else that has a date goes on that day.

**Details.** The address, coordinates, link, category, phone, email and opening hours go along; the criteria you filled in and your notes go into the notes of the place. Notes can use the same Markdown as there. TREK has one span of opening hours a day, so lunch and dinner become one there and stand in the notes in full. Pictures and scores stay in Cairn.

**Travelers.** A plugin cannot set the travelers of a booking, so their names go into its notes, and you assign them in TREK once more. Everyone in the trip sees what was added, also from a comparison that is for some of you.

**Places the trip already has.** One with the same name within 150 meters is linked to start with, and so is one with the same name where either has no coordinates and their addresses do not contradict each other. Others that may be the same are listed for you to choose. A linked place only gets what it does not have yet. What is in it, and any stay, booking or stop at it, stays as it is.

**Archived comparisons.** You can still add a candidate from one as a place. That does not count as choosing it, and it gets no booking, day or time.

## Permissions

| Permission | Why |
|---|---|
| `db:own` | Stores comparisons, candidates, pictures and scores in the plugin's own database |
| `db:read:trips`, `db:read:users` | Checks membership, and reads the trip's days, places, stays, bookings and member names |
| `db:write:places`, `db:write:accommodations`, `db:write:itinerary` | Adds the candidate you choose to the trip, or fills in what a place there does not have yet, and moves what an interrupted try left there |
| `db:read:categories` | Lists your place categories, so that the new place gets one |
| `db:write:reservations` | Creates a pending booking for the candidate, only when you ask for it |
| `rates:read` | Shows prices in the trip's currency next to the original, and compares those in different currencies |
| `ws:broadcast:trip` | Refreshes the tab for everyone who has it open |
| `events:subscribe` | Listens for `trip:deleted` only, to delete the comparisons of a trip that is deleted in TREK |
| `hook:user-data` | Deletes a person's scores and orders along with their account and takes them off the travelers, and puts into a data export both, what they created or archived, and small copies of the pictures they added |
| `http:outbound:www.airbnb.com`, `http:outbound:a0.muscache.com` | Reads an Airbnb page you paste, and its picture |
| `http:outbound:www.jalan.net`, `http:outbound:cdn.jalan.jp` | The same for Jalan |
| `http:outbound:www.trip.com`, `http:outbound:*.tripcdn.com` | The same for Trip.com |
| `http:outbound:travel.rakuten.co.jp`, `http:outbound:trvimg.r10s.jp` | The same for Rakuten Travel |
| `http:outbound:maps.app.goo.gl`, `http:outbound:surl.amap.com` | Asks where a short link you paste from Google Maps or Amap leads. See [Reading a link](#reading-a-link) |
| `http:outbound:places.liketrek.com` | Searches for a place, only when you ask for it. See [Searching for a place](#searching-for-a-place) |
| `http:outbound:restapi.amap.com` | Searches for a place in mainland China, only with a key from the admin. See [A key for Amap](#a-key-for-amap) |

Two cases leave a deleted trip's comparisons behind in the plugin's database, because no event reaches the plugin: the trip is deleted while Cairn is turned off, or it goes along with its owner's account. Up to TREK 5.3.1, plugins are not told when an account is deleted either, so that person's scores stay in the database too.

## What is sent, and to whom

Your TREK server makes these requests, not your browser, and only when you paste a link, press *Read* or search. Whoever is asked sees the address of your server.

### Reading a link

**Booking sites.** Cairn reads the page of a single listing or hotel on Airbnb, Jalan, Trip.com and Rakuten Travel. It builds the address of the page from the number of the listing, so what a link carries for tracking is not sent. For other sites there is the bookmark: it reads the page in your own browser, puts the details on your clipboard, and sends nothing anywhere.

**Short links of maps.** The apps of Google Maps and Amap share a short link (`maps.app.goo.gl`, `surl.amap.com`). Google or Amap is asked for that link once, and only the address it leads to is used: the name and coordinates stand in it, and with Amap the street address too. No page of a map is opened, and nothing else about you or the trip is sent. The candidate keeps the short link, as the long address carries details of whoever shared it. Where the link is dead, leads elsewhere or is not answered in time, the form says that nothing was read; the link is kept, and you search for the place or fill it in by hand.

**Long links of maps.** Those of Google Maps, `uri.amap.com/marker` and `wb.amap.com` are read without asking anybody. The middle of the map (`@…` in a Google link) is not taken for the place.

**NAVER Map.** Its links have neither a name nor coordinates in them, and your server never asks NAVER, so the form asks you to search under *Place*. The same goes for the old `goo.gl/maps` links. Where a candidate or a place of the trip lies in South Korea, or you search in Korean, there is also *Look it up in NAVER Map*, which opens NAVER's own search in your browser when you press it.

**Shared text.** Text that is shared along with a link of these three maps is read too. None of them documents it, so Cairn goes by what the lines look like and leaves out what is in doubt.

**Coordinates.** Those from Amap are converted from GCJ-02 in mainland China; for `wb.amap.com` Amap does not document which system they are in, so this is an assumption. Those of Google Maps in mainland China can be a few hundred meters off, and the form says so. Coordinates that are out of range are left out. Without any, the name goes into the search under *Place*: press the button there and choose from the results, or enter latitude and longitude yourself. The name and address that were shared stay unless you take the others.

### Searching for a place

A search starts when you press Enter or the search button, not while you type. It goes to `places.liketrek.com`, the public index behind TREK's own search, and carries three things: the words you typed, the language of the interface, and a reference point, so that places nearby come first.

The reference point is the middle of the candidates in the comparison that have coordinates and are not archived or, without any, of the places in the trip, rounded to two decimals, about a kilometer. It is left out where those lie more than about 60 km from their middle. Nothing says who is asking or for which trip, in the request or in its headers.

There is no key for the index, so all installations share an allowance; once it is used up, the form says so and can still be filled in by hand. Results marked OpenStreetMap are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), those marked TREK come from the [Overture Maps Foundation](https://overturemaps.org).

### A key for Amap

Without a key, no search goes to Amap. An admin can enter one in the settings of the plugin: a “Web服务” key of their own from [lbs.amap.com](https://lbs.amap.com). TREK stores it encrypted and shows it to nobody again. Whoever enters it has to keep to [Amap's terms of service](https://lbs.amap.com/pages/terms/), which restrict storing results and showing them outside Amap; please read them first.

With a key, who is asked depends on the reference point:

| Reference point | Who is asked |
|---|---|
| In mainland China | Amap first; the public index if Amap knows nothing that fits or does not answer |
| Elsewhere | Only the public index |
| None | The public index first; Amap only if that finds nothing, and only if there is no candidate or place to go by or one of them lies in mainland China |

Amap (`restapi.amap.com`) gets the words you typed, the reference point, if there is one, converted to its own coordinates, and the key; no language, as its answers are in Chinese. One search is one request. Results are marked 高德地图 and are not stored; only the one you choose goes into the form, with its coordinates converted back to WGS84. When Amap refuses, the plugin's log in the admin panel says why: the key is not valid, the allowance is used up, there were too many requests at once, or there was no answer in time.

## Limits

| | At most |
|---|---|
| Comparisons in a trip, archived ones and those you cannot see included | 50 |
| Candidates in a comparison | 40 |
| Criteria in a comparison | 40 |
| Pictures of a candidate | 12 |
| Pictures of a trip | about 117 MB |

TREK gives a plugin 256 MB for everything it stores, shared by all trips on the server. Cairn uses seven eighths of that for pictures and lets one trip take half of those. A picture takes at most 0.4 MB, so 40 candidates always have room for 6 each. Beyond that an upload is refused and says so; the rest of the form is saved.

A candidate has to be archived before it can be deleted for good.

## Trademarks

The names and logos of platforms are trademarks of their owners. Cairn uses them only to mark where a price or a rating is from, and is not affiliated with or endorsed by any of them.

## Development

With Node.js 22.13 or later, in a copy of [this repository](https://github.com/Tangerineeew/cairn):

```bash
npm install
npm run pack   # validates the plugin and writes dist/cairn.zip
npm test       # runs the tests
npm run check  # checks the types
```

To try your own build, install `dist/cairn.zip` with **Upload plugin** under **Admin → Plugins** and turn it on.

The code takes the plugin's id and name from `trek-plugin.json`; only this README and its translation repeat the name.

Where to start reading:

- `shared/` is used by both sides. `booking-types.cjs` holds everything in which the types differ, `platforms.cjs` is the table of platforms, and `regions.cjs` decides which of them are listed first and which search is asked first.
- On the server, `visible` in `server/access.cjs` decides who may know of a comparison, and everything that reads or changes one goes through it. `server/trip-write.cjs` writes into the trip, and `server/store.cjs` holds the tables and their migrations.
- In the client, `use-board.ts` holds what is on screen, `engine.ts` works out where each card stands and moves it there, and `board.tsx` turns gestures into both. `use-shelf.ts` holds which comparison is open.
- English and Simplified Chinese stand in the code itself, the other languages in `client/locales/`, one file each.

## License

[MIT](./LICENSE). Third-party licenses are in `client/THIRD-PARTY-NOTICES.txt` of the package, and where the logos, icons and photos are from in [NOTICE.txt](./NOTICE.txt).
