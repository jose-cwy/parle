# P4.1 Quotes provenance classification

Source: `data/quotes.json`. Classification is editorial research against well-known published Wilde texts, **not** a legal opinion. Do not treat “unverified” as proven theft.

Status keys: **verified** (standard published Wilde), **incorrect** (widely accepted as not Wilde), **unverified**, **original-claimed** (author `parlé`), **uncertain-rights** (internet-common phrasing even if labeled parlé).

## Oscar Wilde rows

| id | Text (abbrev.) | Status | Note |
| --- | --- | --- | --- |
| 1 | The heart was made to be broken. | unverified | Popular attribution; confirm *De Profundis* excerpt vs paraphrase |
| 2 | Each man kills the thing he loves. | verified | *The Ballad of Reading Gaol* |
| 7 | When you are in love you cannot fall asleep… | **incorrect / unverified** | Commonly circulated as Wilde; not a standard Wilde line |
| 8 | Some cause happiness wherever they go… | unverified | Popular attribution; also appears as id 15 (duplicate) |
| 9 | Some love too much, others not enough. | **unverified / likely incorrect** | No standard Wilde source found in this audit |
| 3 | Where there is sorrow there is holy ground. | verified | *De Profundis* |
| 10 | To love oneself is the beginning of a lifelong romance. | unverified | Popular; confirm *An Ideal Husband* phrasing |
| 11 | A man cannot be too careful in the choice of his enemies. | verified | *The Picture of Dorian Gray* |
| 19 | We are all in the gutter, but some of us are looking at the stars. | verified | *Lady Windermere’s Fan* |
| 20 | Keep love in your heart. A life without it… | unverified | Greeting-card circulation |
| 4 | To live is the rarest thing in the world… | verified | *The Soul of Man under Socialism* / *Phrases and Philosophies* |
| 12 | Be yourself; everyone else is already taken. | **confirmed incorrect (widely)** | Standard editorial consensus: not Wilde |
| 13 | To define is to limit. | verified | *The Picture of Dorian Gray* |
| 14 | I have the simplest tastes. I am always satisfied with the best. | verified | Wilde, recorded epigram |
| 21 | Selfishness is not living as one wishes to live… | verified | *The Soul of Man under Socialism* |
| 5 | No man is rich enough to buy back his past. | unverified | Popular attribution |
| 15 | Some cause happiness… | duplicate of 8 | Same unverified line in Letting Go |
| 16 | Experience is merely the name men give to their mistakes. | verified | *The Picture of Dorian Gray* / *Lady Windermere’s Fan* |
| 22 | The truth is rarely pure and never simple. | verified | *The Importance of Being Earnest* |
| 23 | Nothing that one ignores is ever wholly lost to one. | unverified | Check *Dorian Gray* |
| 6 | Every saint has a past, and every sinner has a future. | verified | *A Woman of No Importance* |
| 17 | The world is a stage, but the play is badly cast. | unverified | Popular attribution |
| 18 | The only way to get rid of temptation is to yield to it… | verified | *The Picture of Dorian Gray* |
| 24 | There is only one thing in the world worse than being talked about… | verified | *The Picture of Dorian Gray* |
| 25 | We live in an age when unnecessary things are our only necessities. | verified | *The Picture of Dorian Gray* |

## parlé originals (ids 26–65 range)

Author field `parlé` + `public_domain: true`. **Established original content only if founder-authored.** Several lines are generic internet-breakup phrasing (e.g. “you don’t miss them. you miss who you were…”). Classify as **original-claimed / uncertain-rights** until an internal authorship log exists.

Removing Wilde’s name does **not** clear copyright if the line is still someone else’s.

## P4.2 editorial actions (do not implement in P4.1)

1. Remove or unattribute **id 12** (Be yourself…).
2. Unattribute or drop **ids 7, 9** until a reliable source is attached.
3. Deduplicate **ids 8 and 15**.
4. Relabel dashboard away from “Oscar Wilde lines.”
5. Keep verified Wilde with work titles, not implied completeness.
6. Keep parlé lines that are clearly first-party; do not invent replacement quotes.
