# Token Bucket Screentime

A Firefox setup that keeps messaging and video search available while limiting time spent scrolling. Messenger, Instagram Direct and Stories draw from one shared balance. YouTube search and regular videos are untimed.

**The active timed tab closes at zero.** The final minute counts down so you can finish a reply or end a call. If Firefox refuses to close the tab, the timer covers the page.

| Site | Keep | Block or hide |
| --- | --- | --- |
| Facebook | [Messenger](https://www.facebook.com/messages/) | Home, profiles, groups, Marketplace, Watch and Reels |
| Instagram | [Direct](https://www.instagram.com/direct/inbox/) and the [Stories tray](https://www.instagram.com/) | Home posts, profiles, Explore and Reels |
| YouTube | [Search](https://www.youtube.com/), regular videos and playlists | Home recommendations, Shorts and suggested videos |

## How the timer works

Start with **5 minutes**. Every 20 minutes away earns another minute, up to **12 minutes** saved at once. The daily spending limit is **45 minutes**. For example, if you spend 4 of your initial 5 minutes and leave for an hour, you’ll have 4 minutes when you return.

- Click **Start** to spend time. Click the timer to pause.
- Switching tabs stops spending. Return within 15 seconds to resume automatically.
- When the balance runs out, wait for one minute of credit to refill before starting again. If you hit the daily limit, wait until local midnight.
- At midnight the daily total resets and the balance starts again at 5 minutes. Time away continues to earn credit overnight.

The script stores a timestamp, balance and daily usage in Violentmonkey within this Firefox profile. It makes no network requests and stores no message content. Pausing the timer may leave a call or background audio playing.

## Install in Firefox

Use **Code → Download ZIP** on GitHub and extract it, or open each file below. Each extension handles one part of the setup.

### 1. Block Site by Ray

1. Open `about:addons` and select **Block Site → Preferences**. Export a JSON backup under **Backup and Restore**.
2. Keep reverse mode off. Select **Import Rules (TXT File)** and choose [Block-Site.txt](./Block-Site.txt).
3. Click **Save Options**. The four rules work without a schedule.

<details>
<summary>Optional dark block screen</summary>

Save a copy of any existing custom CSS. Paste the following into **Blocked Page → Custom CSS** and click **Save Options**.

```css
html, html.dark { color-scheme: dark; }
body {
  background: Canvas;
  color: CanvasText;
  font: 16px system-ui, sans-serif;
  text-align: center;
  justify-content: safe center;
}
header > div > :not(#url), #url > :not(#domain),
#switch, #rate, body > div[flex], #message:empty { display: none !important; }
header > div, footer, footer > div { display: block; }
header h1 { font-size: 24px; }
#url, #domain, #options, footer form input[type=password],
footer #duration, footer #unlock { all: revert; }
footer form { justify-content: center; flex-wrap: wrap; }
```

</details>

### 2. uBlock Origin

Copy [uBlock-filters.txt](./uBlock-filters.txt) into **Dashboard → My filters** on a new line after any existing rules. Click **Apply changes**. Keep cosmetic filtering enabled on the three sites.

### 3. Violentmonkey

1. Open [Quiet-time.user.js](./Quiet-time.user.js) and copy the entire file, including the metadata at the top.
2. In Violentmonkey, click **+** to create a script or edit your existing **Quiet time** script.
3. Replace the editor contents, save with **Ctrl+S**, and reload the affected tabs. The script uses `window.close` to close the timed tab at expiry.

## Adjust the limits

Edit this line near the top of the userscript in Violentmonkey, then save and reload the tabs.

```js
const plan = { start: 5, perHour: 3, capacity: 12, daily: 45 };
```

| Setting | Meaning |
| --- | --- |
| `start` | Minutes available on first use and at local midnight |
| `perHour` | Minutes earned per hour away, added continuously |
| `capacity` | Maximum minutes you can save at once |
| `daily` | Maximum minutes you can spend in a day |

Use positive whole minutes and keep `start ≤ capacity ≤ daily`. To slow the refill to one minute every half hour, set `perHour` to `2`.

## Check the setup

- Open Messenger and start the timer. Pause it, then open Instagram Direct. The balance should carry over.
- Open Instagram home. The Stories tray should remain visible without feed posts.
- Open YouTube. Search should work without home recommendations. For a clear stopping point, turn off Autoplay in the player.

If a wanted page is blocked, check Block Site for older rules covering the whole domain. If a feed returns after a site redesign, check uBlock Origin’s cosmetic filters and use the element picker to preview a narrower rule.

## Undo

Disable **Quiet time** in Violentmonkey. In uBlock Origin, delete the section between the two **Quiet feeds** markers, including the markers, and apply changes. In Block Site, remove the four imported rules, restore your previous CSS if you changed it, and save. Reload the affected tabs.
