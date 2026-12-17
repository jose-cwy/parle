# P4.2 Quotes editorial summary

Source collection: `data/quotes.json`. Classification uses well-known published Wilde texts (Project Gutenberg / standard collected editions), not quotation-aggregator sites. This is not a legal opinion.

| Count | Result |
| --- | --- |
| Reviewed | 65 |
| Retained | 63 |
| Removed | 2 (id 12 incorrect Wilde; id 15 duplicate of id 8) |
| Deduplicated | 1 pair (8 retained unattributed; 15 removed) |
| Corrected / unattributed | 9 |
| Verified Wilde with work titles | 14 |
| Parlé originals retained | 40 (authorship claimed; `public_domain` flag removed) |
| Unresolved | 9 unattributed popular lines + 40 Parlé originals without an internal authorship log |

## Removed

- **12** “Be yourself; everyone else is already taken.” Widely treated as not Wilde. Favourite IDs are not reassigned.
- **15** Duplicate of id 8.

## Verified (representative)

- **2** *The Ballad of Reading Gaol*
- **19** *Lady Windermere’s Fan* (“We are all in the gutter…”)
- **22** *The Importance of Being Earnest*

## Unattributed (kept without an author)

Ids 1, 5, 7, 8, 9, 10, 17, 20, 23. Popular circulation was not treated as proof.

Existing `quote_favorites` rows for removed IDs remain. The Saved view explains that the line is no longer in the collection and does not rewrite the stored favourite.

## Corrective pass (final)

See `QUOTES-PROVENANCE-FINAL.md`. Unattributed lines were not retained merely because attribution was stripped. Ids 10 and 17 restored as verified Wilde. Ids 1, 5, 7, 8, 9, 20, 23 retired. Id 27 retired from the Parlé set. Remaining Parlé lines labelled **Parlé collection** from repository insert `8905a2c` (not verified original / not a rights certificate). Active collection: 55.
