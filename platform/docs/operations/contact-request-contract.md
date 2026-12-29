# Contact requests: what the receiving service must do

The public form at `/contact` sends one request to the service at `CONTACT_WEBHOOK_URL`. No service is configured today, so the form says that it is not connected. This page is the contract for the service that will be chosen (#2327). It configures nothing.

## The request

`POST`, `content-type: application/json`, one attempt, 10 seconds. The site never repeats a request by itself and follows no redirect.

| Field | Value |
|---|---|
| `requestId` | `cr_` and 32 hexadecimal digits. Also sent as the `Idempotency-Key` header |
| `topic` | `access`, `demo`, `model` or `privacy`. A privacy question has to reach the person who handles those |
| `name`, `email`, `organisation` | One line each, at most 200, 320 and 200 characters. `organisation` can be empty |
| `message` | At most 5,000 characters, with line breaks as `\n`. Can be empty |
| `source` | `gefi-web/contact` |

A character is one Unicode code point, and a line break counts once. The form and the server refuse a longer value and name the field. Nothing is shortened. Only the spaces around a value are dropped.

## The answer

| Answer | The visitor reads |
|---|---|
| Any `2xx`, with `{"reference": "..."}` where there is one | The request was accepted, with the reference (letters, digits and `_ . : -`, at most 64) or else the request number |
| `409` or `422` with `{"error": "request_id_reused"}` | It was not accepted, because the number belongs to other content. The next try gets a new number |
| Any other `4xx`, except `408` and `409` | The service did not take it. The visitor can try again |
| `3xx`, `408`, `409`, `5xx`, a timeout or no answer | It is not known whether it arrived. The visitor gets the request number |

## Repeats

The same content keeps its `requestId` while the page is open. Changed content gets a new one. A reload forgets both, so a request that is typed again after a reload is a new one.

A service that supports repeats keeps one record per `requestId`:

1. The same number with the same content returns the first answer and makes no second record.
2. The same number with other content is refused with `request_id_reused`.

Set `CONTACT_WEBHOOK_DEDUPLICATES=true` only after both have been tested on the real service. Without it the form says that a repeat may arrive twice. Neither setting promises that a request arrives exactly once.

**When a visitor asks whether a request arrived:** look it up by `requestId`. If the service cannot search by it, the answer is that nobody knows. A direct contact address is still an open owner decision.

## What stays out of logs

GeFi's web server logs no part of a request and stores none. The service holds personal data, so its location, retention and access are part of choosing it (#2328). Do not put names, addresses or messages in tickets here. Quote the request number.
