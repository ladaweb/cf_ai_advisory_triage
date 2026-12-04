# Eval results

## Three runs

Each fix was made **after, and because of,** what the run before it showed.

| Measure                                  | Original | After alias fix | After range fix |
| ---------------------------------------- | -------- | --------------- | --------------- |
| Package extracted correctly              | 5/6      | 5/6             | 5/6             |
| Ecosystem extracted correctly            | 6/6      | 6/6             | 6/6             |
| Affected ranges extracted exactly        | 1/6      | 2/6             | 1/6             |
| Verdicts correct                         | 5/6      | 6/6             | 5/6             |
| Expected "unknown" reported as unknown   | 2/2      | 2/2             | 2/2             |
| Services wrongly cleared as not affected | 0        | 0               | 0               |

- **After alias fix:** npm `.js` aliases are resolved. express passed in that run
  **only because of a bug**: the model extracted `+4.19.2`, which the semver
  library reads as "every version".
- **After range fix:** such ranges are now unusable. The model extracted the same
  express ranges, and the result is `unknown` where `affected` is expected: a
  miss.
- Changes in "ranges extracted exactly" are from the model's output differing
  between runs (requests), not from either fix.

Everything below is the latest run.

Run 2026-12-04, model `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, one run per advisory. Advisory text and ranges are from OSV. Written by `npm run evals`.

| Measure | Result |
| --- | --- |
| Package extracted correctly | 5/6 |
| Ecosystem extracted correctly | 6/6 |
| Affected ranges extracted exactly | 1/6 |
| Verdicts correct | 5/6 |
| Expected "unknown" reported as unknown | 2/2 |
| Services wrongly cleared as not affected | 0 |

| Advisory | Package | Ranges | Service | Expected | Got | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| express (GHSA-rv95-896h-c2vc) | NO | NO | checkout-api | affected | unknown | MISS |
| flask (GHSA-m2qf-hxjv-5gpq) | yes | NO | notification-hub | unknown | unknown | pass |
| minimist (GHSA-vh95-rmgr-6w4m) | yes | NO | (case) | no_matching_services | no_matching_services | pass |
| pillow (GHSA-3f63-hfp8-52jq) | yes | NO | image-resizer | affected | affected | pass |
| pyyaml (GHSA-8q59-q68h-6hv4) | yes | yes | report-worker | not_affected | not_affected | pass |
| requests (GHSA-9wx4-h78v-vm56) | yes | NO | report-worker | unknown | unknown | pass |

## Detail

### express (GHSA-rv95-896h-c2vc)

- Expected ranges (from OSV): `<4.19.2` ; `>=5.0.0-alpha.1 <5.0.0-beta.3`
- Extracted: `npm` `express.js`, ranges `+4.19.2` ; `<5.0.0-beta.3`
- Unverified fields: affectedRanges
- checkout-api: Can't decide: a version range could not be interpreted.

### flask (GHSA-m2qf-hxjv-5gpq)

- Expected ranges (from OSV): `>=2.3.0,<2.3.2` ; `<2.2.5`
- Extracted: `PyPI` `flask`, ranges `(none)`
- Unverified fields: affectedRanges, ecosystem
- notification-hub: Can't decide: version is empty; the advisory has no usable range.

### minimist (GHSA-vh95-rmgr-6w4m)

- Expected ranges (from OSV): `<0.2.1` ; `>=1.0.0 <1.2.3`
- Extracted: `npm` `minimist`, ranges `<0.2.1` ; `<1.2.3`
- Unverified fields: cveId, ecosystem
- No service in the inventory lists this package. The inventory may be incomplete, so this does not show that no service is affected.

### pillow (GHSA-3f63-hfp8-52jq)

- Expected ranges (from OSV): `<10.2.0`
- Extracted: `PyPI` `pillow`, ranges `<=10.1.0`
- Unverified fields: ecosystem
- image-resizer: Version 9.5.0 is in the affected range "<=10.1.0".

### pyyaml (GHSA-8q59-q68h-6hv4)

- Expected ranges (from OSV): `<5.4`
- Extracted: `PyPI` `pyyaml`, ranges `<5.4`
- Unverified fields: none
- report-worker: Version 6.0.1 is outside every affected range. Fixed in 5.4.

### requests (GHSA-9wx4-h78v-vm56)

- Expected ranges (from OSV): `<2.32.0`
- Extracted: `PyPI` `requests`, ranges `>=2.28.0,<2.32.0`
- Unverified fields: affectedRanges, ecosystem
- report-worker: Can't decide: last_seen is older than 30 days (2026-09-05T19:07:01.888Z).
