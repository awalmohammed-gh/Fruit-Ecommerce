# Search suggestions (built 2026-12-23)

Third of the five steps of "Boost placements and smart search" (the others are in BOOSTS_V2.md). Paid items came in step
4, always labelled Sponsored: BOOSTS_V2.md, "Sponsored in the search box".

## What shoppers see

| When | The list under the search box |
| --- | --- |
| Before typing | Recently viewed (up to 4) and the 6 categories with the most products. Called "Browse categories", because nobody records what is searched, so "popular searches" would be made up. |
| From 2 letters, after a 250 ms pause | Up to 5 products (picture, current price, "Out of stock" or pre-order), 3 categories, 3 stores, then "View all results". |
| Nothing found | "No matching products found." Categories or stores that match are still shown. |

- Enter runs the full search, as before. The full search page didn't change.
- Down and Up choose, Enter opens the choice, Escape and Tab close. "/" still jumps to the box. Screen readers get a
  combobox with a list, and hear how many suggestions there are.
- Phones: the list covers the page under the search box, with a Close button, and ends above the keyboard.
- If suggestions fail, "View all results" and Enter still work.

## Order and matching

Exact name, then names starting with the text, then names with a word starting with each word typed (any order), then the
text anywhere. In stock comes first among equals. Accents, capitals and symbols don't matter. When no name matches, the full
search's rule is used (name or description), so "nothing found" means the full search finds nothing either.

## Speed and safety

`GET /api/search/suggestions?q=` is public. Each server keeps the public **names** in memory for a minute (the newest 5,000
products, active categories with products, open stores). Price, stock and visibility are read fresh for the few that match,
and an answer is reused for 20 seconds (300 answers at most). So a typed letter reads a few products by ID, not all of them.

- A new or renamed product shows up within a minute. One that is removed or whose seller closes disappears within 20 seconds.
  A closed store's own row can stay up to a minute.
- Its own limit: 2,400 requests per 15 minutes for one internet address, apart from the full search's limit.
- The text is cut at 60 characters, used only as plain words, and never saved or logged by this feature.

No database field, index, migration, package or variable.

## Files

| File | What it does |
| --- | --- |
| `backend/services/searchSuggestions.ts`, `searchText.ts` (new), `controllers/searchController.ts` (new) | Names in memory, matching, answers. |
| `backend/app.ts`, `config/rateLimits.ts` | The address and its limit. |
| `frontend/src/components/navbar/SearchBox.tsx`, `searchBox.css` (new), `layout/Navbar.tsx` | The box and its list; it was inside Navbar.tsx. |
| `frontend/src/utils/searchBox.ts`, `frontApisRoute/search.ts` (new) | Rules and request. |
| `frontend/src/utils/recentlyViewed.ts`, `components/landing/RecentlyViewed.tsx` | Reading the recent list, now shared with the box. |
| `backend/tests/search-suggestions.test.ts`, `rate-limits.test.ts`, `frontend/tests/search-box.test.ts` | Tests. |
