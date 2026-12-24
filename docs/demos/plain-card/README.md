# Plain choice card on a phone

One synthetic Ask at 320x568 and 390x844, device scale 2, reduced motion. The
pictures come from `tests/today-plain-card.test.mjs`, which writes them to the
folder named in `RIKUY_PLAIN_CARD_SCREENSHOTS`. No request leaves the page.

| | Before | After |
| --- | --- | --- |
| Before a tap, 320x568 | ![before](before-idle-320x568.png) | ![after](after-idle-320x568.png) |
| Before a tap, 390x844 | ![before](before-idle-390x844.png) | ![after](after-idle-390x844.png) |
| The second option recorded, 390x844 | ![before](before-recorded-390x844.png) | ![after](after-recorded-390x844.png) |

- The card says "recommended" once: in the option's own words, or else in a badge.
- Only the reader's own answer is a filled tile. A recommendation is an amber edge.
- Later and Comment share a row below the answers, and the card says why Comment is off.
- The question is the largest text on the card.
