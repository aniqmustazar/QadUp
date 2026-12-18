# WLY01 timetable snapshot (REM-01, G-01, ADR-07)

No timetable data is committed yet. Prayer times are **never** typed in or generated: they come only from the official JAKIM e-Solat display for zone `WLY01` (shown as Putrajaya). Until a verified file exists, `content/manifest.json` keeps `"timetableVersion": { "WLY01": null }` and the app suspends anchored and prep reminders and offers a fixed time.

## Manual import (Aniq)

1. On [e-Solat](https://www.e-solat.gov.my/), select zone `WLY01` and the year, and copy the yearly times.
2. Create `content/timetables/WLY01/<year>.v1.json` using the template below. Use local `HH:mm` (24-hour, `Asia/Kuala_Lumpur`), one entry per date in `days`. A correction is a new file (`<year>.v2.json`); never edit a published file in place.
3. Verify the 1st and 15th of every month plus every Ramadan day against the official display. Record the comparison table (date, file value, e-Solat value, reviewer, review date) in the PR or review log.
4. Only after that check, set `source.verifiedAt` (ISO date-time) and `source.verifiedBy`.
5. Set `"WLY01": "<year>.v1"` in `content/manifest.json`.
6. Run `node scripts/content-lint.ts` (after the execution gate is lifted). A production build fails while `verifiedAt` is `null`.

e-Solat has no API key. There is no automated import (Q-03).

## Template

```json
{
  "zone": "WLY01",
  "version": "<year>.v1",
  "source": {
    "publisher": "JAKIM e-Solat",
    "url": "https://www.e-solat.gov.my/",
    "importedAt": "<ISO date-time of import>",
    "verifiedAt": null,
    "verifiedBy": null
  },
  "coveredFrom": "<year>-01-01",
  "coveredTo": "<year>-12-31",
  "days": {
    "<year>-01-01": { "imsak": "HH:mm", "subuh": "HH:mm", "syuruk": "HH:mm", "zohor": "HH:mm", "asar": "HH:mm", "maghrib": "HH:mm", "isyak": "HH:mm" }
  }
}
```

The shape matches `TimetableSnapshot` in `lib/contracts/schedule.ts`.
