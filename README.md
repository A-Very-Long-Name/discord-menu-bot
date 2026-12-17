# Discord Menu Bot

A multi-school Discord dining app with lunch and dinner menus, scheduled reminders, and persistent entrée ratings. Runs on Cloudflare Workers and D1 using Discord HTTP interactions; no continuously running server or Gateway connection is required.

NOTE: Code and descriptions created by ChatGPT/Codex. All ideas are otherwise original.

## Install the hosted app

[Install Discord Menu Bot](https://discord.com/oauth2/authorize?client_id=1547379813101076513)

Choose **Add to My Apps** for personal use or **Add to Server** for a shared server. Server installation requires permission to manage the server. Run `/setting` after installation to select your school and notification times using the interactive dashboard.

Personal DM reminders also require Discord to allow the bot to send you direct messages. Setup checks delivery; if Discord blocks it, your school remains saved and reminders are disabled until you retry setup. Personal installation alone does not guarantee DM access.

## Web dining board

[Open the dining board](https://sps-dining.sps-menu-bot.workers.dev/) · [Screenshots and deployment guide](dining/README.md)

Select a school in the upper left to see lunch, dinner and dining hours in campus time. The board remembers your choice on this device. Choose a date, then share the address to open the same day and school. You can also select a school below.

The public SPS board shows live, anonymous entrée totals from one approved Discord server. Voting stays in Discord. Other campuses show menu and service information only. The board runs as a separate Cloudflare Worker. Both the bot and board can run independently.

## Supported schools

| School | Menu selection | Local timezone |
| --- | --- | --- |
| [Cate School](https://sps-dining.sps-menu-bot.workers.dev/?school=cate) | Hot Lunch/Dinner Offerings | America/Los_Angeles |
| [Deerfield Academy](https://sps-dining.sps-menu-bot.workers.dev/?school=deerfield) | Main entrée, sides, and dessert | America/New_York |
| [Groton School](https://sps-dining.sps-menu-bot.workers.dev/?school=groton) | Main entrée, sides, and dessert from the main meal | America/New_York |
| [The Lawrenceville School](https://sps-dining.sps-menu-bot.workers.dev/?school=lawrenceville) | Published daily lunch/dinner main items and sides | America/New_York |
| [The Loomis Chaffee School](https://sps-dining.sps-menu-bot.workers.dev/?school=loomis) | First Grill Main item as entrée, remaining items as sides | America/New_York |
| [Peddie School](https://sps-dining.sps-menu-bot.workers.dev/?school=peddie) | Published lunch/dinner menu events | America/New_York |
| [Phillips Academy Andover](https://sps-dining.sps-menu-bot.workers.dev/?school=andover) | Paresky Dining, 2nd Floor Home Zone | America/New_York |
| [St. Paul's School](https://sps-dining.sps-menu-bot.workers.dev/?school=sps) | Coit entrées, sides and dessert, plus weekday Grab ’n Go sandwiches | America/New_York |
| [The Taft School](https://sps-dining.sps-menu-bot.workers.dev/?school=taft) | Horace Dutton Taft, Home Zone | America/New_York |
| [Western Reserve Academy](https://sps-dining.sps-menu-bot.workers.dev/?school=wra) | BRAVO, Pioneer Plates and Inspired Eats from the first three weekly menu slides | America/New_York |

Selections focus on the main meal, excluding unrelated stations and special accommodation sections. Where sources lack explicit categories, conservative rules infer mains and sides. Availability depends on the dates published by each school. See [School sources and parsing rules](SCHOOL_SOURCES.md) for source links and limitations. The hosted board was checked against all ten sources on December 13, 2026.

## Quick start

For personal use:

```text
/setting
```

For a server (requires Manage Server permission):

```text
/setting
```

Select one or more schools in the dashboard, choose your notification times, and turn reminders on. For server reminders, choose the delivery channel. The bot needs View Channel, Send Messages, and Embed Links permissions in the selected text channel.

Lunch reminders run Monday–Friday for Western Reserve Academy and Loomis, and Monday–Saturday for the other schools by default. No Sunday lunch or brunch notification is sent. A Saturday with a published brunch replacing an absent lunch is also skipped when the source exposes that meal information. Dinner reminders run daily. Times use the school's local timezone and adjust for daylight saving time. Defaults are 07:00 for lunch and 15:00 for dinner. Use **Turn reminders off** in `/setting` to disable notifications.

**School breaks.** Server and DM reminders only go out when there is food to show. The bot skips holiday notices and closed meals. If a menu is missing or the source is unavailable, it checks again for up to 25 minutes, then stays silent if there are still no items. An SPS Grab ’n Go sandwich counts as a lunch item. Each school and meal is checked separately, so reminders resume automatically without changing your settings. You can still check a missing menu with `/food` or `/foodforall`.

## Western Reserve weekly menu

The app exports only the first three slides of the public menu deck: Breakfast, Lunch & Brunch, and Dinner. It caches their table data in D1. Every Monday, starting at **06:00 America/New_York**, it retries fetching the current weekly menu before 07:00. If the school has not published the new week or Google is unavailable, it cannot guarantee completion before 07:00. It rejects a mismatched week instead of using the previous week's menu. Queries can fetch the deck on demand if no matching cached week exists.

The current deck labels Saturday and Sunday lunch as brunch, so WRA receives weekday lunch reminders only, with dinner reminders daily. Menus still use the existing Entrée/Sides/Dessert display and rating buttons. Classification is based on dish names inside BRAVO, Pioneer Plates, and Inspired Eats; vegetarian V2 and everyday staples are excluded. Breakfast and brunch query behavior is unchanged.

Self-hosted existing installations must create the `menu_cache` table using `migrate-menu-cache.sql` before deploying this update. Fresh installations use `schema.sql`.

## Commands

| Command | Options | Behavior |
| --- | --- | --- |
| `/setting` | None | Private dashboard: school, reminders, notification times, and server channel |
| `/leaderboard global` | `type`: Dishes or Schools | Public rankings from everyone’s votes in this server |
| `/leaderboard personal` | `type`: Dishes or Schools | Public rankings from your own votes in this server or DM |
| `/foodforall` | `meal`, `date` | Show all schools in one message, with Past ratings and missing-menu notices; no voting buttons or setup required |
| `/food` | `meal`, `date` | Display lunch or dinner with historical ratings |
| `/votes` | None | Show current vote states by actual last click date, covering today and the previous two days; visible only to the requester; records isolated by server or personal DM |
| `/voteaccess` | `user`, `action` (Block or Restore) | Change one member’s menu voting access in this server (requires Manage Server). Existing ratings are kept. |

Examples:

```text
/food meal:lunch
/food meal:dinner date:10/06
/foodforall meal:dinner date:10/06
/votes
```

`/foodforall` shows all supported schools in A–Z order in one message. Missing-menu notices and read-only Past ratings are included. If menus exceed Discord embed limits, the same message includes a full text attachment. Defaults use Eastern time. No voting controls are included.

### Settings dashboard

Run `/setting` without command options. Choose Personal or Server, select one or more schools, toggle reminders, and use **Change times** to enter lunch/dinner times in `HH:mm` format. Blank time fields keep their saved values. For server settings, choose a reminder channel with the channel selector. Changes save immediately; **Refresh** reloads saved settings. The dashboard is private and its controls belong to its opener. Server changes require Manage Server or Administrator permission on every interaction. `/setting` replaces `/setup`; registration removes the retired command. All old setup options are available: school selection, scope, lunch time, dinner time, channel, and reminder toggle. Ordinary server members default to their personal settings.

A first dashboard school selection saves with reminders off; enable them explicitly. Personal reminder activation checks DM delivery and explains if Discord blocks it. Existing preferences are retained when changing the selected schools. Reminders are sent for each selected school at the chosen times in that school's local timezone (Pacific for Cate; Eastern for the others). All selected schools share the reminder toggle, times, and destination. Removing a school stops its future reminders. Existing single-school bindings remain valid. `/food` displays every selected school with separate rating controls. `/votes` privately shows histories for all selected schools. Each school uses its local timezone for default meal and date selection.

### Leaderboards

Use `/leaderboard global type:Dishes`, `/leaderboard global type:Schools`, `/leaderboard personal type:Dishes`, or `/leaderboard personal type:Schools`. Type defaults to Dishes. **Global** aggregates every user's votes across all schools in the current Discord server; it does not combine separate servers or personal DMs. **Personal** filters to the requester's own votes in the current server (or that personal DM). Global requires a server; use Personal in DMs. Both modes show public, paginated all-time results in the channel where invoked.

**Score = likes − dislikes**; fine ratings contribute zero, withdrawn votes are excluded. Dish entries combine that school's ratings for the same normalized dish name across menu dates. School scores sum the scores of all their dishes. Whole meal/date menus are not separately rated by the existing vote model.

Ties sort by most likes, then school and dish name (school IDs for dish ties). School rankings include unrated schools with zero scores; dish rankings include dishes with active ratings, including neutral-only dishes. Previous/Next browse ten entries per page; Refresh recomputes the scores. Rankings do not mix votes between servers or personal DMs.

After deploying this update, run `npm run register` with the app owner's credentials to register `/setting` and `/leaderboard`. The Worker automatically creates the `school_selections` table on first use; `migrate-school-selections.sql` is also supplied for explicit provisioning. Existing bindings fall back to their original school.


Dates use **MM/DD**, with the current year, within 31 days of today. For both `/food` and `/foodforall`, an omitted date defaults to tomorrow when querying lunch at or after 14:00 or dinner at or after 20:00; otherwise it defaults to today. `/food` uses school local time, and `/foodforall` uses Eastern time. An explicit date always overrides this rule. An omitted meal selects lunch before 14:00 and from 20:00 onward, and dinner between those times. Scheduled reminders continue to use today’s menu. In a configured server, queries use that server's selected schools; otherwise they use your personal schools. Use the bot's DM for personal queries. Menu queries are generally visible in the channel where invoked.

Breakfast and brunch queries reply:

```text
bro they're literally the same thing every time, currently not supported
```

Scheduled messages start with `good morning, this is lunch today:` or `good afternoon, this is dinner today:`. Menu card footers read `a bot by hydrogen_01`.

## Entrée ratings

Each entrée has **Like 👍**, **fine 🤔**, and **Dislike 👎** buttons with historical counts. You can save one rating per dish, menu date, and user. Clicking the same button again withdraws your vote; clicking another changes it. Voting silently updates the clicked message without sending a confirmation to the voter.

**Dish rating** is the average of all active votes, rounded to a whole percent. Like counts as 100, Fine as 50 and Dislike as 0. One Like and one Fine give a **75% rating**. A single Dislike gives 0%. A dish with no votes shows **No ratings yet**. The leaderboard keeps its separate net score of Likes minus Dislikes.

Each school keeps separate totals for each server and personal DM. The same dish carries its history across menu dates. **Personal ratings** includes only votes in that DM. Loomis has one rating row for the first Grill Main item.

Other Discord messages retain their snapshot until interacted with. An open SPS web board receives anonymous count updates immediately after successful votes in the approved server. `/votes` privately shows current saved states (including withdrawn votes), not a chronological log of every button click. Its three-day range uses the actual last click date in the school's timezone. Each line also labels the menu date. Older records without a recorded click timestamp are excluded; they still contribute to dish ratings. Each server and each personal DM has its own history. Historical totals, button counts, toggling, and Past ratings are isolated in the same scope. Older votes without a recorded source are preserved in the legacy database, but are excluded from both current ratings and vote history because their server/DM cannot be determined. Existing self-hosted installations must apply `migrate-vote-scopes.sql` once before deploying this update.

## Self-hosting

Requirements: Node.js 22.13+, a Cloudflare account with Workers and D1, and your own Discord application with a bot.

1. Clone this repository and install dependencies:

```sh
git clone https://github.com/A-Very-Long-Name/discord-menu-bot.git
cd discord-menu-bot
npm ci
npm test
npx wrangler login
npx wrangler d1 create sps-menu-bot
```

2. Edit `wrangler.jsonc`: replace `YOUR_D1_DATABASE_ID`, `YOUR_APPLICATION_ID`, and `YOUR_PUBLIC_KEY` with your own values. Application ID and Public Key are on the Discord Developer Portal's General Information page. The Public Key is not the Bot Token.

3. Create the database and deploy:

```sh
npx wrangler d1 execute sps-menu-bot --remote --file=schema.sql
npm run deploy
npx wrangler secret put DISCORD_BOT_TOKEN
```

Enter your Bot Token at the secret prompt. It is needed for messages and command registration. Never commit it to the repository.

4. In the Discord Developer Portal, set **Interactions Endpoint URL** to:

```text
https://sps-menu-bot.<your-workers-subdomain>.workers.dev/interactions
```

5. Register commands:

```sh
cp .env.example .env
```

Fill `.env` locally with your Application ID and Bot Token. `DISCORD_GUILD_ID` is optional; when supplied, registration removes this app's retired guild-specific menu commands from that guild. Then run:

```sh
npm run register
```

Registration enables user and server installation and creates global `/setting`, `/food`, `/foodforall`, `/votes`, and `/leaderboard` commands. Use your own application's install link for a self-hosted instance, replacing the hosted app's client ID with yours. Enable User Install and Guild Install in the Developer Portal if necessary. No privileged Message Content, Presence, or Server Members intents are needed.

6. Install your app, run `/setting`, and try `/food`. Discord may need a refresh before updated global command choices appear.

The one-minute Cloudflare Cron trigger is already configured. Fresh deployments use `schema.sql`; legacy SPS installations may apply the relevant migration files once after backing up their database (school migration does not seed a server binding; configure it with `/setting`). This repository does not include the hosted instance's local credentials, database exports, or deployment history.

## Testing and limitations

`npm test` runs offline parser, scheduling, setup, signature, and voting tests without posting Discord messages. `npx wrangler deploy --dry-run` checks the Worker build.

School endpoints and page layouts can change. Manual queries report missing or unpublished menus for the selected date. Reminder failures are retried within a bounded delivery window. Cloudflare scheduling is not guaranteed to run at the exact second. D1 delivery records and Discord nonces reduce duplicates, but delivery across services cannot guarantee exactly-once behavior in every failure scenario.

The bot may appear offline because it uses HTTP interactions instead of a Gateway presence connection. Commands and reminders can still work.

Stored data includes Discord user IDs, school bindings, reminder channel IDs and times, dish names, vote states, and delivery records. `/votes` privately displays voters' identities and saved states to any user who invokes it for that school. Keep this behavior in mind when using the hosted app or running your own instance.

This is an independent community project and is not affiliated with the schools, dining providers, Discord, or Cloudflare.

Menu and leaderboard responses are visible in the channel where invoked; `/setting`, its settings controls, and `/votes` are private. Personal leaderboards are also public when invoked in a server. DM responses remain in that DM.

Scheduled reminders are skipped when a successful `/food` or `/foodforall` query already displayed the same school, meal and menu date in the reminder destination during the three hours before the scheduled time. Other channels, servers, personal DMs, unavailable menus, and other dates or meals do not suppress reminders. Suppression remains in effect for the full retry window. Only queries made after this update are recorded.
