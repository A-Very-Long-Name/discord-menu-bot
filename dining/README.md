# School Dining

[Open the dining board](https://sps-dining.sps-menu-bot.workers.dev/) · [Install the Discord app](https://discord.com/oauth2/authorize?client_id=1547379813101076513) · [Mobile preview](screenshots/campus-mobile.jpg)

The board puts lunch, dinner and service hours on one screen. Anyone with a browser can open it. Discord handles voting and personal reminders. On desktop, the two rows line up with [SPS Weather + Air](https://sps-weather-air.sps-menu-bot.workers.dev/). Long menus can expand to keep every item readable. Phones show the meal cards first, with hours below.

![The school picker with all ten campuses and their dining halls](screenshots/schools.jpg)

## Find a menu

Select the school name at the upper left. The list follows the Discord app’s alphabetical order. Use the arrow keys to browse, Enter to select and Escape to dismiss. The browser remembers your school. A school link takes priority over your saved choice for that visit.

- Share a school with [`?school=cate`](https://sps-dining.sps-menu-bot.workers.dev/?school=cate). Use the date picker or arrows to choose a day, then copy the address to share [a particular meal day](https://sps-dining.sps-menu-bot.workers.dev/?school=taft&date=2026-12-15). Existing `?date=YYYY-MM-DD` links open SPS.
- The automatic view rolls both cards forward at **8 PM campus time**. Cate uses Pacific time. All other campuses use Eastern time. A chosen date stays fixed until you return to today or select **Auto**.
- Select the dining hall on a meal card to open the school’s menu. SPS keeps its Grab ’n Go card and three service rows. Other campuses show a full-width panel below the menu. Lunch and dinner times line up with the meal cards on larger screens and stack on phones.
- The board and its tab icon switch to light mode at sunrise and dark mode at sunset. The sun or moon button overrides the theme for this school until the next sunrise or sunset. Changing the menu date has no effect on the theme. The browser estimates daylight from the campus location using [NOAA’s solar equations](https://gml.noaa.gov/grad/solcalc/solareqns.PDF), without requesting your location. Full screen is available where the browser permits it.

![The Taft School with service hours aligned under lunch and dinner](screenshots/school-hours.jpg)

## What each campus shows

| School and source | Menu | Service hours |
| --- | --- | --- |
| [Cate School](https://cate.flikisdining.com/menu/cate-school-high-school) | Hot lunch and dinner offerings | [FLIK meal schedules](https://cate.api.flikisdining.com/menu/api/schools/) in Pacific time. Weekend brunch uses the lunch window when announced in the lunch menu |
| [Deerfield Academy](https://deerfield.edu/students/dining-hall-and-stores/menu) | Dining hall entrées, sides and dessert | [Student bulletin](https://deerfield.edu/students/) and [2026–27 terms](https://deerfield.edu/wp-content/uploads/2025/08/CALENDAR_2UP_2627.pdf). Sit-down meals may have only a start time |
| [Groton School](https://grotonschool.flikisdining.com/menu/groton-school/) | Entrées and their listed sides, plus dessert | FLIK building hours. [A typical school day](https://www.groton.org/student-life) places lunch around noon. This note appears on full school days with a lunch menu |
| [The Lawrenceville School](https://sites.google.com/lawrenceville.org/dining-menu/home) | Dated meal sections and banquet menus | Tsai Commons regular schedule |
| [The Loomis Chaffee School](https://loomischaffee.flikisdining.com/) | First Grill Main item as entrée, remaining items as sides | [Daily Bulletin](https://www.loomischaffee.org/news/daily-bulletin/open-hours) including weekend brunch |
| [Peddie School](https://peddie.org/events/category/pfs-menus/list) | Full PFS event descriptions, including closures | Timed events for the selected day |
| [Phillips Academy Andover](https://phillipsacademy.mydininghub.com/en/location/paresky-dining) | Paresky Dining, 2nd Floor Home Zone | Published standard and special schedules |
| [St. Paul’s School](https://sps.flikisdining.com/) | Coit entrées, sides, dessert and weekday Grab ’n Go | FLIK meal notices and deli hours. Coit lunch starts at 11 AM and normally ends at 1 PM, or 1:15 PM on Wednesday |
| [The Taft School](https://taft.mydininghub.com/en/location/horace-dutton-taft) | Horace Dutton Taft, Home Zone | Published standard and special schedules |
| [Western Reserve Academy](https://docs.google.com/presentation/d/1xHWF4RymuEc51msed9bs7XyhH-6N4OHg4dAH8cOofuA/edit) | First three slides, matched to the Monday of the requested week | The deck gives no service hours. The [2022–23 handbook](https://wracommunications.blob.core.windows.net/documents/Student%20Life%20Office/WRA_StudentHandbook_2023.pdf#page=10) is too old to establish this year’s schedule |

**Not posted** means a meal time is unavailable. When only **Building hours** are available, the panel shows when the venue is open. If a school provides no times, the panel identifies the dining hall and links to the menu. **Regular hours** are estimates from a published timetable and cannot trigger **Serving now**. A closure, a brunch substitution, a missing menu and a failed request have distinct displays. WRA never fills a missing week with last week’s menu. [Source notes and selection rules](../SCHOOL_SOURCES.md) explain the limits of inferred categories.

## Live SPS ratings

![SPS menu with read-only, all-time ratings under the entrée](screenshots/sps-live.jpg)

Only SPS displays ratings. The hosted board shows anonymous Like, Fine and Dislike counts from **one approved Discord server**. The board and bot use the same [rating calculation](public/rating.js). Each Like contributes 100 points, Fine contributes 50 and Dislike contributes 0. The board shows the rounded average as a percentage. Withdrawals do not count. With no votes, it shows **No ratings yet**. A recurring dish keeps its history across menu dates. The board never returns voter names, individual votes, click dates, server identifiers or DM data.

1. The bot verifies the signed Discord interaction and checks voting access. After D1 commits a vote, change or withdrawal, the bot notifies the board through a private Durable Object binding. Only the selected server and SPS can trigger this step.
2. The board resolves the selected day’s entrées from the published menu. Its [WebSocket room](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) reads current totals and sends them only to viewers of that dish. A fresh connection gets a snapshot. Browser input is limited to heartbeats.
3. The page updates the affected count and percentage in place. Changing school or hiding the tab closes the connection. The page reconnects after interruptions and refreshes on return.

Menu data has a separate five-minute refresh. Complete menus are cached at the edge by school and source period. Ratings stay outside the cache. The public responses use `no-store`. If live delivery is interrupted, scheduled menu refreshes also retrieve the latest totals. A database failure leaves the menu available.

## Local development

Use Node.js 22.13 or later. Run the following from the repository root.

```sh
npm ci
npm test
npm run test:live
npx wrangler dev --config dining/wrangler.jsonc
```

The integration test runs two local Workers, an isolated D1 database, signed test interactions and WebSocket clients. It uses no production credentials or external Discord calls. The development server uses public school menu sources and starts with ratings disabled.

`GET /api/menu?school=<id>&date=YYYY-MM-DD` returns the selected source period. Find the day by its date in `days`. The date must be within 365 days of the local campus date. `GET /api/week` remains available for older SPS clients.

## Deploying your own board

For a menu-only installation, choose a unique Worker name in [wrangler.jsonc](wrangler.jsonc), sign in with Wrangler and run the following command. This configuration needs no Discord application, D1 binding or scheduled job.

```sh
npx wrangler deploy --config dining/wrangler.jsonc
```

### Optional live ratings

Use this only with approval to publish aggregate SPS ratings from the selected Discord server. Both Workers must use the same Cloudflare account, existing bot database and approved guild ID. The hosted deployment uses two local configuration files excluded from Git. Keep secrets in Worker secrets and never put either configuration in `public/`.

**1. Configure the board.** Copy `dining/wrangler.jsonc` to `dining/wrangler.live.jsonc`. Merge the following top-level fields with the existing configuration and replace all placeholders. The board owns the new room class. Its D1 binding has normal database privileges, and the board runs only an aggregate `SELECT`. No bot database migration is required for this feature.

```json
{
  "vars": { "PUBLIC_RATINGS_GUILD_ID": "<approved guild ID as a string>" },
  "d1_databases": [{
    "binding": "RATINGS_DB",
    "database_name": "<existing bot database>",
    "database_id": "<existing bot database ID>"
  }],
  "durable_objects": {
    "bindings": [{ "name": "RATING_ROOM", "class_name": "RatingRoom" }]
  },
  "migrations": [{
    "tag": "rating-room-v1",
    "new_sqlite_classes": ["RatingRoom"]
  }]
}
```

**2. Configure the bot.** Copy the working bot configuration into `dining/wrangler.bot.live.jsonc`. Set `main` to `../src/worker.mjs` and preserve the bot’s existing variables, database, triggers and other bindings. Add `PUBLIC_RATINGS_GUILD_ID` to the existing `vars`. Add the [cross-Worker binding](https://developers.cloudflare.com/durable-objects/reference/environments/) below, setting `script_name` to the board’s deployed name.

```json
{
  "durable_objects": {
    "bindings": [{
      "name": "RATING_ROOM",
      "class_name": "RatingRoom",
      "script_name": "<board Worker name>"
    }]
  }
}
```

**3. Deploy the board first, then the bot.** Use the same live configurations for subsequent updates. The default root deploy command uses the standalone bot configuration and does not include this binding.

```sh
npx wrangler deploy --config dining/wrangler.live.jsonc
npx wrangler deploy --config dining/wrangler.bot.live.jsonc
```

To check the installation, open two SPS pages for the same published day. Use Discord to rate an entrée, change the vote and press the same button again to withdraw it. Both pages should update without a reload. Switch one tab to another school and confirm that it contains no ratings. The Discord commands and voting rules are unchanged.
