# AI video API pricing

What one second of AI video costs through each API, in one unit: **US dollars per second of 16:9 video, without a reference video**.

Video APIs are billed in different units. Seedance is billed by token, Kling by prepaid unit, Wan and Veo by the second. This repository converts them to dollars per second so the same model can be compared across providers, and keeps the result as data:

- [`data/prices.json`](data/prices.json): every price, with how it was worked out, its source and the day it was checked
- [`data/prices.csv`](data/prices.csv): the same rows as CSV
- [`data/official.json`](data/official.json): the list prices each model's maker publishes for its own API, checked by hand

A script rebuilds the files every day. The Git history of `data/prices.json` is the price history.

## Prices

The tables show the models that at least two sources price. The data files have every row.

<!-- prices:start -->

### Kling 4.0

| Resolution | Kling AI | OwlRouter |
| --- | ---: | ---: |
| 720p | $0.157/s | $0.14/s |
| 1080p | $0.235/s | — |
| 4k | $0.549/s | — |

Kling AI: No input video, no HDR. Kling sells prepaid packages of units; the unit price here is the list price of the smallest package ($510 for 3,250 units, sold at $500).

### Seedance 2.0

| Resolution | BytePlus ModelArk | OpenRouter | OwlRouter |
| --- | ---: | ---: | ---: |
| 480p | $0.067/s | $0.067/s | $0.061/s |
| 720p | $0.151/s | $0.151/s | $0.136/s |
| 1080p | $0.374/s | $0.374/s | $0.337/s |
| 4k | $0.778/s | $0.778/s | $0.70/s |

BytePlus ModelArk: Online inference, input without video.

### Seedance 2.0 Fast

| Resolution | BytePlus ModelArk | OpenRouter | OwlRouter |
| --- | ---: | ---: | ---: |
| 480p | $0.054/s | $0.054/s | $0.048/s |
| 720p | $0.121/s | $0.121/s | $0.109/s |

BytePlus ModelArk: Online inference, input without video.

### Seedance 2.0 Mini

| Resolution | BytePlus ModelArk | OpenRouter | OwlRouter |
| --- | ---: | ---: | ---: |
| 480p | $0.034/s | $0.034/s | $0.03/s |
| 720p | $0.076/s | $0.076/s | $0.068/s |

BytePlus ModelArk: Online inference, input without video.

### Seedance 2.5

| Resolution | BytePlus ModelArk | OpenRouter | OwlRouter |
| --- | ---: | ---: | ---: |
| 480p | $0.103/s | $0.103/s | $0.093/s |
| 720p | $0.231/s | $0.231/s | $0.208/s |
| 1080p | $0.569/s | $0.569/s | $0.512/s |
| 4k | $0.914/s | — | — |

BytePlus ModelArk: Online inference, input without video. A request with a video input has a lower token price and bills the input seconds too.

### Seedance 2.5 Flash

| Resolution | BytePlus ModelArk | OpenRouter |
| --- | ---: | ---: |
| 480p | $0.067/s | $0.067/s |
| 720p | $0.151/s | $0.151/s |

BytePlus ModelArk: Online inference, input without video.

### Wan 3.0

| Resolution | Alibaba Cloud Model Studio | OpenRouter | OwlRouter |
| --- | ---: | ---: | ---: |
| 480p | $0.05/s | $0.05/s | $0.035/s |
| 720p | $0.10/s | $0.10/s | $0.07/s |
| 1080p | $0.20/s | $0.20/s | $0.14/s |

Alibaba Cloud Model Studio: International (Singapore) list price. On the day it was checked the page showed 30% off for a limited time: $0.035, $0.07 and $0.14.

### Wan 3.0 Prime

| Resolution | Alibaba Cloud Model Studio | OpenRouter | OwlRouter |
| --- | ---: | ---: | ---: |
| 480p | $0.068/s | $0.068/s | $0.062/s |
| 720p | $0.14/s | $0.14/s | $0.123/s |
| 1080p | $0.28/s | $0.28/s | $0.247/s |

Alibaba Cloud Model Studio: International (Singapore) list price.

<!-- prices:end -->

## How a price is worked out

| Billing unit | Conversion |
| --- | --- |
| Per second | Used as listed. |
| Per token (Seedance) | Price per token times tokens per second. ByteDance documents the token count as seconds x width x height x frame rate / 1024. At 24 frames per second a 16:9 frame gives 9,608 tokens per second at 480p, 21,600 at 720p, 48,600 at 1080p and 194,400 at 4K. |
| Per prepaid unit (Kling) | Units per second times the list price of one unit in the smallest package. |

Every row in `data/prices.json` has a `basis` field with the numbers used.

What the tables leave out, because it changes the price:

- A request with a reference video. Most providers bill the input seconds too, often at another rate.
- Other aspect ratios. A token-billed model uses a different number of tokens at 1:1 or 21:9.
- Package discounts, free quotas and promotions. The maker rows are list prices. A promotion seen on the day a page was checked is written in the row's `note`.

## Sources

| Provider | Kind | How it is read |
| --- | --- | --- |
| BytePlus ModelArk, Kling AI, Alibaba Cloud Model Studio | The maker's own API | By hand, from the pricing page linked in each row. `checked` is the day a person last read the page. |
| OpenRouter | Aggregator | Its public API, `GET /api/v1/videos/models`, every day. |
| OwlRouter | Aggregator | Its public price list, `GET /video-api-prices.json`, every day. |

For the rows read every day, `checked` is the day the price last changed or first appeared.

## Use the data

```sh
curl -s https://raw.githubusercontent.com/hyty946/ai-video-api-pricing/main/data/prices.json
```

```js
const { rows } = await (
  await fetch(
    'https://raw.githubusercontent.com/hyty946/ai-video-api-pricing/main/data/prices.json'
  )
).json()
const cheapest = rows
  .filter((row) => row.model === 'Seedance 2.5' && row.resolution === '720p')
  .sort((a, b) => a.usd_per_second - b.usd_per_second)[0]
```

Each row:

```json
{
  "model": "Seedance 2.5",
  "provider": "BytePlus ModelArk",
  "kind": "maker",
  "resolution": "720p",
  "usd_per_second": 0.23112,
  "basis": "$10.7 per 1M tokens x 21,600 tokens per second",
  "source": "https://docs.byteplus.com/en/docs/ModelArk/1544106",
  "checked": "2026-12-01"
}
```

## Add or correct a price

Open a pull request or an issue with the provider's public pricing page.

- A maker's own list price goes in `data/official.json`, with `source` and the day you read the page in `checked`.
- A provider with a public price API can be added as a reader in `scripts/update.mjs`.
- A price that cannot be traced to a public page is not added.

Run `node scripts/update.mjs` (Node.js 20 or later, no dependencies) to rebuild the files.

## Who maintains this

[OwlRouter](https://owlrouter.ai), an API for video, image and chat models, and one of the providers in the tables. Its prices are read and converted by the same rules as everyone else's, and the script that does it is in this repository. The same list for OwlRouter alone, with what a clip of each length costs, is at [owlrouter.ai/ai-video-api-pricing](https://owlrouter.ai/ai-video-api-pricing).

Model and company names belong to their owners. This project is not affiliated with them.

## License

Data: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Code: [MIT](LICENSE).
